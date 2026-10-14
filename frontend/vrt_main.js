// Значения подставляются из переменных окружения контейнера frontend (envsubst),
// они заданы в .env в корне репозитория. При открытии файла напрямую с диска
// остаются плейсхолдеры ${VRT_...} — это ожидаемо, в браузер попадает уже
// подставленная версия.
const VERSION = '${VRT_VERSION}'
const API_HOST = '${VRT_API_HOST}'
const WRAPPER_ID = 'vistest';

console.log(`\x1b[44m\x1b[37m Визуальное тестирование запущено [ver. ${VERSION}] \x1b[0m`);


/**
 * Стили кнопок и окна отчёта — в тон страницы Redmine.
 *
 * Оформление снято с темы сайта (Redmine + тема gitmike): плоские кнопки с
 * белым текстом и скруглением 2px, синяя кнопка действия, серая второстепенная,
 * зелёная подтверждение, шапка карточки голубевато-серая с рамкой, ссылки
 * синие, рамки #c8ccd0.
 *
 * Стили добавляются один раз тегом <style> и ограничены селекторами #vistest и
 * .vrt-report, поэтому страницу Redmine не затрагивают.
 *
 * @returns {void}
 */
const injectStyles = () => {
	if (document.getElementById('vistest-styles')) {
		return;
	}

	const style = document.createElement('style');
	style.id = 'vistest-styles';
	style.textContent = `
		#vistest, .vrt-report {
			--vrt-blue: #4a7fbb;
			--vrt-blue-dark: #3a6699;
			--vrt-green: #5cb85c;
			--vrt-green-dark: #4ca64c;
			--vrt-grey: #a0a6ac;
			--vrt-grey-dark: #8b9197;
			--vrt-orange: #e9a13b;
			--vrt-orange-dark: #d18f2c;
			--vrt-border: #c8ccd0;
			--vrt-head-bg: #dfe7ef;
			--vrt-panel-bg: #fbfce8;
			--vrt-title: #16324f;
			--vrt-text: #333;
		}

		#vistest {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: 6px;
			margin-top: 10px;
			padding: 8px 10px;
			background: var(--vrt-panel-bg);
			border: 1px solid var(--vrt-border);
			border-radius: 3px;
		}

		#vistest .vrt-caption {
			margin-right: 6px;
			font-size: 12px;
			font-weight: bold;
			color: var(--vrt-title);
		}

		#vistest button {
			padding: 4px 10px;
			font-size: 12px;
			line-height: 16px;
			color: #fff;
			background: var(--vrt-blue);
			border: none;
			border-radius: 2px;
			cursor: pointer;
		}

		#vistest button:hover {
			background: var(--vrt-blue-dark);
		}

		#vistest button:disabled {
			background: var(--vrt-grey);
			cursor: default;
		}

		/* Цветовые варианты кнопок — как на сайте: синий (действие),
		 * серый (второстепенное), зелёный (подтверждение), оранжевый (отчёт) */
		#vistest button.vrt-grey { background: var(--vrt-grey); }
		#vistest button.vrt-grey:hover { background: var(--vrt-grey-dark); }

		#vistest button.vrt-green { background: var(--vrt-green); }
		#vistest button.vrt-green:hover { background: var(--vrt-green-dark); }

		#vistest button.vrt-orange { background: var(--vrt-orange); }
		#vistest button.vrt-orange:hover { background: var(--vrt-orange-dark); }

		/* Индикатор запроса: текстовый emoji наследует цвет кнопки */
		#vistest .vrt-loading {
			margin-right: 4px;
			font-size: 12px;
		}

		.vrt-report {
			position: fixed;
			top: 0;
			left: 0;
			z-index: 9999;
			display: flex;
			align-items: center;
			justify-content: center;
			width: 100vw;
			height: 100vh;
			background: rgba(0, 0, 0, 0.65);
		}

		.vrt-report__box {
			display: flex;
			flex-direction: column;
			width: 92vw;
			max-width: 1400px;
			height: 88vh;
			overflow: hidden;
			background: #fff;
			border: 1px solid var(--vrt-border);
			border-radius: 3px;
			box-shadow: 0 2px 12px rgba(0, 0, 0, 0.4);
			font-family: inherit;
		}

		/* Шапка окна повторяет шапку карточки задачи на странице */
		.vrt-report__head {
			display: flex;
			flex-shrink: 0;
			align-items: center;
			gap: 12px;
			padding: 8px 12px;
			background: var(--vrt-head-bg);
			border-bottom: 1px solid var(--vrt-border);
		}

		.vrt-report__title {
			font-size: 14px;
			font-weight: bold;
			color: var(--vrt-title);
		}

		.vrt-report__meta {
			font-size: 12px;
			color: var(--vrt-text);
		}

		.vrt-report__meta b { font-weight: bold; }

		.vrt-report__meta .vrt-ok { color: var(--vrt-green-dark); }
		.vrt-report__meta .vrt-fail { color: #c0392b; }

		.vrt-report__actions {
			display: flex;
			gap: 6px;
			margin-left: auto;
		}

		.vrt-report__actions button {
			padding: 4px 12px;
			font-size: 12px;
			line-height: 16px;
			color: #fff;
			border: none;
			border-radius: 2px;
			cursor: pointer;
		}

		.vrt-report__actions .vrt-green { background: var(--vrt-green); }
		.vrt-report__actions .vrt-green:hover { background: var(--vrt-green-dark); }

		.vrt-report__actions .vrt-grey { background: var(--vrt-grey); }
		.vrt-report__actions .vrt-grey:hover { background: var(--vrt-grey-dark); }

		.vrt-report__frame {
			flex: 1;
			width: 100%;
			border: none;
		}
	`;

	document.head.appendChild(style);
}


const showConsole = (data, title = '') => {
	console.log(`\x1b[41m\x1b[37m (Ответ API) ${title}: \x1b[0m`);
	console.log(data);
}

/**
 * Обёртка над fetch: всегда возвращает JSON, при ошибке отдаёт { status: 'error', message }
 *
 * @param path
 * @param options
 * @returns {Promise<any>}
 */
const apiRequest = async (path, options = {}) => {
	let res;
	try {
		res = await fetch(`${API_HOST}${path}`, {
			headers: { 'Content-Type': 'application/json' },
			...options,
		});
	} catch (e) {
		return { status: 'error', message: `Нет связи с API: ${e.message}` };
	}

	try {
		return await res.json();
	} catch {
		return { status: 'error', message: `API вернул не-JSON ответ (HTTP ${res.status})` };
	}
}

// Запросы к API

/**
 * Проверка работы API
 *
 * @returns {Promise<void>}
 */
const apiCheckStatus = async () => {
	const data = await apiRequest('/');

	showConsole(data);
}

/**
 * Создание конфига
 *
 * @param name
 * @returns {Promise<void>}
 */
const apiCreateProject = async name => {
	const data = await apiRequest(`/site/${name}`, { method: 'POST' });

	showConsole(data.message, 'Создание конфига');
}

/**
 * Создание рефернеса (после заполнения конфига)
 *
 * @param name
 * @returns {Promise<void>}
 */
const apiCreateReference = async name => {
	const data = await apiRequest(`/site/${name}/reference`, { method: 'POST' });

	showConsole(data.result === 'reference_created' ? 'Рефернесы отслеживаемых страниц созданы.' : (data.message || 'Ошибка создания рефернесов'), 'Создание рефернеса');
}

/**
 * Показать в консоли итог публикации комментария в задачу Redmine.
 *
 * Отправка комментария не ломает саму проверку, поэтому её результат приходит
 * отдельным полем в ответе API. Без этой строки легко не заметить, что
 * комментарий в задаче не появился — например, из-за отсутствия ID задачи
 * в адресе или из-за неверного ключа.
 *
 * @param {object} [comment] - поле comment из ответа API
 * @returns {void}
 */
const logComment = comment => {
	if (!comment) {
		return;
	}

	const text = comment.posted
		? `Комментарий добавлен в задачу ${comment.issueId}`
		: (comment.error || 'Комментарий в задачу не отправлен');

	showConsole(text, 'Комментарий в задаче');
}

/**
 * Запуск проверки
 *
 * issueId — ID задачи Redmine из адреса страницы: по нему API публикует
 * комментарий с итогами в задаче.
 *
 * @param name
 * @param issueId
 * @returns {Promise<any>}
 */
const apiRunTest = async (name, issueId) => {
	const data = await apiRequest(`/site/${name}/test`, {
		method: 'POST',
		body: JSON.stringify({ issueId }),
	});

	showConsole(data.summary || data.message, 'Запуск проверки');
	logComment(data.comment);

	return data;
}

/**
 * Подтверждение проверки (применяем изменения как рефернесы)
 *
 * @param name
 * @param issueId
 * @returns {Promise<any>}
 */
const apiApproveChanges = async (name, issueId) => {
	const data = await apiRequest(`/site/${name}/approve`, {
		method: 'POST',
		body: JSON.stringify({ issueId }),
	});

	showConsole(data.status === 'error' ? (data.message || 'Ошибка подтверждения') : 'Изменения приняты, референсы обновлены', 'Принятие изменений');
	logComment(data.comment);

	return data;
}

/**
 * Удаление проекта
 *
 * @param name
 * @returns {Promise<void>}
 */
const apiDeleteProject = async name => {
	const data = await apiRequest(`/site/${name}`, { method: 'DELETE' });

	showConsole(data, 'Удаление проекта');
}



/**
 * Добавить кнопку в блок на странице проекта.
 *
 * @param {string} name - подпись
 * @param {Function} callback - обработчик клика
 * @param {string} [variant] - 'grey' | 'green' | 'orange', без него синяя
 * @param {string} [className] - дополнительный класс
 * @returns {HTMLButtonElement}
 */
const addBtn = (name, callback, variant = '', className = '') => {
	const wrapper = document.getElementById(WRAPPER_ID);

	const btn = document.createElement('button');
	btn.textContent = name;
	// Префикс vrt- обязателен: без него классvariant попал бы в стили
	// самой страницы Redmine — там .green и .orange тоже используются
	btn.className = [variant && 'vrt-' + variant, className].filter(Boolean).join(' ');
	btn.addEventListener('click', callback);

	wrapper.appendChild(btn);

	return btn;
}

/**
 * Вставка индикатора 🔄 в кнопку на время запроса.
 *
 * @param {HTMLButtonElement} btn
 * @returns {void}
 */
const setLoading = btn => {
	// Повторный вызов не должен плодить индикаторы: кнопка остаётся
	// заблокированной, но событие может прийти и из других обработчиков
	if (btn.querySelector('.vrt-loading')) {
		return;
	}

	const span = document.createElement('span');
	span.className = 'vrt-loading';
	span.textContent = '🔄';
	btn.insertBefore(span, btn.firstChild);
	btn.disabled = true;
}

/**
 * Снятие индикатора 🔄 с кнопки.
 *
 * @param {HTMLButtonElement} btn
 * @returns {void}
 */
const clearLoading = btn => {
	btn.querySelector('.vrt-loading')?.remove();
	btn.disabled = false;
}

const getProjectName = () => {
	const link = document.querySelector('#main-menu .issues.selected');
	if (link) {
		const href = link.getAttribute('href');
		const match = href.match(/^\/projects\/([^\/]+)\//);
		if (match) {
			return match[1];
		}
	}
	return null;
}

/**
 * ID задачи Redmine из адреса страницы.
 *
 * Страница задачи — /issues/<id>, страница проекта с задачей —
 * /projects/<name>/issues/<id>; обе формы разбираются одной регуляркой.
 * На других страницах задачи нет (например, на обзоре проекта), тогда
 * возвращается null и комментарий в задаче не публикуется: сама проверка
 * при этом работает как обычно.
 *
 * @returns {number|null}
 */
const getIssueId = () => {
	const match = location.pathname.match(/^\/(?:projects\/[^\/]+\/)?issues\/(\d+)/);
	return match ? Number(match[1]) : null;
}

/**
 * Создание проекта
 *
 * @returns {Promise<void>}
 */
const addProject = async (event) => {
	const name = getProjectName();
	if (!name) {
		return;
	}

	const btn = event.currentTarget;
	setLoading(btn);

	try {
		await apiCreateProject(name);
	} finally {
		clearLoading(btn);
	}
}

/**
 * Создаем референсы
 *
 * @returns {Promise<void>}
 */
const createReference = async (event) => {
	const name = getProjectName();
	if (!name) {
		return;
	}

	const btn = event.currentTarget;
	setLoading(btn);

	try {
		await apiCreateReference(name);
	} finally {
		clearLoading(btn);
	}
}

/**
 * Открыть окно с HTML-отчётом BackstopJS.
 *
 * Разметка и оформление повторяют карточку задачи на странице Redmine: рамка,
 * голубевато-серая шапка с названием проекта и кнопками справа, iframe ниже.
 *
 * @param {string} name - код проекта в Redmine
 * @param {object} res - ответ POST /site/:name/test
 * @param {number|null} issueId - ID задачи Redmine из адреса страницы
 * @returns {void}
 */
const openReport = (name, res, issueId) => {
	const overlay = document.createElement('div');
	overlay.className = 'vrt-report';

	const box = document.createElement('div');
	box.className = 'vrt-report__box';

	const head = document.createElement('div');
	head.className = 'vrt-report__head';

	const title = document.createElement('span');
	title.className = 'vrt-report__title';
	title.textContent = `Отчёт визуального тестирования — ${name}`;

	// Итоги прогона под заголовком: без них окно выглядит пустым, хотя
	// самое важное — сколько расхождений — осталось в консоли
	const meta = document.createElement('span');
	meta.className = 'vrt-report__meta';

	const total = document.createElement('b');
	total.textContent = String(res.total ?? 0);
	meta.appendChild(total);
	meta.appendChild(document.createTextNode(' проверок'));

	if (res.failed) {
		meta.appendChild(document.createTextNode(' • '));
		const failed = document.createElement('span');
		failed.className = 'vrt-fail';
		failed.textContent = `различий: ${res.failed}`;
		meta.appendChild(failed);
	} else {
		meta.appendChild(document.createTextNode(' • '));
		const ok = document.createElement('span');
		ok.className = 'vrt-ok';
		ok.textContent = `различий нет`;
		meta.appendChild(ok);
	}

	const actions = document.createElement('div');
	actions.className = 'vrt-report__actions';

	const approveBtn = document.createElement('button');
	approveBtn.className = 'vrt-green';
	approveBtn.textContent = 'Принять изменения';
	approveBtn.addEventListener('click', async () => {
		approveBtn.disabled = true;
		const approveRes = await setReference(name, issueId);
		overlay.remove();

		// Принятие прошло, а комментарий мог не уйти (нет ключа, нет прав) —
		// об этом стоит сказать явно, детали уже в консоли
		alert(approveRes?.comment?.posted
			? 'Изменения приняты'
			: 'Изменения приняты, но комментарий в задаче не отправлен');
	});

	const closeBtn = document.createElement('button');
	closeBtn.className = 'vrt-grey';
	closeBtn.textContent = 'Закрыть';
	closeBtn.addEventListener('click', () => {
		overlay.remove();
	});

	// Escape закрывает окно — привычно для модальных окон и не требует мыши
	const onKeyDown = e => {
		if (e.key === 'Escape') {
			overlay.remove();
			document.removeEventListener('keydown', onKeyDown);
		}
	};
	document.addEventListener('keydown', onKeyDown);

	actions.appendChild(approveBtn);
	actions.appendChild(closeBtn);

	head.appendChild(title);
	head.appendChild(meta);
	head.appendChild(actions);

	const iframe = document.createElement('iframe');
	iframe.className = 'vrt-report__frame';
	iframe.src = `${API_HOST}${res.reportUrl}`;

	box.appendChild(head);
	box.appendChild(iframe);
	overlay.appendChild(box);

	// Клик по затемнению (но не по самому окну) тоже закрывает
	overlay.addEventListener('click', e => {
		if (e.target === overlay) {
			overlay.remove();
			document.removeEventListener('keydown', onKeyDown);
		}
	});

	document.body.appendChild(overlay);
}

const startTest = async (event) => {
	const name = getProjectName();
	if (!name) {
		return;
	}

	// Комментарий с итогами уходит в задачу, открытую сейчас: её ID берём
	// из адреса страницы. На странице без задачи проверка всё равно идёт
	const issueId = getIssueId();

	const btn = event.currentTarget;
	setLoading(btn);

	try {
		const res = await apiRunTest(name, issueId);

		if (!res.reportUrl) {
			alert(res.message || 'Отчёт не сформирован, проверьте консоль браузера');
			return;
		}

		// Проверяем и удаляем существующую кнопку "Открыть отчет"
		const existingBtn = document.querySelector('#' + WRAPPER_ID + ' button.open-report-btn');
		if (existingBtn) {
			existingBtn.remove();
		}

		addBtn('Открыть отчёт', () => openReport(name, res, issueId), 'orange', 'open-report-btn');
	} finally {
		clearLoading(btn);
	}
}

/**
 * Принять изменения: обновить референсы и отметить это в задаче.
 *
 * @param {string} name
 * @param {number|null} issueId
 * @returns {Promise<any>}
 */
const setReference = async (name, issueId) => {
	if (!name) {
		return null;
	}

	return await apiApproveChanges(name, issueId);
}

const init = () => {
	injectStyles();

	const actionsElem = document.querySelector('.attributes .actions');

	let wrapper = document.getElementById(WRAPPER_ID);
	if (!wrapper) {
		wrapper = document.createElement('div');
		wrapper.id = WRAPPER_ID;
		actionsElem.insertAdjacentElement('afterend', wrapper);

		// Подпись блока, чтобы кнопки не висели без контекста
		const caption = document.createElement('span');
		caption.className = 'vrt-caption';
		caption.textContent = 'Визуальное тестирование:';
		wrapper.appendChild(caption);
	} else {
		// Блок уже есть (повторный вызов init на той же странице) —
		// второй набор кнопок пользователю не нужен
		return;
	}

	addBtn('Создать проект', addProject);
	addBtn('Создать референс', createReference);

	addBtn('Проверить визуально', startTest, 'green');

	// addBtn('Удалить проект', deleteProject);
}

init();
