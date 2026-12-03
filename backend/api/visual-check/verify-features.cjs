const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PNG } = require('pngjs');
const JobQueue = require('./app/job-queue.cjs');
const grouping = require('./app/grouping.cjs');
const scope = require('./app/scope.cjs');
const pause = () => new Promise(resolve => setImmediate(resolve));

(async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vrt-features-'));
	const file = path.join(root, 'queue.json'), order = [];
	let release;
	const queue = new JobQueue(file, input => new Promise(resolve => { order.push(input.url); release = () => resolve({ id: input.url, state: 'done' }); }));
	queue.add({ url: 'a' }); await pause();
	const second = queue.add({ url: 'b' });
	assert.equal(queue.add({ url: 'b' }).id, second.id);
	const third = queue.add({ url: 'c' }); queue.cancel(third.id);
	assert.deepEqual(order, ['a']);
	release(); await pause(); await pause();
	assert.deepEqual(order, ['a', 'b']);
	release(); await pause(); await pause();
	assert.equal(queue.list().active, null);
	fs.writeFileSync(file, JSON.stringify({ active: { id: 'old', input: { url: 'a' } }, pending: [{ id: 'waiting', input: { url: 'b' } }], history: [] }));
	const restored = new JobQueue(file, () => {});
	assert.equal(restored.list().history[0].state, 'interrupted');
	assert.equal(restored.list().pending[0].id, 'waiting');

	const image = new PNG({ width: 10, height: 10 }); image.data.fill(255);
	const before = path.join(root, 'before.png'), after = path.join(root, 'after.png');
	fs.writeFileSync(before, PNG.sync.write(image)); image.data[0] = 0; fs.writeFileSync(after, PNG.sync.write(image));
	const block = { key: 'header:0', box: { x: 0, y: 0, width: 10, height: 10 } };
	const metadata = { semanticBefore: { blocks: [block], headings: [], title: '' }, semanticAfter: { blocks: [block], headings: [], title: '' } };
	grouping.capture(metadata, before, after, path.join(root, 'groups'), 'sample');
	assert.equal(metadata.sharedBlocks.length, 1);
	fs.mkdirSync(path.join(root, 'html')); fs.mkdirSync(path.join(root, 'snapshots'));
	const tests = ['https://example.com/a', 'https://example.com/b'].map(url => {
		fs.writeFileSync(path.join(root, 'snapshots', scope.labelFor(url) + '_Desktop.json'), JSON.stringify(metadata));
		return { status: 'fail', pair: { url, viewportLabel: 'Desktop' } };
	});
	fs.writeFileSync(path.join(root, 'html/config.js'), 'report(' + JSON.stringify({ tests }) + ');');
	assert.equal(grouping.build(root).groups[0].pages.length, 2);
	tests[1].pair.viewportLabel = 'Mobile';
	fs.writeFileSync(path.join(root, 'html/config.js'), 'report(' + JSON.stringify({ tests }) + ');');
	assert.equal(grouping.build(root).groups.length, 0);
	console.log('PASS: FIFO, дубликаты, отмена, восстановление очереди, группы по снимкам, разделение устройств');
})().catch(error => { console.error(error); process.exitCode = 1; });
