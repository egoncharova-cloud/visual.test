(() => {
	const panel = document.createElement('section');
	panel.className = 'site-panel';
	panel.innerHTML = '<h2>Размеры экранов</h2><p class="site-small">Ширина и высота в пикселях. После изменения размеров создайте новый эталон. От 1 до 10 экранов.</p><div id="viewport-rows"></div><button type="button" class="secondary" id="add-viewport">Добавить экран</button>';
	document.getElementById('selected-pages').closest('section').after(panel);
	const rows = panel.querySelector('#viewport-rows');
	function add(value = {}) {
		const row = document.createElement('div');
		row.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;align-items:end;margin:12px 0';
		for (const [key, title, type] of [['label','Название (латиницей)','text'],['width','Ширина, px','number'],['height','Высота, px','number']]) {
			const label = document.createElement('label'); label.textContent = title; label.className = 'site-label';
			const input = document.createElement('input'); input.type = type; input.dataset.field = key; input.value = value[key] ?? '';
			input.style.cssText = 'display:block;width:170px;padding:10px;border:1px solid #cbd9cc;border-radius:6px';
			if (type === 'number') { input.min = 100; input.max = 5000; input.step = 1; }
			input.oninput = markDirty; label.append(input); row.append(label);
		}
		const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'secondary'; remove.textContent = 'Удалить';
		remove.onclick = () => { row.remove(); markDirty(); }; row.append(remove); rows.append(row);
	}
	function fill(settings) { rows.replaceChildren(); (settings?.viewports || [{label:'Desktop',width:1440,height:1000},{label:'Mobile',width:390,height:844}]).forEach(add); }
	panel.querySelector('#add-viewport').onclick = () => { if (rows.children.length >= 10) return fail(Error('Можно добавить не более 10 экранов.')); add(); markDirty(); };
	const originalRead = readSettings;
	readSettings = () => ({ ...originalRead(), viewports: [...rows.children].map(row => Object.fromEntries([...row.querySelectorAll('input')].map(input => [input.dataset.field, input.type === 'number' ? Number(input.value) : input.value]))) });
	const originalApply = applyDetail;
	applyDetail = data => { originalApply(data); fill(data.site?.settings); };
	fill(detail?.settings);
})();
