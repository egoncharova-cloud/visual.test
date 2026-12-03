const fs = require('node:fs');
const crypto = require('node:crypto');

// На диск сначала попадает новое состояние, затем задача передаётся исполнителю.
class JobQueue {
	constructor(file, execute) {
		this.file = file;
		this.execute = execute;
		this.state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { pending: [], active: null, history: [] };
		if (this.state.active) {
			this.state.history.unshift({ ...this.state.active, state: 'interrupted', message: 'Запуск прерван перезапуском сервиса. При необходимости запустите его заново.' });
			this.state.active = null;
			this.save();
		}
	}
	save() {
		fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.state, null, 2));
		fs.renameSync(this.file + '.tmp', this.file);
	}
	list() { return { active: this.state.active, pending: this.state.pending, history: this.state.history.slice(0, 20) }; }
	add(input) {
		if (this.state.pending.length >= 100) throw Error('Очередь заполнена: дождитесь завершения задач.');
		const duplicate = [this.state.active, ...this.state.pending].find(item => item && JSON.stringify(item.input) === JSON.stringify(input));
		if (duplicate) return { ...duplicate, duplicate: true };
		const entry = { id: crypto.randomUUID(), input: structuredClone(input), state: 'queued', queuedAt: new Date().toISOString() };
		this.state.pending.push(entry);
		this.save();
		setImmediate(() => this.pump());
		return entry;
	}
	cancel(id) {
		const index = this.state.pending.findIndex(item => item.id === id);
		if (index < 0) throw Error('Ожидающая задача не найдена.');
		const [entry] = this.state.pending.splice(index, 1);
		this.state.history.unshift({ ...entry, state: 'cancelled', finished: new Date().toISOString() });
		this.save();
	}
	async pump() {
		if (this.state.active || !this.state.pending.length) return;
		const entry = this.state.pending.shift();
		this.state.active = { ...entry, state: 'running' };
		this.save();
		try {
			const result = await this.execute(entry.input);
			this.state.history.unshift({ ...entry, state: result.state, run: result.id, message: result.message, finished: result.finished });
		} catch (error) {
			this.state.history.unshift({ ...entry, state: 'error', message: error.message, finished: new Date().toISOString() });
		} finally {
			this.state.active = null;
			this.state.history = this.state.history.slice(0, 20);
			this.save();
			setImmediate(() => this.pump());
		}
	}
}
module.exports = JobQueue;
