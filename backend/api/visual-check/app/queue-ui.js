(() => {
	// Демонстрация заменена группами внутри настоящего отчёта.
	document.getElementById('grouping-tab').hidden = true;
	document.getElementById('grouping-view').hidden = true;
	document.getElementById('grouping-view').remove();
	if (location.hash === '#groups') location.hash = 'check';
	window.addEventListener('hashchange', () => { if (location.hash === '#groups') location.hash = 'check'; });
	const panel = document.createElement('section');
	panel.className = 'site-panel';
	document.getElementById('status').after(panel);
	const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
	const action = value => ({ scan: 'Поиск страниц', reference: 'Создание эталона', test: 'Проверка' }[value]);
	const statuses = { done: 'Завершено', error: 'Ошибка', interrupted: 'Прервано перезапуском', cancelled: 'Отменено' };
	let previous = '';
	window.renderQueue = queue => {
		if (!queue) return;
		const serialized = JSON.stringify(queue);
		if (serialized === previous) return;
		previous = serialized;
		panel.innerHTML = `<h2>Очередь запусков</h2><p>Задачи выполняются по порядку, по одной. Можно выбрать другой сайт и добавить следующий запуск.</p>${queue.active ? `<p><strong>Выполняется:</strong> ${action(queue.active.input.action)} · ${escape(queue.active.input.url)}</p>` : '<p>Активных запусков нет.</p>'}<ol>${queue.pending.map(item => `<li style="margin-bottom:12px">${action(item.input.action)} · ${escape(item.input.url)} <button class="secondary" data-cancel="${escape(item.id)}">Убрать из очереди</button></li>`).join('')}</ol>${queue.history.length ? `<details><summary>Последние задачи</summary><ul>${queue.history.map(item => `<li>${statuses[item.state] || escape(item.state)} · ${action(item.input.action)} · ${escape(item.input.url)}${item.message ? ' — ' + escape(item.message) : ''}</li>`).join('')}</ul></details>` : ''}`;
	};
	panel.onclick = async event => {
		const button = event.target.closest('[data-cancel]');
		if (!button) return;
		button.disabled = true;
		try { await api('/api/queue/cancel', { method: 'POST', body: JSON.stringify({ id: button.dataset.cancel }) }); await refresh(); }
		catch (error) { fail(error); button.disabled = false; }
	};
	window.renderQueue(state.queue);
})();
