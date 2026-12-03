const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { gunzipSync } = require('node:zlib');
const browserRuntime = require('./browser.cjs');
const scope = require('./scope.cjs');
const journal = require('./journal.cjs');
const CLI = path.join(__dirname, 'backstop-runner.cjs');
const send = data => { if(data.message) journal.record({phase:'task',step:'progress',status:'info',message:data.message});process.stdout.write(JSON.stringify(data) + '\n'); };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function scanOnce(input) {
  const rules = input.settings;
  const browser = await browserRuntime.launch({ headless: true, viewport: { width: 1440, height: 1000 } });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const first = await journal.measure({phase:'discovery',step:'discovery-page',timing:'discovery',url:input.url,message:'Открываем главную страницу для обхода, до 30 с'},()=>page.goto(input.url, { waitUntil: 'domcontentloaded', timeout: 30000 }));
    if (!first || first.status() >= 400) throw new Error('Главная страница вернула HTTP ' + first?.status());
    const origin = new URL(page.url()).origin;
    const aliases = new Set([origin, new URL(input.url).origin]);
    const queue = [], queued = new Set(), visited = new Set(), pages = [], errors = [], warnings = [];
    let querySkipped = 0, budgetReached = false;
    const add = value => {
      try {
        const url = new URL(value, origin);
        if (!['http:', 'https:'].includes(url.protocol) || !aliases.has(url.origin) || url.username || url.password) return;
        url.hash = ''; url.origin !== origin && (url.host = new URL(origin).host, url.protocol = new URL(origin).protocol);
        if (/\.(?:png|jpe?g|gif|webp|svg|ico|pdf|zip|rar|7z|mp[34]|woff2?|ttf|css|js|xml|gz|xlsx?|docx?|exe)$/i.test(url.pathname)) return;
        for (const key of [...url.searchParams.keys()]) if (/^(utm_|gclid$|yclid$|fbclid$)/i.test(key)) url.searchParams.delete(key);
        if (url.search && !rules.includeQueries) { querySkipped++; return; }
        url.searchParams.sort();
        if (!queued.has(url.href)) {
          if (queued.size >= rules.maxPages) { budgetReached = true; return; }
          queued.add(url.href); queue.push(url.href);
        }
      } catch {}
    };
    add(origin + '/'); rules.manualUrls.forEach(add);
    const read = async url => {
      const done=journal.start({phase:'discovery',step:'sitemap',timing:'discovery',url,message:'Читаем robots.txt / карту сайта, до 10 с'});
      try { const response = await fetch(url, { signal: AbortSignal.timeout(10000) }); if (!aliases.has(new URL(response.url).origin)) throw new Error('Внешний sitemap'); if (!response.ok) throw new Error('HTTP ' + response.status); let bytes = Buffer.from(await response.arrayBuffer()); if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes, { maxOutputLength: 12e6 }); if (bytes.length > 12e6) throw new Error('Sitemap слишком большой');done();return bytes.toString('utf8'); }
      catch(error){done({status:'warning',level:'warning',message:'Необязательный файл обхода не прочитан: '+error.message});throw error;}
    };
    const sitemapQueue = [origin + '/sitemap.xml'], sitemapSeen = new Set();
    try { const robots = await read(origin + '/robots.txt'); for (const entry of robots.matchAll(/^sitemap:\s*(\S+)/gim)) sitemapQueue.push(entry[1]); } catch {}
    while (sitemapQueue.length && sitemapSeen.size < 100 && !budgetReached) {
      const url = sitemapQueue.shift();
      if (sitemapSeen.has(url)) continue; sitemapSeen.add(url);
      try {
        if (!aliases.has(new URL(url).origin)) continue;
        const xml = await read(url);
        const data = await page.evaluate(xml => {
          const doc = new DOMParser().parseFromString(xml, 'application/xml');
          if (doc.querySelector('parsererror')) throw new Error('Некорректный sitemap');
          const index = doc.documentElement.localName === 'sitemapindex';
          const entries = [...doc.documentElement.children].flatMap(node => [...node.children].filter(child => child.localName === 'loc').map(child => child.textContent.trim()));
          return { index, entries };
        }, xml);
        if (data.index) sitemapQueue.push(...data.entries); else data.entries.forEach(add);
      } catch (error) { if (!url.endsWith('/sitemap.xml')) warnings.push('Не прочитан sitemap: ' + url + ' (' + error.message + ')'); }
    }
    if (sitemapQueue.length && sitemapSeen.size >= 100) warnings.push('Прочитаны первые 100 файлов sitemap.');
    await page.route('**/*', route => ['image', 'media', 'font'].includes(route.request().resourceType()) ? route.abort().catch(() => {}) : route.continue().catch(() => {}));
    let processed = 0;
    for (let index = 0; index < queue.length; index++) {
      const url = queue[index];
      if (visited.has(url)) continue; visited.add(url);
      send({ message: `Обход сайта: ${++processed} из ${queue.length} найденных адресов`, progress: { current: processed, total: queue.length } });
      if (scope.excluded(url, rules)) { journal.record({phase:'discovery',step:'excluded',status:'info',url,message:'Страница исключена: загрузку пропускаем'});pages.push({ url, title: '', skipped: true }); continue; }
      try {
        const response = await journal.measure({phase:'discovery',step:'discovery-page',timing:'discovery',url,message:'Ищем ссылки на странице, ожидание до 20 с'},()=>page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 }));
        const final = new URL(page.url()); final.hash = '';
        if (!aliases.has(final.origin)) { errors.push({ url, error: 'Перенаправление на другой сайт' }); continue; }
        if (!response || !/text\/html|application\/xhtml/i.test(response.headers()['content-type'] || '')) continue;
        if (response.status() >= 400) { journal.record({phase:'discovery',step:'http',status:'error',level:'error',url,message:'Страница вернула HTTP '+response.status()});pages.push({ url, title: '', error: 'HTTP ' + response.status() }); continue; }
        await pause(250);
        const data = await page.evaluate(() => ({ title: document.title, links: [...document.querySelectorAll('a[href]')].map(a => a.href) }));
        if (!pages.some(item => item.url === final.href)) pages.push({ url: final.href, title: data.title });
        visited.add(final.href); data.links.forEach(add);
      } catch (error) { pages.push({ url, title: '', error: error.message }); }
      await pause(100);
    }
    return { pages, origin, time: new Date().toISOString(), truncated: budgetReached || sitemapQueue.length > 0, querySkipped, errors, warnings, limit: rules.maxPages };
  } finally { await browser.close().catch(() => {}); }
}
async function scan(input) {
  if (input.settings.selectedPages.length) {
    const plan=scope.plan({url:input.url,inventory:input.inventory,baseline:input.baseline},input.settings);
    return {pages:plan.pages.map(page=>({url:page.url,title:page.title||''})),origin:input.inventory?.origin||new URL(input.url).origin,time:new Date().toISOString(),truncated:false,querySkipped:0,errors:[],warnings:[],mode:'selected'};
  }
  for (let attempt=0;attempt<2;attempt++) try { return await scanOnce(input); }
  catch(error) { if(attempt || !browserRuntime.transient(error)) throw error; journal.record({phase:'discovery',step:'retry',level:'warning',status:'warning',message:'Chromium закрыл вкладку: повторяем обход сайта'});send({message:'Chromium закрыл вкладку. Повторяем обход в новом браузере…'}); }
}
async function capture(input) {
  const { runDir, action, urls, baseline, settings } = input;
  const VIEWPORTS = scope.viewports(settings.viewports);
  const totalShots = urls.length * VIEWPORTS.length;
  const endCapture = journal.start({phase:'capture',step:'capture-set',message:`BackstopJS: ${urls.length} страниц × ${VIEWPORTS.length} размеров, съёмка последовательно`,pageCount:urls.length,totalShots,concurrency:1});
  const referencePath = path.join(runDir, action === 'reference' ? 'reference' : 'masked-reference');
  fs.mkdirSync(referencePath, { recursive: true });
  const baselinePages = new Map((baseline?.pages || []).map(item => [item.url, item]));
  const config = { id: 'visual_check', viewports: VIEWPORTS,
    scenarios: urls.map(url => ({ label: scope.labelFor(url), url, selectors: ['document'], onBeforeScript: 'before.cjs', onReadyScript: 'site-prepare.cjs',
      misMatchThreshold: 0.1, requireSameDimensions: true, delay: 300, vc: { runDir, referencePath, settings, baselineDir: baselinePages.get(url)?.sourceRun ? path.join(path.dirname(input.baselineDir),baselinePages.get(url).sourceRun) : input.baselineDir, baselinePage: baselinePages.get(url) } })),
    paths: { bitmaps_reference: referencePath, bitmaps_test: path.join(runDir, 'test'), engine_scripts: __dirname, html_report: path.join(runDir, 'html'), ci_report: path.join(runDir, 'ci') },
    report: ['browser', 'CI'], openReport: false, engine: 'playwright', engineOptions: { browser: 'chromium', headless: true, ignoreHTTPSErrors: true, timeout: 60000, waitTimeout: 45000, args: ['--no-sandbox', '--disable-dev-shm-usage'] }, asyncCaptureLimit: 1, asyncCompareLimit: 2 };
  fs.writeFileSync(path.join(runDir, 'config.json'), JSON.stringify(config, null, 2));
  let log = '', code = 0, completed = 0, attempt = 0, nativeLines='';
  fs.writeFileSync(path.join(runDir,'run.log'),'');
  const execute = () => new Promise((resolve, reject) => {
    const endEngine=journal.start({phase:'capture',step:'engine',message:'Запускаем BackstopJS',attempt:++attempt});
    const child = spawn(process.execPath, [CLI, action, '--config=' + path.join(runDir, 'config.json')], { cwd: runDir, env: { ...process.env, BACKSTOP_DEMO: '0',VC_CAPTURE_ATTEMPT:String(attempt) }, stdio: ['ignore', 'pipe', 'pipe'] });
    const append = chunk => { const text = chunk.toString().replace(/\x1b\[[0-9;]*m/g, ''); log = (log + text).slice(-1500000);fs.appendFileSync(path.join(runDir,'run.log'),text);send({ log: text });
      nativeLines+=text;const lines=nativeLines.split('\n');nativeLines=lines.pop();
      for(const line of lines) {
        if(/Executing core for "report"/.test(line)) journal.record({phase:'compare',step:'compare-start',status:'info',message:'BackstopJS сравнивает снимки и создаёт отчёт'});
        if(/Writing browser report/.test(line)) journal.record({phase:'report',step:'report-start',status:'info',message:'Собираем HTML-отчёт BackstopJS'});
        if(/encountered an error|TimeoutError|Reference image not found/.test(line)) journal.record({phase:'capture',step:'engine-warning',level:'warning',status:'warning',message:line.trim()});
      }
      if (text.includes('x Close Browser')) { completed++; send({ message: `Снимки: ${completed} из ${totalShots}`, progress: { current: completed, total: totalShots } }); } };
    child.stdout.on('data', append); child.stderr.on('data', append); child.on('error', reject); child.on('close', code=>{endEngine({level:code?'warning':'info',message:'BackstopJS завершил работу · код '+code});resolve(code)});
  });
  if (urls.length) {
    code=await execute();
    if(code!==0 && browserRuntime.transient(log)) { completed=0;journal.record({phase:'capture',step:'retry',status:'warning',level:'warning',message:'Повторяем съёмку после обрыва Chromium; счётчик снимков начинается заново'});send({message:'Chromium прервал съёмку. Повторяем запуск один раз…'});code=await execute(); }
  }
  endCapture({message:'Съёмка и обработка BackstopJS завершены'});
  if (action === 'test') return { code, log: log.slice(-18000) };
  const pages = [], failed = [];
  for (const url of urls) {
    const label = scope.labelFor(url), images = {};
    for (let i = 0; i < VIEWPORTS.length; i++) {
      const vp = VIEWPORTS[i], name = `visual_check_${label}_0_document_${i}_${vp.label}.png`, file = path.join(referencePath, name);
      if (fs.existsSync(file)) { const data = fs.readFileSync(file); if (data.length > 24 && data.readUInt32BE(16) >= vp.width && data.readUInt32BE(20) >= vp.height) images[vp.label] = name; }
    }
    if (Object.keys(images).length === VIEWPORTS.length) pages.push({ url, label, images }); else failed.push(url);
  }
  return { pages, failed, code, log: log.slice(-18000) };
}
async function run(input) {
  if(input.action==='scan') return scan(input);
  const rules = input.settings;
  const selectedPlan = rules.selectedPages.length ? scope.plan({url:input.url,inventory:input.inventory,baseline:input.baseline},rules) : null;
  const inventory = selectedPlan ? {pages:selectedPlan.pages.map(page=>({url:page.url,title:page.title||''})), origin:input.inventory?.origin || new URL(input.url).origin, time:new Date().toISOString(),truncated:false,querySkipped:0,errors:[],warnings:[],mode:'selected'} : await scan(input);
  const plan = scope.plan({url:input.url,inventory,baseline:input.baseline},rules);
  const urls = input.action==='reference' ? plan.included : plan.comparable;
  if(!plan.included.length) throw new Error('Все страницы исключены. Измените список страниц или исключения.');
  send({message:`${selectedPlan?'Выбрано':'Найдено'} страниц: ${plan.included.length}. Начинаем съёмку.`});
  const result = await capture({...input,urls});
  return {...result,inventory,plan};
}
if (require.main === module) {
  const input = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  run(input).then(result => fs.writeFileSync(path.join(input.runDir, 'worker-result.json'), JSON.stringify(result))).catch(error => { journal.record({phase:'task',step:'worker-error',status:'error',level:'error',message:error.message});send({ log: error.stack }); fs.writeFileSync(path.join(input.runDir, 'worker-result.json'), JSON.stringify({ error: error.message })); process.exitCode = 1; });
}
module.exports = { scan, capture, run };
