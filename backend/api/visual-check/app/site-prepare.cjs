const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');
const scope = require('./scope.cjs');
const prepare = require('./prepare.cjs');
const journal = require('./journal.cjs');
const evidence = require('./change-evidence.cjs');
const grouping = require('./grouping.cjs');
function mask(file, boxes) {
  const image = PNG.sync.read(fs.readFileSync(file));
  for (const box of boxes) {
    const left = Math.min(image.width, Math.max(0, Math.floor(box.x))), right = Math.min(image.width, Math.ceil(box.x + box.width));
    const top = Math.max(0, Math.floor(box.y)), bottom = Math.min(image.height, Math.ceil(box.y + box.height));
    for (let y = top; y < bottom; y++) image.data.fill(255, (y * image.width + left) * 4, (y * image.width + Math.max(left, right)) * 4);
  }
  fs.writeFileSync(file, PNG.sync.write(image));
}
module.exports = async (page, scenario, viewport, isReference) => {
  await prepare(page);
  const options = scenario.vc;
  const snapshotName = scenario.label + '_' + viewport.label + '.json';
  const snapshots = path.join(options.runDir, 'snapshots'); fs.mkdirSync(snapshots, { recursive: true });
  const rules = options.settings.blockRules.filter(rule => scope.match(scenario.url, rule.pages));
  const currentHtml = await page.evaluate(() => {
      const clone = document.documentElement.cloneNode(true), originals = [...document.documentElement.querySelectorAll('*')], copies = [...clone.querySelectorAll('*')];
      originals.forEach((element, index) => { const rect = element.getBoundingClientRect(); if (rect.width && rect.height) copies[index].setAttribute('data-vc-box', JSON.stringify({ x: rect.x + scrollX, y: rect.y + scrollY, width: rect.width, height: rect.height })); });
      const rect = document.documentElement.getBoundingClientRect(); clone.setAttribute('data-vc-box', JSON.stringify({ x: 0, y: 0, width: rect.width, height: rect.height }));
      clone.querySelectorAll('script').forEach(script => { script.textContent = ''; }); return clone.outerHTML;
    });
  if (isReference) {
    const endSnapshot = journal.start({...page.vcTrace,step:'dom',timing:'dom',message:'Сохраняем структуру и координаты блоков для будущих исключений'});
    fs.writeFileSync(path.join(snapshots, snapshotName), JSON.stringify({ url: scenario.url, html: currentHtml }));
    endSnapshot();
    return;
  }
  const baselineFile = options.baselinePage.images[viewport.label];
  const metadata={url:scenario.url,html:currentHtml};
  // Keep the exact unmasked test capture for a later explicit acceptance.
  const rawDir=path.join(options.runDir,'raw-test');fs.mkdirSync(rawDir,{recursive:true});
  const capture=page.screenshot.bind(page);
  page.screenshot=async args=>{const result=await capture(args);if(args?.path){fs.copyFileSync(args.path,path.join(rawDir,baselineFile));try{grouping.capture(metadata,path.join(options.baselineDir,'reference',baselineFile),args.path,path.join(options.runDir,'groups'),scenario.label+'_'+viewport.label);const stored=JSON.parse(fs.readFileSync(path.join(snapshots,snapshotName),'utf8'));fs.writeFileSync(path.join(snapshots,snapshotName),JSON.stringify({...stored,sharedBlocks:metadata.sharedBlocks}));}catch(error){journal.record({...page.vcTrace,step:'grouping',level:'warning',message:'Группировка блока недоступна: '+error.message});}}return result;};
  const snapshot = JSON.parse(fs.readFileSync(path.join(options.baselineDir, 'snapshots', snapshotName), 'utf8'));
  try{const semantic=await evidence.collect(page,snapshot.html,rules);metadata.semanticBefore=semantic.before;metadata.semanticAfter=semantic.after;}
  catch(error){journal.record({...page.vcTrace,step:'summary-evidence',status:'warning',level:'warning',message:'Не удалось уточнить текстовые изменения: '+error.message});}
  fs.writeFileSync(path.join(snapshots,snapshotName),JSON.stringify(metadata));
  const reference = path.join(options.referencePath, baselineFile);
  fs.copyFileSync(path.join(options.baselineDir, 'reference', baselineFile), reference);
  if (!rules.length) return;
  const endMasks = journal.start({...page.vcTrace,step:'masks',timing:'masks',message:`Подготавливаем исключения блоков: ${rules.length} правил`});
  const masks = await page.evaluate(({ rules, html }) => {
    const old = new DOMParser().parseFromString(html, 'text/html');
    const boxes = [], matches = [];
    for (const rule of rules) {
      let before, after;
      try { before = [...old.querySelectorAll(rule.selector)]; after = [...document.querySelectorAll(rule.selector)]; }
      catch { throw new Error('Некорректный селектор блока: ' + rule.selector); }
      before.forEach(element => { const value = element.getAttribute('data-vc-box'); if (value) boxes.push(JSON.parse(value)); });
      after.forEach(element => { const r = element.getBoundingClientRect(); if (r.width && r.height) boxes.push({ x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }); });
      matches.push({ selector: rule.selector, before: before.length, after: after.length });
    }
    return { boxes, matches };
  }, { rules, html: snapshot.html });
  fs.writeFileSync(path.join(snapshots, snapshotName), JSON.stringify({ ...metadata,matches: masks.matches }));
  mask(reference, masks.boxes);
  endMasks({message:`Маски эталона готовы: ${masks.boxes.length} областей`});
  const screenshot = page.screenshot.bind(page);
  page.screenshot = async options => { const result = await screenshot(options); if (options.path) { const done=journal.start({...page.vcTrace,step:'masks',timing:'masks',message:'Применяем исключения к новому снимку'});mask(options.path, masks.boxes);done();return fs.readFileSync(options.path); } return result; };
};
module.exports.mask = mask;
