const crypto = require('node:crypto');
function normalize(value) {
  const text = String(value || '').trim();
  const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : 'https://' + text);
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error('Укажите адрес сайта, например https://example.com/');
  url.hash = ''; return url.href;
}
const rootUrl = value => new URL(normalize(value)).origin + '/';
const labelFor = url => 'Page_' + crypto.createHash('sha256').update(url).digest('hex').slice(0, 18);
const defaultViewports = () => [{ label: 'Desktop', width: 1440, height: 1000 }, { label: 'Mobile', width: 390, height: 844 }];
function viewports(value) {
	if (value === undefined) return defaultViewports();
	if (!Array.isArray(value) || !value.length || value.length > 10) throw Error('Укажите от 1 до 10 размеров экрана.');
	const labels = new Set();
	return value.map(item => {
		const label = String(item?.label || '').trim(), width = Number(item?.width), height = Number(item?.height);
		if (!/^[A-Za-z0-9_-]{1,64}$/.test(label)) throw Error('Название экрана: латиница, цифры, дефис или подчёркивание, до 64 символов.');
		if (labels.has(label.toLowerCase())) throw Error('Названия экранов должны быть уникальными.');
		labels.add(label.toLowerCase());
		if (![width, height].every(n => Number.isInteger(n) && n >= 100 && n <= 5000)) throw Error('Ширина и высота экрана должны быть целыми числами от 100 до 5000 px.');
		return { label, width, height };
	});
}
function assertViewports(site, rules) {
	if (site?.baseline && JSON.stringify(viewports(site.baseline.viewports)) !== JSON.stringify(rules.viewports)) throw Error('Размеры экранов изменились. Сначала создайте эталон с новыми размерами.');
}
function match(url, pattern) {
  if (!pattern || pattern === '*') return true;
  const target = /^https?:\/\//i.test(pattern) ? url : new URL(url).pathname + new URL(url).search;
  const expression = pattern.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp('^' + expression + '$').test(target);
}
function settings(input = {}) {
  const lines = value => (Array.isArray(value) ? value : String(value || '').split('\n')).map(value => String(value).trim()).filter(Boolean);
  const blockRules = (input.blockRules || []).map(rule => ({ selector: String(rule.selector || '').trim(), pages: String(rule.pages || '*').trim(), name: String(rule.name || rule.selector || '').trim() })).filter(rule => rule.selector);
  if (blockRules.length > 100 || blockRules.some(rule => rule.selector.length > 500 || rule.pages.length > 2000)) throw new Error('Слишком много правил исключения блоков.');
  return { viewports: viewports(input.viewports), pagePatterns: lines(input.pagePatterns).slice(0, 1000), excludedUrls: lines(input.excludedUrls).slice(0, 50000), blockRules,
    maxPages: Math.min(50000, Math.max(1, Math.floor(Number(input.maxPages) || 2000))), includeQueries: input.includeQueries === true,
    manualUrls: lines(input.manualUrls).slice(0, 50000), selectedPages: lines(input.selectedPages).slice(0, 50000) };
}
function excluded(url, rules) { return rules.excludedUrls.includes(url) || rules.pagePatterns.some(pattern => match(url, pattern)); }
function plan(site, rules = settings(site.settings)) {
  const inventory = new Map((site.inventory?.pages || []).map(page => [page.url,page]));
  const selected = rules.selectedPages.map(value => {
    const url = new URL(value, site.url); url.hash='';
    const allowed = [new URL(site.url).origin, site.inventory?.origin].filter(Boolean);
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password || !allowed.includes(url.origin)) throw new Error('Отдельные страницы должны относиться к указанному сайту: ' + value);
    return url.href;
  });
  const all = selected.length ? new Map(selected.map(url => [url,inventory.get(url)||{url,title:''}])) : inventory;
  // Страницы из эталона проверяются и после исчезновения из меню/sitemap.
  if (!selected.length) for (const page of site.baseline?.pages || []) if (!all.has(page.url)) all.set(page.url, { url: page.url, title: '', fromBaseline: true });
  const pages = [...all.values()].map(page => ({ ...page, excluded: excluded(page.url, rules) }));
  const included = pages.filter(page => !page.excluded);
  const known = new Set((site.baseline?.pages || []).map(page => page.url));
  return { pages, included: included.map(page => page.url), comparable: included.filter(page => known.has(page.url)).map(page => page.url),
    newPages: included.filter(page => !known.has(page.url)).map(page => page.url), excludedCount: pages.length - included.length,
    mode: selected.length ? 'selected' : 'site', legacyBaseline: !!site.baseline && !site.baseline.pages, truncated: selected.length ? false : site.inventory?.truncated || false };
}
module.exports = { normalize, rootUrl, match, settings, excluded, labelFor, plan, viewports, assertViewports };
