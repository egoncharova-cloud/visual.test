const fs=require('node:fs'),path=require('node:path');
const {PNG}=require('pngjs');
const scope=require('./scope.cjs');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
function inspect(site,storage,requestedRun){
  if(!site?.latest||!site.baseline?.pages)return {run:null,pages:[]};
  const run=requestedRun||site.latest.run,dir=path.join(storage,site.id,'runs',run);
  const source=fs.readFileSync(path.join(dir,'html/config.js'),'utf8').trim();
  const tests=JSON.parse(source.slice(7,-2)).tests;
  const request=read(path.join(dir,'request.json'));
  const viewports=scope.viewports(request.settings?.viewports).map(vp=>vp.label);
  const pages=[];
  for(const url of new Set(tests.filter(test=>test.status!=='pass').map(test=>test.pair.url))){
    const rows=tests.filter(test=>test.pair.url===url);
    const current=site.baseline.pages.find(page=>page.url===url);
    const original=request.baseline?.pages?.find(page=>page.url===url);
    const accepted=current?.acceptedFrom===run;
    let reason='';
    if(!accepted){
      if(run!==site.latest.run)reason='Это отчёт предыдущей проверки. Принимайте изменения в последнем отчёте.';
      else if(!current||!original||(current.sourceRun||site.baseline.run)!==(original.sourceRun||request.baseline.run)||JSON.stringify(current.images)!==JSON.stringify(original.images))reason='Эталон этой страницы уже обновлён. Запустите новую проверку.';
      else if(viewports.some(vp=>!rows.some(test=>test.pair.viewportLabel===vp&&!test.pair.error&&!test.pair.engineErrorMsg&&test.pair.test)))reason='Страница снята не полностью или с ошибкой. Повторите проверку.';
      else for(const vp of viewports){
        const file=path.join(dir,'snapshots',scope.labelFor(url)+'_'+vp+'.json');
        const raw=path.join(dir,'raw-test',current.images[vp]);
        if(!fs.existsSync(file)||!read(file).html||!fs.existsSync(raw)){reason='Этот старый запуск не сохранял исходники для принятия. Запустите проверку ещё раз — эталон переснимать не нужно.';break;}
      }
    }
    pages.push({url,accepted,acceptedAt:accepted?current.updatedAt:null,available:!accepted&&!reason,reason});
  }
  return {run,pages,baselineUpdatedAt:site.baseline.time};
}
function accept(site,storage,run,url){
  const candidate=inspect(site,storage);
  if(candidate.run!==run)throw Error('Результат устарел. Обновите окно.');
  const item=candidate.pages.find(page=>page.url===url);
  if(!item)throw Error('На этой странице нет изменений для принятия.');
  if(item.accepted)throw Error('Изменения этой страницы уже приняты.');
  if(!item.available)throw Error(item.reason);
  const page=site.baseline.pages.find(page=>page.url===url),dir=path.join(storage,site.id,'runs',run);
  const sizes=scope.viewports(read(path.join(dir,'request.json')).settings?.viewports);
  const viewports=sizes.map(vp=>vp.label);
  // Validate both captures before writing anything; source captures and old references stay intact.
  for(const vp of sizes){const image=PNG.sync.read(fs.readFileSync(path.join(dir,'raw-test',page.images[vp.label])));if(image.width<vp.width||image.height<vp.height)throw Error('Исходный снимок неполный. Повторите проверку.');}
  const ref=path.join(dir,'reference');fs.mkdirSync(ref,{recursive:true});
  for(const vp of viewports)fs.copyFileSync(path.join(dir,'raw-test',page.images[vp]),path.join(ref,page.images[vp]));
  const now=new Date().toISOString();
  const updated={...page,sourceRun:run,updatedAt:now,acceptedFrom:run};
  const baseline={...site.baseline,createdAt:site.baseline.createdAt||site.baseline.time,time:now,pages:site.baseline.pages.map(value=>value.url===url?updated:value),history:[...(site.baseline.history||[]),{url,run,time:now,previousRun:page.sourceRun||site.baseline.run}]};
  baseline.images=baseline.pages.slice(0,1).flatMap(value=>Object.values(value.images).map(name=>`/files/${site.id}/runs/${value.sourceRun||baseline.run}/reference/${name}`));
  return baseline;
}
module.exports={inspect,accept};
