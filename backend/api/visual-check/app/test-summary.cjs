const fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto');
const scope=require('./scope.cjs'),evidence=require('./change-evidence.cjs');
const plural=(n,forms)=>n%100>=11&&n%100<=14?forms[2]:n%10===1?forms[0]:n%10>=2&&n%10<=4?forms[1]:forms[2];
const quote=value=>{const text=String(value||'').replace(/\s+/g,' ').trim();return '«'+text.slice(0,180)+(text.length>180?'…':'')+'»'};
function reason(error){const text=String(error||'');if(/NETWORK_CHANGED/.test(text))return 'изменилось сетевое соединение';if(/timeout/i.test(text))return 'превышено время ожидания загрузки';if(/Reference (image|file) not found/i.test(text))return 'не найден эталонный снимок';if(/ERR_NAME_NOT_RESOLVED/.test(text))return 'не найден адрес сайта';if(/ERR_CONNECTION|ERR_TIMED_OUT/.test(text))return 'ошибка подключения к сайту';if(/Target closed|Session closed/.test(text))return 'закрылась тестовая вкладка Chromium';const http=text.match(/HTTP\s*(\d{3})/);return http?'сайт вернул HTTP '+http[1]:'не удалось выполнить сравнение снимка';}
function readTests(runDir){
  const file=path.join(runDir,'html/config.js');if(!fs.existsSync(file))return [];
  const source=fs.readFileSync(file,'utf8').trim();if(!source.startsWith('report(')||!source.endsWith(');'))throw new Error('Неизвестный формат результатов');
  const reviewedFile=path.join(runDir,'reviewed-changes.json');
  let reviewed=[];if(fs.existsSync(reviewedFile))try{reviewed=JSON.parse(fs.readFileSync(reviewedFile)).entries||[]}catch{}
  return JSON.parse(source.slice(7,-2)).tests.map(({pair,status})=>{
    const url=pair.url||pair.scenario?.url||'',viewport=pair.viewportLabel||pair.viewport?.label||'';
    let changes=[];
    if(url&&viewport){const metadata=path.join(runDir,'snapshots',scope.labelFor(url)+'_'+viewport+'.json');if(fs.existsSync(metadata))try{const data=JSON.parse(fs.readFileSync(metadata));changes=evidence.compare(data.semanticBefore,data.semanticAfter)}catch{}}
    if(!changes.length){
      const entry=reviewed.find(entry=>entry.url===url&&entry.viewport===viewport);
      if(entry?.evidence?.referenceSha256&&entry?.evidence?.testSha256&&pair.reference&&pair.test)try{
        const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(path.resolve(runDir,'html',file))).digest('hex');
        if(hash(pair.reference)===entry.evidence.referenceSha256&&hash(pair.test)===entry.evidence.testSha256)changes=entry.changes.map(change=>({...change,evidence:{method:'visual-review',reviewedAt:entry.reviewedAt}}));
      }catch{}
    }
    return {url,viewport,status:pair.error||pair.engineErrorMsg?'error':status==='pass'?'pass':'fail',error:pair.engineErrorMsg||pair.error||null,changes};
  });
}
function create({siteUrl,runId,tests,coverage,reportPath,finished=new Date().toISOString()}){
  const viewportLabels=scope.viewports(coverage.viewports).map(vp=>vp.label);
  const groups=new Map();
  for(const url of coverage.compared||[])groups.set(url,[]);
  for(const test of tests){if(!test.url)continue;if(!groups.has(test.url))groups.set(test.url,[]);groups.get(test.url).push(test)}
  const changed=[],errors=[],unchanged=[];let checked=0;
  for(const [url,rows] of groups){
    const missing=viewportLabels.filter(viewport=>!rows.some(row=>row.viewport===viewport));
    const failed=rows.filter(row=>row.status==='error');
    if(missing.length||failed.length)errors.push({url,reasons:[...new Set([...failed.map(row=>reason(row.error)),...(missing.length?['не получен результат для всех размеров экрана']:[])])],viewports:[...new Set([...failed.map(row=>row.viewport),...missing])]});else checked++;
    const visual=rows.filter(row=>row.status==='fail');
    if(visual.length){
      const details=new Map();
      for(const row of visual)for(const change of row.changes||[]){const id=JSON.stringify([change.kind,change.key,change.before,change.after]);if(!details.has(id))details.set(id,{...change,viewports:[]});details.get(id).viewports.push(row.viewport)}
      changed.push({url,viewports:visual.map(row=>row.viewport),changes:[...details.values()]});
    }else if(!missing.length&&!failed.length)unchanged.push(url);
  }
  const newPages=[...new Set(coverage.newPages||[])];
  const total=coverage.included??groups.size+newPages.length;
  const stats={includedPages:total,checkedPages:checked,changedPages:changed.length,unchangedPages:unchanged.length,errorPages:errors.length,newPages:newPages.length,excludedPages:coverage.excluded||0};
  const lines=[];
  const word=plural(checked,['страница','страницы','страниц']),verb=plural(checked,['Проверена','Проверены','Проверено']);
  lines.push(checked===total?`${verb} ${checked} ${word} — экраны: ${viewportLabels.join(', ')}.`:`Полностью проверено страниц: ${checked} из ${total}.`);
  if(changed.length)lines.push(`Найдены отличия на ${changed.length} ${plural(changed.length,['странице','страницах','страницах'])}:`);
  else if(checked)lines.push(errors.length||newPages.length?'На полностью проверенных страницах отличий сверх допуска не найдено.':'Отличий сверх допуска не найдено.');
  else lines.push('Успешных полных сравнений с эталоном нет.');
  const devices=values=>[...new Set(values)].map(value=>value==='Desktop'?'компьютер':value==='Mobile'?'телефон':value).join(', ');
  let omitted=0;
  for(const [index,item] of changed.entries()){
    if(index>=20){omitted++;continue}
    const descriptions=item.changes.slice(0,4).map(change=>{
      if(change.kind==='appearance')return change.description;
      const label=change.kind==='title'?'название страницы (title)':'заголовок '+change.tag;
      return change.before&&change.after?`изменился ${label}: ${quote(change.before)} → ${quote(change.after)}`:change.after?`добавлен ${label}: ${quote(change.after)}`:`удалён ${label}: ${quote(change.before)}`;
    });
    lines.push(`• ${item.url} — ${descriptions.length?descriptions.join('; '):'визуальные отличия; конкретный элемент автоматически не определён'} (${devices(item.viewports)}).`);
    if(item.changes.length>4)lines.push('  Другие подтверждённые изменения текста — в данных результата.');
  }
  if(omitted)lines.push(`Ещё ${omitted} страниц с отличиями перечислены в отчёте.`);
  if(errors.length){lines.push(`Не удалось полностью проверить ${errors.length} ${plural(errors.length,['страницу','страницы','страниц'])}:`);for(const item of errors.slice(0,10))lines.push(`• ${item.url} — ${item.reasons.join('; ')} (${devices(item.viewports)}).`);if(errors.length>10)lines.push(`Ещё ${errors.length-10} страниц с ошибками — в отчёте.`)}
  if(newPages.length){lines.push(`Без эталона: ${newPages.length} ${plural(newPages.length,['страница','страницы','страниц'])}. Такие страницы не считаются проверенными.`);newPages.slice(0,10).forEach(url=>lines.push('• '+url));if(newPages.length>10)lines.push(`Ещё ${newPages.length-10} страниц без эталона — в отчёте.`)}
  if(stats.excludedPages)lines.push(`Исключено из проверки: ${stats.excludedPages} ${plural(stats.excludedPages,['страница','страницы','страниц'])}.`);
  if(coverage.truncated)lines.push('Обход ограничен установленным пределом: результат не охватывает весь сайт.');
  return {version:2,runId,siteUrl,finished,stats,changed,errors,newPages,reportPath,text:lines.join('\n')};
}
function save(runDir,value){fs.writeFileSync(path.join(runDir,'summary.json'),JSON.stringify(value,null,2));fs.writeFileSync(path.join(runDir,'summary.txt'),value.text+'\n');return value;}
function attach(runDir,value){
  const file=path.join(runDir,'report/index.html');if(!fs.existsSync(file))return;
  let html=fs.readFileSync(file,'utf8');const hasPanel=html.includes('id="comment-summary"');
  const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const panel=`<section id="comment-summary" style="background:white;border:1px solid #dce5db;border-radius:10px;padding:20px;margin-bottom:22px"><h2>Сводка проверки</h2><textarea id="comment-summary-text" readonly aria-label="Комментарий по результатам проверки" style="width:100%;min-height:190px;padding:12px;margin:15px 0;font:15px/1.7 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;border:1px solid #d9e3d4;border-radius:7px">${escape(value.text)}</textarea><button id="comment-summary-copy" class="outline">Скопировать комментарий</button><span id="comment-summary-status" style="font-size:13px;margin-left:12px" aria-live="polite"></span></section>`;
  html=hasPanel?html.replace(/<section id="comment-summary"[\s\S]*?<\/section>/,()=>panel):html.replace('<div class="dataset-switch"',()=>panel+'<div class="dataset-switch"');
  const script=`<script>(()=>{document.getElementById('comment-summary-copy').onclick=async()=>{const field=document.getElementById('comment-summary-text'),status=document.getElementById('comment-summary-status');try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(field.value);else{field.select();if(!document.execCommand('copy'))throw Error('copy')}status.textContent='Комментарий скопирован'}catch{field.focus();field.select();status.textContent='Текст выделен для копирования'}}})();</script>`;
  fs.writeFileSync(file,hasPanel?html:html.replace('</body>',script+'</body>'));
}
function fromStored(site,runDir,runId,reportPath){
  const cached=path.join(runDir,'summary.json');
  const dependencies=['html/config.js','reviewed-changes.json'];const snapshots=path.join(runDir,'snapshots');if(fs.existsSync(snapshots))dependencies.push(...fs.readdirSync(snapshots).filter(name=>name.endsWith('.json')).map(name=>'snapshots/'+name));
  if(fs.existsSync(path.join(runDir,'reviewed-changes.json')))try{const source=fs.readFileSync(path.join(runDir,'html/config.js'),'utf8').trim();const reviewed=JSON.parse(fs.readFileSync(path.join(runDir,'reviewed-changes.json'))).entries||[];for(const {pair}of JSON.parse(source.slice(7,-2)).tests)if(reviewed.some(entry=>entry.url===pair.url&&entry.viewport===pair.viewportLabel))for(const name of ['reference','test'])if(pair[name])dependencies.push(path.relative(runDir,path.resolve(runDir,'html',pair[name])))}catch{}
  const stamp=crypto.createHash('sha256').update(dependencies.sort().map(name=>{const file=path.join(runDir,name);if(!fs.existsSync(file))return name+':missing';const stat=fs.statSync(file);return name+':'+stat.size+':'+stat.mtimeMs}).join('|')).digest('hex');
  if(fs.existsSync(cached)){const value=JSON.parse(fs.readFileSync(cached));if(value.version===2&&value.sourceStamp===stamp)return value;}
  const read=name=>{const file=path.join(runDir,name);return fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):null};
  const result=read('result.json'),worker=read('worker-result.json'),request=read('request.json');
  if(!fs.existsSync(path.join(runDir,'html/config.js')))return null;
  const tests=readTests(runDir),compared=worker?.plan?.comparable||request?.urls||[...new Set(tests.map(test=>test.url).filter(Boolean))];
  const coverage=result?.scope||{compared,included:worker?.plan?.included?.length??compared.length,newPages:worker?.plan?.newPages||[],excluded:worker?.plan?.excludedCount||0,truncated:worker?.inventory?.truncated||false};
  coverage.viewports ||= request?.settings?.viewports;
  const value=save(runDir,{...create({siteUrl:site.url,runId,tests,coverage,reportPath,finished:result?.finished||site.latest?.time}),sourceStamp:stamp});attach(runDir,value);return value;
}
module.exports={create,readTests,save,attach,fromStored};
