const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PNG } = require('pngjs');
const scope = require('./scope.cjs');
const evidence = require('./change-evidence.cjs');
const hash = data => crypto.createHash('sha256').update(data).digest('hex');

function crop(image, box) {
	const x = Math.floor(box.x), y = Math.floor(box.y), width = Math.ceil(box.width), height = Math.ceil(box.height);
	if (x < 0 || y < 0 || width < 1 || height < 1 || x + width > image.width || y + height > image.height) return null;
	const result = new PNG({ width, height });
	PNG.bitblt(image, result, x, y, width, height, 0, 0);
	return result;
}

function capture(metadata, referenceFile, currentFile, folder, prefix) {
	const before = PNG.sync.read(fs.readFileSync(referenceFile)), after = PNG.sync.read(fs.readFileSync(currentFile));
	const found = [];
	for (const block of metadata.semanticBefore?.blocks || []) {
		const next = metadata.semanticAfter?.blocks?.find(item => item.key === block.key);
		if (!next) continue;
		const a = crop(before, block.box), b = crop(after, next.box);
		if (!a || !b) continue;
		const first = hash(Buffer.concat([Buffer.from(`${a.width}:${a.height}:`), a.data]));
		const second = hash(Buffer.concat([Buffer.from(`${b.width}:${b.height}:`), b.data]));
		if (first === second) continue;
		fs.mkdirSync(folder, { recursive: true });
		const file = prefix + '-' + block.key.replace(':', '-');
		fs.writeFileSync(path.join(folder, file + '-before.png'), PNG.sync.write(a));
		fs.writeFileSync(path.join(folder, file + '-after.png'), PNG.sync.write(b));
		found.push({ kind: 'block', key: block.key, signature: first + ':' + second, beforeImage: '../groups/' + file + '-before.png', afterImage: '../groups/' + file + '-after.png' });
	}
	metadata.sharedBlocks = found;
}

function build(runDir) {
	const text = fs.readFileSync(path.join(runDir, 'html/config.js'), 'utf8').trim();
	const tests = JSON.parse(text.slice(7, -2)).tests;
	const groups = new Map(), changedPages = new Set();
	for (const { pair, status } of tests) {
		if (status !== 'fail' || pair.error || pair.engineErrorMsg) continue;
		const url = pair.url || pair.scenario?.url, viewport = pair.viewportLabel;
		if (!url || !viewport) continue;
		changedPages.add(url);
		const file = path.join(runDir, 'snapshots', scope.labelFor(url) + '_' + viewport + '.json');
		if (!fs.existsSync(file)) continue;
		const data = JSON.parse(fs.readFileSync(file, 'utf8'));
		for (const change of [...(data.sharedBlocks || []), ...evidence.compare(data.semanticBefore, data.semanticAfter)]) {
			const signature = JSON.stringify([viewport, change.kind, change.key, change.signature || [change.before, change.after]]);
			if (!groups.has(signature)) groups.set(signature, { id: hash(signature).slice(0, 16), viewport, ...change, pages: [] });
			const group = groups.get(signature);
			if (!group.pages.includes(url)) group.pages.push(url);
		}
	}
	return { groups: [...groups.values()].filter(group => group.pages.length > 1), changedPages: [...changedPages] };
}

function attach(runDir) {
	if (!fs.existsSync(path.join(runDir, 'html/config.js'))) return;
	const data = build(runDir), file = path.join(runDir, 'report/index.html');
	fs.writeFileSync(path.join(runDir, 'groups.json'), JSON.stringify(data, null, 2));
	const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
	const panel = `<section id="real-groups" class="notice" style="background:white;color:var(--ink)"><h2>Повторяющиеся изменения · ${data.groups.length}</h2><p>Объединены одинаковые изменения заголовков и одинаковые пары снимков шапки/подвала на нескольких страницах. Компьютер и телефон сгруппированы отдельно. Полные снимки ниже сохраняют все дополнительные отличия.</p>${data.groups.map(group => `<details><summary>${esc(group.kind === 'block' ? group.key.startsWith('header') ? 'Шапка' : 'Подвал' : group.tag || 'Название страницы')} · ${group.viewport === 'Mobile' ? 'Телефон' : 'Компьютер'} · ${group.pages.length} страниц</summary>${group.kind === 'block' ? `<div style="display:flex;gap:12px;overflow:auto"><img style="max-width:48%;object-fit:contain" src="${esc(group.beforeImage)}" alt="Эталон блока"><img style="max-width:48%;object-fit:contain" src="${esc(group.afterImage)}" alt="Новый блок"></div>` : `<p>${esc(group.before)} → ${esc(group.after)}</p>`}<ul>${group.pages.map(url => `<li>${esc(url)}</li>`).join('')}</ul></details>`).join('') || '<p>Подтверждённых повторяющихся изменений не найдено. Все отличия доступны в результатах страниц.</p>'}</section>`;
	fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('<div class="dataset-switch"', panel + '<div class="dataset-switch"'));
}
module.exports = { capture, build, attach };
