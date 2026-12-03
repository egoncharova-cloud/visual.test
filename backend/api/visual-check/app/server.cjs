const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const failureMessage = require('./failure-message.cjs');
const scope = require('./scope.cjs');
const journal = require('./journal.cjs');
const testSummary = require('./test-summary.cjs');
const acceptance = require('./accept-changes.cjs');
const JobQueue = require('./job-queue.cjs');
const grouping = require('./grouping.cjs');
const ROOT = path.resolve(__dirname, '..');
const STORAGE = process.env.VISUAL_CHECK_STORAGE ? path.resolve(process.env.VISUAL_CHECK_STORAGE) : path.join(ROOT, 'app-storage');
const INDEX = path.join(STORAGE, 'sites.json');
const PORT = Number(process.env.VISUAL_CHECK_PORT || 43127);
const ORIGIN = `http://visual:${PORT}`;
const TOKEN = crypto.randomBytes(24).toString('hex');
fs.mkdirSync(STORAGE, { recursive: true });
let sites = fs.existsSync(INDEX) ? JSON.parse(fs.readFileSync(INDEX, 'utf8')) : [];
function restoreLastJob(){
  const found=[];
  for(const site of sites)for(const run of new Set([site.lastRun,site.latest?.run,site.baseline?.run,site.revision?.replace(/-done$/,'')].filter(Boolean))){
    if(!/^\d+-[a-f0-9]{6}$/.test(run))continue;
    const dir=path.join(STORAGE,site.id,'runs',run),file=path.join(dir,'result.json');
    if(!fs.existsSync(file))continue;
    try{const value=JSON.parse(fs.readFileSync(file));if(!value.id||!value.started)continue;if(value.action==='reference'&&site.baseline?.run===value.id&&site.baseline.failed?.length)value.partial=true;if(value.action==='test'&&site.latest?.run===value.id){const refreshed=testSummary.fromStored(site,dir,value.id,site.latest.report);if(refreshed){value.summaryText=refreshed.text;value.summaryStats=refreshed.stats;}}const log=path.join(dir,'run.log');value.log=fs.existsSync(log)?fs.readFileSync(log,'utf8').slice(-18000):'';found.push(value)}catch{}
  }
  return found.sort((a,b)=>Date.parse(b.started)-Date.parse(a.started))[0]||null;
}
let job = restoreLastJob();
function save() { fs.writeFileSync(INDEX + '.tmp', JSON.stringify(sites, null, 2)); fs.renameSync(INDEX + '.tmp', INDEX); }
function normalize(value) {
  const text = String(value || '').trim();
  const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : 'https://' + text);
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error('Укажите адрес сайта, например https://example.com/');
  url.hash = '';
  return url.href;
}
const siteId = url => crypto.createHash('sha256').update(url).digest('hex').slice(0, 20);
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
function siteReportDetails(template, coverage, tests, runDir) {
  if (!coverage) return template;
  const notes = [];
  const snapshots = path.join(runDir, 'snapshots');
  if (fs.existsSync(snapshots)) for (const file of fs.readdirSync(snapshots)) {
    const data = JSON.parse(fs.readFileSync(path.join(snapshots, file)));
    for (const rule of data.matches || []) if (!rule.before && !rule.after) notes.push(`${rule.selector} — не найден в эталоне и новом снимке (${file.replace('.json', '')})`);
  }
  const list = values => values.map(value => `<li style="overflow-wrap:anywhere">${escapeHtml(value)}</li>`).join('');
  const panel = `<section style="background:#fff;border:1px solid #dce5db;border-radius:10px;padding:20px;margin-bottom:24px;line-height:1.8;font-size:14px"><strong>Объём проверки сайта</strong><p>В списке: ${coverage.total} · Включено: ${coverage.included} · Исключено: ${coverage.excluded} · Проверено с эталоном: ${coverage.compared.length} · Без эталона: ${coverage.newPages.length}</p>${coverage.truncated ? '<p style="color:#a2642f">Обход остановлен на установленном пределе. Этот отчёт не охватывает весь сайт.</p>' : ''}${coverage.newPages.length ? `<details><summary>Страницы без эталона (${coverage.newPages.length}) — не считаются совпавшими</summary><ul>${list(coverage.newPages)}</ul></details>` : ''}${coverage.blockRules.length ? `<details><summary>Исключённые блоки (${coverage.blockRules.length})</summary><ul>${list(coverage.blockRules.map(rule => `${rule.name}: ${rule.selector}; страницы: ${rule.pages}`))}</ul><p>Области блока в эталоне и новом снимке закрыты одинаковыми белыми масками. Исходный эталон сохранён.</p></details>` : ''}${notes.length ? `<details><summary>Не найденные блоки (${notes.length})</summary><ul>${list(notes)}</ul></details>` : ''}</section>`;
  return template.replace('<div class="dataset-switch"', panel + '<div class="dataset-switch"').replace('1 страница · 2 устройства', `${new Set(tests.map(test => test.label)).size} страниц · экранов: ${scope.viewports(coverage.viewports).length}`).replace('Баннер cookie включён в сравнение.', coverage.blockRules.length ? 'Указанные в настройках блоки исключены одинаковыми масками.' : 'Блоки сравниваются без исключений.');
}
function writeReport(site, runDir, coverage) {
  const VIEWPORTS = scope.viewports(coverage.viewports);
  const source = path.join(runDir, 'html/config.js');
  const text = fs.existsSync(source) ? fs.readFileSync(source, 'utf8').trim() : 'report({"tests":[]});';
  if (!text.startsWith('report(') || !text.endsWith(');')) throw new Error('Не удалось прочитать результат сравнения.');
  const report = JSON.parse(text.slice(7, -2));
  const target = path.join(runDir, 'report');
  const tests = report.tests.map(({ pair, status }) => {
    const vp = VIEWPORTS.find(v => v.label === pair.viewportLabel);
    const image = value => value ? path.relative(target, path.resolve(runDir, 'html', value)).split(path.sep).join('/') : null;
    return { label: pair.url || pair.scenario?.url || pair.label || 'Страница сайта', device: vp?.label === 'Mobile' ? 'Телефон' : vp?.label === 'Desktop' ? 'Компьютер' : pair.viewportLabel, width: vp?.width, height: vp?.height,
      status: pair.error || pair.engineErrorMsg ? 'error' : status === 'pass' ? 'pass' : 'fail', percent: pair.diff ? Number(pair.diff.rawMisMatchPercentage ?? pair.diff.misMatchPercentage) : null,
      threshold: pair.misMatchThreshold, sameDimensions: pair.diff?.isSameDimensions, error: pair.error || pair.engineErrorMsg || null,
      reference: image(pair.reference), current: image(pair.test), diff: image(pair.diffImage) };
  });
  const dataset = [{ key: 'normal', time: new Date().toISOString(), tests }];
  let template = fs.readFileSync(path.join(ROOT, 'scripts/report-template.html'), 'utf8');
  template = template.replace('/* REPORT_DATA */', () => JSON.stringify(dataset).replace(/</g, '\\u003c'))
    .replaceAll('https://altera.media/', escapeHtml(site.url)).replaceAll('altera.media', escapeHtml(new URL(site.url).host))
    .replaceAll('Альтера', escapeHtml(new URL(site.url).host)).replaceAll('альтера', 'Проверка')
    .replaceAll('../data/html-report/index.html', '../html/index.html').replace('АЛЬТЕРА / ВИЗУАЛЬНЫЙ КОНТРОЛЬ', 'ВИЗУАЛЬНЫЙ КОНТРОЛЬ');
  template = siteReportDetails(template, coverage, tests, runDir);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'index.html'), template);
  return tests;
}
let activeProcess = null;
function getSite(url, create = false) {
  const root = scope.rootUrl(url);
  let site = sites.find(item => item.url === root);
  if (!site && create) { site = { id: siteId(root), url: root }; sites.unshift(site); }
  return site;
}
function summary(site) {
  return { id: site.id, url: site.url, revision: site.revision || '',
    inventory: site.inventory ? { time: site.inventory.time, pageCount: site.inventory.pages.length, truncated: site.inventory.truncated } : null,
    baseline: site.baseline ? { run: site.baseline.run, time: site.baseline.time, pageCount: site.baseline.pages?.length || 1, legacy: !site.baseline.pages } : null,
    latest: site.latest };
}
function startJob(url, action, replace, inputSettings, completed) {
  if (job?.state === 'running') throw new Error('Дождитесь завершения текущей задачи или остановите её.');
  const site = getSite(url, true);
  const rules = scope.settings(inputSettings || site.settings);
  if (action === 'test') scope.assertViewports(site, rules);
  let plan = scope.plan(site, rules);
  if (action === 'reference' && site.baseline && !replace) throw new Error('Подтвердите обновление эталона.');
  if (action === 'test' && !site.baseline?.pages) throw new Error('Нужен новый эталон сайта. Старый эталон одной страницы сохранён на диске.');
  let urls = action === 'test' ? plan.comparable : plan.included;
  const run = Date.now() + '-' + crypto.randomBytes(3).toString('hex');
  const runDir = path.join(STORAGE, site.id, 'runs', run);
  fs.mkdirSync(runDir, { recursive: true });
  site.settings = rules; site.revision = run; site.lastRun=run; save();
  const request = { url: site.url, action, settings: rules, urls, runDir, baseline: site.baseline, inventory: site.inventory,
    baselineDir: site.baseline ? path.join(STORAGE, site.id, 'runs', site.baseline.run) : null };
  fs.writeFileSync(path.join(runDir, 'request.json'), JSON.stringify(request));
  job = { id: run, siteId: site.id, url: site.url, action, state: 'running', started: new Date().toISOString(),
    message: action === 'scan' || !rules.selectedPages.length ? 'Автоматически находим страницы сайта перед съёмкой…' : `Готовим выбранные страницы: ${plan.included.length}. Остальной сайт не обходим.`, log: '' };
  const journalFile=path.join(runDir,'events.jsonl');
  journal.record({phase:'task',step:'job-start',status:'info',message:'Задача запущена: '+({scan:'поиск страниц',reference:'сохранение эталона',test:'проверка сайта'}[action]),url:site.url},journalFile);
  const child = spawn(process.execPath, [path.join(__dirname, 'site-worker.cjs'), path.join(runDir, 'request.json')], { cwd: runDir, env:{...process.env,VC_EVENTS_FILE:journalFile},detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  activeProcess = child;
  let timedOut = false, stopped = false, buffer = '';
  const terminate = () => { try { process.kill(-child.pid, 'SIGTERM'); } catch {} setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} },5000).unref(); };
  const timer = setTimeout(() => { timedOut = true; terminate(); }, action === 'scan' ? Math.min(2140000000, rules.maxPages * 25000 + 120000) : Math.min(2140000000, Math.max(240000, (rules.selectedPages.length || rules.maxPages) * 240000)));
  job.cancel = () => { stopped = true; terminate(); };
  child.stdout.on('data', chunk => {
    buffer += chunk.toString();
    const lines = buffer.split('\n'); buffer = lines.pop();
    for (const line of lines) try { const event = JSON.parse(line); if (event.log) job.log = (job.log + event.log).slice(-18000); if (event.message) job.message = event.message; if (event.progress) job.progress = event.progress; } catch { job.log = (job.log + line + '\n').slice(-18000); }
  });
  child.stderr.on('data', chunk => { job.log = (job.log + chunk).slice(-18000); });
  child.on('error', error => { job.log += error.message; });
  child.on('close', () => {
    clearTimeout(timer); activeProcess = null;
    try {
      if (stopped) throw new Error('Задача остановлена. Предыдущие эталоны и отчёты сохранены.');
      if (timedOut) throw new Error('Время выполнения задачи истекло. Предыдущий эталон сохранён.');
      const resultFile = path.join(runDir, 'worker-result.json');
      if (!fs.existsSync(resultFile)) throw new Error(failureMessage(job.log, 'Задача не завершена.'));
      const result = JSON.parse(fs.readFileSync(resultFile));
      if (result.error) throw new Error(failureMessage(job.log, result.error));
      if (result.inventory) site.inventory = result.inventory;
      if (result.plan) { plan=result.plan; urls=action==='test'?plan.comparable:plan.included; }
      if (action === 'scan') {
        site.inventory = result;
        job.message = `Найдено страниц: ${result.pages.length}. Проверьте список и исключения перед съёмкой.`;
        if (result.truncated) job.message += ' Достигнут предел обхода; это НЕ полный список сайта.';
      } else if (action === 'reference') {
        if (!result.pages.length) throw new Error(failureMessage(result.log, 'Не удалось сохранить эталоны страниц.'));
        site.baseline = { run, viewports: rules.viewports, time: new Date().toISOString(), pages: result.pages, failed: result.failed,
          createdAt: new Date().toISOString(), images: result.pages.slice(0, 1).flatMap(page => Object.values(page.images).map(name => `/files/${site.id}/runs/${run}/reference/${name}`)) };
        site.latest = null;
        job.message = `Эталон готов для ${result.pages.length} страниц (${result.pages.length * rules.viewports.length} снимков).`;
        if (result.failed.length) {job.partial=true;job.message += ` Не удалось снять: ${result.failed.length}. Они останутся без эталона и будут отмечены отдельно.`;}
      } else {
        if (urls.length && !fs.existsSync(path.join(runDir, 'html/config.js'))) throw new Error(failureMessage(result.log || job.log, 'Не удалось сформировать отчёт.'));
        job.scope = { viewports: rules.viewports, total: plan.pages.length, included: plan.included.length, excluded: plan.excludedCount, newPages: plan.newPages,
          compared: urls, blockRules: rules.blockRules, truncated: plan.truncated };
        const endReport=journal.start({phase:'report',step:'custom-report',timing:'report',message:'Собираем отчёт по выбранному шаблону'},journalFile);
        let tests;try{tests=writeReport(site, runDir, job.scope);endReport()}catch(error){endReport({status:'error',level:'error',message:error.message});throw error;}
        const counts = { pass: 0, fail: 0, error: 0 }; tests.forEach(test => counts[test.status]++);
        const generated=testSummary.save(runDir,testSummary.create({siteUrl:site.url,runId:run,tests:testSummary.readTests(runDir),coverage:job.scope,reportPath:`/files/${site.id}/runs/${run}/report/index.html`}));
        testSummary.attach(runDir,generated);
        grouping.attach(runDir);
        job.summaryText=generated.text;job.summaryStats=generated.stats;
        site.latest = { run, time: new Date().toISOString(), ...counts, pageCount: urls.length, newCount: plan.newPages.length, report: `/files/${site.id}/runs/${run}/report/index.html` };
        job.state = counts.error ? 'error' : 'done';
        job.message = `Проверено страниц: ${urls.length}. Совпадений: ${counts.pass}, отличий: ${counts.fail}, ошибок: ${counts.error}. Без эталона: ${plan.newPages.length}.`;
      }
      if (job.state === 'running') job.state = 'done';
      site.revision = run + '-done'; save();
    } catch (error) { job.state = 'error'; job.message = error.message; }
    if(action==='test'&&!job.summaryText){
      const failure={version:1,runId:run,siteUrl:site.url,finished:new Date().toISOString(),status:'error',stats:{checkedPages:0},reportPath:null,text:'Проверка сайта '+site.url+' не завершена.\n'+job.message+'\nРезультат не считается успешной проверкой сайта.'};
      testSummary.save(runDir,failure);job.summaryText=failure.text;job.summaryStats=failure.stats;
    }
    job.finished = new Date().toISOString(); delete job.cancel;
    journal.record({phase:'task',step:'job-end',status:job.state==='error'?'error':'done',level:job.state==='error'?'error':'info',message:job.message},journalFile);
    if(!fs.existsSync(path.join(runDir,'run.log')))fs.writeFileSync(path.join(runDir,'run.log'),job.log);
    fs.writeFileSync(path.join(runDir, 'result.json'), JSON.stringify({ ...job, log: undefined }, null, 2));
    completed?.(job);
  });
  return job;
}

const queue = new JobQueue(path.join(STORAGE, 'queue.json'), input => new Promise((resolve, reject) => {
  try { startJob(input.url, input.action, input.replace, input.settings, resolve); }
  catch (error) { reject(error); }
}));
setImmediate(() => queue.pump());

function json(res, status, data) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); }
async function body(req) { let text = ''; for await (const chunk of req) { text += chunk; if (text.length > 4000000) throw new Error('Слишком большой запрос.'); } return JSON.parse(text); }
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, ORIGIN).pathname;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'GET' && pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace('/* APP_TOKEN */', JSON.stringify(TOKEN)).replace('</body>', '<script src="/visual/viewport-ui.js"></script><script src="/visual/queue-ui.js"></script></body>'));
    }
    if (req.method === 'GET' && pathname === '/viewport-ui.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(path.join(__dirname, 'viewport-ui.js'), 'utf8')); }
    if (req.method === 'GET' && pathname === '/queue-ui.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(path.join(__dirname, 'queue-ui.js'), 'utf8')); }
    if(req.method==='GET'&&pathname==='/report-acceptance.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache'});return res.end(fs.readFileSync(path.join(__dirname,'report-acceptance.js'),'utf8'));}
    if (req.method === 'GET' && pathname === '/api/health') return json(res, 200, { app: 'visual-check', version: 5, features: ['site-scan', 'page-exclusions', 'block-masks','live-journal','test-summary','accept-page-changes','report-acceptance','persistent-queue','real-grouping'], pid: process.pid });
    if (pathname.startsWith('/api/')) {
      if (req.headers['x-visual-token'] !== TOKEN) return json(res, 403, { error: 'Обновите окно приложения.' });
      if (req.method === 'GET' && pathname === '/api/state') return json(res, 200, { sites: sites.map(summary), job: job ? { ...job, scope: undefined } : null, queue: queue.list() });
      if(req.method==='GET'&&pathname==='/api/summary'){
        const site=getSite(new URL(req.url,ORIGIN).searchParams.get('url'));
        if(site&&job?.url===site.url&&job.action==='test'&&job.state==='error'&&job.summaryText){const file=path.join(STORAGE,site.id,'runs',job.id,'summary.json');if(fs.existsSync(file))return json(res,200,{summary:JSON.parse(fs.readFileSync(file))});}
        if(!site?.latest)return json(res,200,{summary:null});
        const runDir=path.join(STORAGE,site.id,'runs',site.latest.run);
        return json(res,200,{summary:testSummary.fromStored(site,runDir,site.latest.run,site.latest.report)});
      }
      if(req.method==='GET'&&pathname==='/api/changes'){
        const site=getSite(new URL(req.url,ORIGIN).searchParams.get('url'));
        const requestedRun=new URL(req.url,ORIGIN).searchParams.get('run');
        if(requestedRun&&!/^\d+-[a-f0-9]{6}$/.test(requestedRun))throw Error('Неизвестный отчёт.');
        return json(res,200,{...acceptance.inspect(site,STORAGE,requestedRun),busy:job?.state==='running'});
      }
      if(req.method==='POST'&&pathname==='/api/accept'){
        const input=await body(req);
        if(job?.state==='running')throw Error('Дождитесь завершения текущей проверки.');
        const site=getSite(input.url);if(!site)throw Error('Сайт не найден.');
        const before=site.baseline;
        site.baseline=acceptance.accept(site,STORAGE,input.run,input.pageUrl);
        site.revision=Date.now()+'-accepted';
        try{save()}catch(error){site.baseline=before;throw error}
        return json(res,200,{site,plan:scope.plan(site),changes:acceptance.inspect(site,STORAGE)});
      }
      if(req.method==='GET'&&pathname==='/api/journal'){
        if(!job)return json(res,200,{jobId:null,events:[],summary:null,total:0});
        const query=new URL(req.url,ORIGIN).searchParams;
        if(query.get('job')&&query.get('job')!==job.id)return json(res,409,{error:'Текущая задача изменилась'});
        const file=path.join(STORAGE,job.siteId,'runs',job.id,'events.jsonl'),data=journal.snapshot(file);
        if(query.get('download')==='1'){
          const raw=path.join(STORAGE,job.siteId,'runs',job.id,'run.log');
          res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
          return res.end('Журнал '+job.id+'\nНачало: '+job.started+'\n\n'+(data.events.length?journal.text(data.events):'Подробные этапы для этого старого запуска не записывались.')+'\n\nТехнический вывод BackstopJS\n'+(fs.existsSync(raw)?fs.readFileSync(raw,'utf8'):job.log||''));
        }
        const level=query.get('level')||'all',q=(query.get('q')||'').toLowerCase();
        const matching=data.events.filter(event=>(level==='all'||(level==='issues'?['warning','error'].includes(event.level):event.level===level))&&(!q||(String(event.url||'')+' '+event.message).toLowerCase().includes(q)));
        return json(res,200,{jobId:job.id,events:matching.slice(-150),summary:data.summary,total:data.events.length,matched:matching.length,legacy:!fs.existsSync(file)});
      }
      if (req.method === 'GET' && pathname === '/api/site') {
        const site = getSite(new URL(req.url, ORIGIN).searchParams.get('url'));
        return json(res, 200, site ? { site, plan: scope.plan(site) } : { site: null, plan: null });
      }
      if (req.method === 'POST' && pathname === '/api/settings') {
        const input = await body(req); if (job?.state === 'running') throw new Error('Дождитесь завершения задачи.');
        const site = getSite(input.url, true); site.settings = scope.settings(input.settings); site.revision = Date.now().toString(); save();
        return json(res, 200, { site, plan: scope.plan(site) });
      }
      if (req.method === 'POST' && pathname === '/api/cancel') { if (job?.state === 'running') job.cancel?.(); return json(res, 200, { ok: true }); }
      if (req.method === 'POST' && pathname === '/api/jobs') {
        const input = await body(req);
        if (!['scan', 'reference', 'test'].includes(input.action)) throw new Error('Неизвестная команда.');
        const url = scope.rootUrl(input.url), site = getSite(url);
        const settings = scope.settings(input.settings || site?.settings);
        scope.plan({ ...site, url }, settings);
        if (input.action === 'reference' && site?.baseline && input.replace !== true) throw Error('Подтвердите обновление эталона.');
        if (input.action === 'test' && !site?.baseline?.pages) throw Error('Сначала создайте эталон сайта.');
        if (input.action === 'test') scope.assertViewports(site, settings);
        return json(res, 202, queue.add({ url, action: input.action, replace: input.replace === true, settings }));
      }
      if (req.method === 'POST' && pathname === '/api/queue/cancel') {
        queue.cancel((await body(req)).id);
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Не найдено' });
    }
    if (req.method === 'GET' && pathname.startsWith('/files/')) {
      const relative = decodeURIComponent(pathname.slice(7));
      const file = path.resolve(STORAGE, relative);
      if (!file.startsWith(STORAGE + path.sep) || !['.html', '.js', '.css', '.png', '.svg', '.woff', '.woff2', '.ttf', '.ico'].includes(path.extname(file))) return json(res, 403, { error: 'Нет доступа' });
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return json(res, 404, { error: 'Файл не найден' });
      const reportMatch=relative.match(/^([a-f0-9]{20})\/runs\/(\d+-[a-f0-9]{6})\/report\/index\.html$/);
      if(reportMatch){
        const site=sites.find(item=>item.id===reportMatch[1]);
        if(site){
          const context=JSON.stringify({token:TOKEN,siteUrl:site.url,run:reportMatch[2]}).replace(/</g,'\\u003c');
          const controls='<script>window.visualReportAcceptance='+context+';</script><script src="/report-acceptance.js"></script>';
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
          return res.end(fs.readFileSync(file,'utf8').replace('</body>',()=>controls+'</body>'));
        }
      }
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(file).pipe(res);
    }
    json(res, 404, { error: 'Не найдено' });
  } catch (error) { json(res, 400, { error: error.message }); }
});
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
server.listen(PORT, '0.0.0.0', () => console.log(`Визуальная проверка запущена на порту ${PORT}`));
