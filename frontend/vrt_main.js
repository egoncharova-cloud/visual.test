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
		#vistest, .vrt-report, .vrt-form {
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

		/* Сообщение вместо кнопок — для не-админов без конфига или референса */
		#vistest .vrt-message {
			font-size: 12px;
			line-height: 16px;
			color: var(--vrt-text);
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

		/* Окно формы конфига повторяет оформление окна отчёта: тот же фон,
		 * та же шапка и кнопки справа, отличается только тело — с полями
		 * ввода вместо iframe */
		.vrt-form {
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

		.vrt-form__box {
			display: flex;
			flex-direction: column;
			width: 92vw;
			max-width: 960px;
			height: 88vh;
			overflow: hidden;
			background: #fff;
			border: 1px solid var(--vrt-border);
			border-radius: 3px;
			box-shadow: 0 2px 12px rgba(0, 0, 0, 0.4);
			font-family: inherit;
		}

		.vrt-form__head {
			display: flex;
			flex-shrink: 0;
			align-items: center;
			gap: 12px;
			padding: 8px 12px;
			background: var(--vrt-head-bg);
			border-bottom: 1px solid var(--vrt-border);
		}

		.vrt-form__title {
			font-size: 14px;
			font-weight: bold;
			color: var(--vrt-title);
		}

		.vrt-form__subtitle {
			font-size: 12px;
			color: var(--vrt-text);
		}

		.vrt-form__body {
			flex: 1;
			overflow-y: auto;
			padding: 12px;
		}

		.vrt-form__section {
			margin-bottom: 16px;
		    background: #dfe7ef;
		    border: 1px solid var(--vrt-border);
		    border-radius: 2px;
		}

		/* Заголовок сворачиваемой секции: тот же вид, что был у
		 * заголовка, плюс своя стрелка — стандартный маркер браузера
		 * здесь не совпадает с оформлением окна */
		.vrt-form__summary {
			display: flex;
			align-items: center;
			gap: 6px;
			padding: 5px 8px;
			font-size: 12px;
			font-weight: bold;
			color: var(--vrt-title);
			background: var(--vrt-panel-bg);
			border-bottom: 1px solid var(--vrt-border);
			border-radius: 2px;
			list-style: none;
			cursor: pointer;
			user-select: none;
		}

		.vrt-form__summary::-webkit-details-marker {
			display: none;
		}

		.vrt-form__summary::marker {
			content: '';
		}

		.vrt-form__summary::before {
			content: '▸';
			font-size: 11px;
			line-height: 12px;
		}

		.vrt-form__section[open] > .vrt-form__summary::before {
			content: '▾';
		}

		.vrt-form__summary:hover {
			background: #eef3d8;
		}

		/* Подсказка внутри жирного заголовка — обычным начертанием */
		.vrt-form__summary .vrt-form__note {
			font-weight: normal;
		}

		/* Счётчик строк в заголовке: закрытый блок не выглядит пустым */
		.vrt-form__count {
			padding: 0 6px;
			font-size: 11px;
			font-weight: bold;
			color: var(--vrt-title);
			background: #fff;
			border: 1px solid var(--vrt-border);
			border-radius: 8px;
		}

		.vrt-form__inner {
			padding: 6px;
			display: flex;
			flex-direction: column;
			gap: 6px;
		}

		.vrt-form__rows {
		    display: flex;
		    flex-direction: column;
		    gap: 6px;
		}

		/* Информационный блок в начале формы: сколько получится проверок
		 * и что такое сценарий с вьюпортом. Первым он не для красоты —
		 * человек должен видеть цену конфига до того, как начнёт его
		 * наполнять, и сразу замечать, как она меняется */
		.vrt-form__info {
			margin-bottom: 12px;
			padding: 8px 10px;
			background: var(--vrt-head-bg);
			border: 1px solid var(--vrt-border);
			border-radius: 2px;
		}

		.vrt-form__total-title {
			font-size: 13px;
			line-height: 18px;
			color: var(--vrt-title);
		}

		.vrt-form__total-title b {
			font-size: 16px;
		}

		.vrt-form__total-note {
			margin-top: 2px;
			font-size: 11px;
			line-height: 15px;
			color: var(--vrt-text);
		}

		/* Предупреждение о нулевом числе проверок: пустое поле
		 * скрывается правилом :empty ниже */
		.vrt-form__total-warn {
			margin-top: 4px;
			font-size: 11px;
			line-height: 15px;
			color: #c0392b;
		}

		.vrt-form__total-warn:empty {
			display: none;
		}

		/* Словарик: термин и его расшифровка */
		.vrt-form__glossary {
			margin: 8px 0 0;
			padding: 6px 0 0;
			border-top: 1px solid var(--vrt-border);
			font-size: 11px;
			line-height: 15px;
			color: var(--vrt-text);
		}

		.vrt-form__glossary dt {
			float: left;
			clear: left;
			width: 70px;
			font-weight: bold;
			color: var(--vrt-title);
		}

		.vrt-form__glossary dd {
			margin: 0 0 2px 70px;
		}

		.vrt-form__glossary::after {
			content: '';
			display: block;
			clear: both;
		}

		.vrt-form__row {
			display: flex;
			align-items: flex-end;
			gap: 8px;
			padding: 8px;
			background: var(--vrt-panel-bg);
			border: 1px solid var(--vrt-border);
			border-radius: 2px;
		}

		.vrt-form__field {
			display: flex;
			flex: 1;
			flex-direction: column;
			gap: 2px;
			min-width: 0;
		}

		.vrt-form__field--label { flex: 0 0 130px; }
		.vrt-form__field--url { flex: 3 1 280px; }
		.vrt-form__field--delay { flex: 0 0 90px; }

		.vrt-form__field--select { flex: 0 0 170px; }
		.vrt-form__field--width { flex: 0 0 80px; }

		/* Селекторы скрытия занимают всю ширину строки: список длинный,
		 * а ломать его на две колонки незачем */
		.vrt-form__field--full { flex: 1 1 100%; }

		.vrt-form__caption {
			font-size: 11px;
			line-height: 14px;
			color: var(--vrt-text);
		}

		.vrt-form__input {
			width: 100%;
			min-width: 0;
			box-sizing: border-box;
			padding: 3px 6px;
			font-family: inherit;
			font-size: 12px;
			line-height: 18px;
			color: var(--vrt-text);
			background: #fff;
			border: 1px solid var(--vrt-border);
			border-radius: 2px;
		}

		.vrt-form__input:focus {
			outline: none;
			border-color: var(--vrt-blue);
		}

		.vrt-form__textarea {
			resize: vertical;
		}

		/* Кнопки-инструменты строки: перестановка и удаление */
		.vrt-form__tool {
			flex: 0 0 auto;
			width: auto;
			height: auto;
			padding: 0 15px;
			font-size: 12px;
			line-height: 24px;
			color: var(--vrt-text);
			background: #fff;
			border: 1px solid var(--vrt-border);
			border-radius: 2px;
			cursor: pointer;
			align-self: flex-start;
		}

		.vrt-form__tool:hover {
			color: #fff;
			background: var(--vrt-blue);
			border-color: var(--vrt-blue);
		}

		.vrt-form__tool:disabled {
			color: var(--vrt-grey);
			background: #fff;
			border-color: var(--vrt-border);
			cursor: default;
		}

		.vrt-form__footer {
			display: flex;
			flex-shrink: 0;
			align-items: center;
			gap: 8px;
			padding: 8px 12px;
			background: var(--vrt-head-bg);
			border-top: 1px solid var(--vrt-border);
		}

		.vrt-form__note {
			font-size: 11px;
			line-height: 14px;
			color: var(--vrt-text);
		}

		.vrt-form__actions {
			display: flex;
			flex: 0 0 auto;
			gap: 6px;
			margin-left: auto;
		}

		.vrt-form__actions button {
			padding: 4px 12px;
			font-size: 12px;
			line-height: 16px;
			color: #fff;
			border: none;
			border-radius: 2px;
			cursor: pointer;
		}

		.vrt-form__actions .vrt-blue { background: var(--vrt-blue); }
		.vrt-form__actions .vrt-blue:hover { background: var(--vrt-blue-dark); }

		.vrt-form__actions .vrt-grey { background: var(--vrt-grey); }
		.vrt-form__actions .vrt-grey:hover { background: var(--vrt-grey-dark); }

		.vrt-form__actions button:disabled {
			background: var(--vrt-grey);
			cursor: default;
		}

		/* Ошибка сохранения — на месте формы, а не во всплывающем окне:
		 * причина в 400 это конкретное поле, и закрывать форму ради
		 * сообщения незачем */
		.vrt-form__error {
			flex: 1;
			font-size: 12px;
			line-height: 16px;
			color: #c0392b;
		}

		.vrt-form__error:empty {
			display: none;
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
 * Создание проекта с конфигом из формы
 *
 * @param name
 * @param config
 * @returns {Promise<any>}
 */
const apiCreateProject = async (name, config) => {
	const data = await apiRequest(`/site/${name}`, {
		method: 'POST',
		body: JSON.stringify(config),
	});

	showConsole(data.message, 'Создание проекта');

	return data;
}

/**
 * Чтение конфига проекта — форма «Настроить проект» открывается с тем,
 * что уже лежит на диске
 *
 * @param name
 * @returns {Promise<any>}
 */
const apiGetConfig = async name => {
	const data = await apiRequest(`/site/${name}`);

	showConsole(data.status === 'error' ? (data.message || 'Ошибка чтения конфига') : `Конфиг ${name} загружен`, 'Чтение конфига');

	return data;
}

/**
 * Проверка, есть ли конфиг проекта
 *
 * Спрашивается на каждой странице проекта, поэтому ответ кэшируется
 * локально — см. CONFIG_STATUS_TTL
 *
 * @param name
 * @returns {Promise<any>}
 */
const apiGetConfigStatus = async name => {
	const data = await apiRequest(`/site/${name}/status`);

	showConsole(data.status === 'error' ? (data.message || 'Ошибка проверки конфига') : `Конфиг ${name} ${data.exists ? 'есть' : 'не создан'}, референс ${data.referenceExists ? 'есть' : 'не создан'}`, 'Проверка конфига');

	return data;
}

/**
 * Сохранение конфига проекта: перезаписывает существующий, создаёт
 * отсутствующий
 *
 * @param name
 * @param config
 * @returns {Promise<any>}
 */
const apiSaveConfig = async (name, config) => {
	const data = await apiRequest(`/site/${name}`, {
		method: 'PUT',
		body: JSON.stringify(config),
	});

	showConsole(data.status === 'error' ? (data.message || 'Ошибка сохранения конфига') : data.message, 'Сохранение конфига');

	return data;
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

	// Конфига больше нет — кнопка должна вернуться к «Создать проект»,
	// иначе следующий клик упрётся в 404
	if (data && data.status !== 'error') {
		setConfigStatus(name, false, false);
	}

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

/* Статус конфига проекта: кэшируется в localStorage, чтобы не спрашивать
 * сервер на каждой странице проекта.
 *
 * Ключ включает API_HOST: у разработчика и на сервере это разные адреса,
 * и сведения о проекте с разных сервисов смешивать нельзя. */
const CONFIG_CACHE_PREFIX = 'vrt.configStatus.';
const CONFIG_STATUS_TTL = 5 * 60 * 1000;

const configCacheKey = name => `${CONFIG_CACHE_PREFIX}${API_HOST}/${name}`;

/**
 * Чтение кэша статуса конфига и референса.
 *
 * Съедаем все исключения: в приватном режиме и при отключённом хранилище
 * localStorage бросает, а страница с кнопками — нет. Отсутствие кэша
 * просто означает поход на сервер.
 *
 * @param {string} name
 * @returns {{configExists:boolean, referenceExists:boolean, checkedAt:number}|null}
 */
const readConfigStatus = name => {
	try {
		const raw = localStorage.getItem(configCacheKey(name));

		if (!raw) {
			return null;
		}

		const entry = JSON.parse(raw);

		// Запись могла остаться от прошлой версии скрипта или быть
		// испорчена — такой кэш хуже отсутствия кэша
		if (typeof entry?.checkedAt !== 'number') {
			return null;
		}

		return entry;
	} catch {
		return null;
	}
};

/**
 * Запись статуса конфига и референса в кэш.
 *
 * @param {string} name
 * @param {boolean} configExists
 * @param {boolean} referenceExists
 * @returns {void}
 */
const writeConfigStatus = (name, configExists, referenceExists) => {
	try {
		localStorage.setItem(configCacheKey(name), JSON.stringify({
			configExists: Boolean(configExists),
			referenceExists: Boolean(referenceExists),
			checkedAt: Date.now(),
		}));
	} catch {
		// хранилище недоступно — работаем без кэша
	}
};

/**
 * Актуальный статус конфига и референса проекта: из кэша, если он свежий,
 * иначе с сервера. Ответ сервера кэшируется.
 *
 * Кэш намеренно протухает: конфиг могут создать или удалить из другого
 * браузера или через curl, и без срока жизни кнопка показывала бы
 * устаревшее состояние вечно.
 *
 * @param {string} name
 * @returns {Promise<{configExists:boolean, referenceExists:boolean}>}
 */
const resolveConfigStatus = async name => {
	const cached = readConfigStatus(name);

	if (cached && Date.now() - cached.checkedAt < CONFIG_STATUS_TTL) {
		return { configExists: cached.configExists, referenceExists: cached.referenceExists };
	}

	const data = await apiGetConfigStatus(name);

	// Ответ с ошибкой не кэшируем: иначе обрыв связи на пять минут
	// закрепил бы неверное состояние. Показываем «Настроить проект» —
	// эта кнопка безопасна: PUT создаёт проект, если его нет
	if (!data || data.status === 'error') {
		return { configExists: true, referenceExists: true };
	}

	writeConfigStatus(name, data.exists, data.referenceExists);

	return { configExists: Boolean(data.exists), referenceExists: Boolean(data.referenceExists) };
};

/* ID пользователей Redmine, которым доступны все кнопки (создание и
 * настройка проекта, создание референса). Приходят из .env (VRT_ADMIN_IDS,
 * через запятую) и подставляются в скрипт через envsubst — правится на
 * сервере без пересборки.
 *
 * ID пользователя определяется из блока #loggedas на странице Redmine:
 * <a class="user active" href="/users/120">...</a> — число в href и есть ID */
const ADMIN_IDS = '${VRT_ADMIN_IDS}'
	.split(',')
	.map(s => Number(s.trim()))
	.filter(n => Number.isInteger(n) && n > 0);

/* Отладочный переключатель роли: null — обычный режим (по ADMIN_IDS),
 * true/false — принудительно админ/не-админ. Управляется из консоли
 * функцией vrtIAmAdmin (см. ниже) */
let adminOverride = null;

/**
 * ID текущего пользователя Redmine из блока #loggedas.
 *
 * Разметка: <div id="loggedas">...<a class="user active" href="/users/120">...</a></div>
 * ID извлекается из href. Если пользователь не авторизован или блок не
 * найден — null (кнопки не показываем).
 *
 * @returns {number|null}
 */
const getCurrentUserId = () => {
	const link = document.querySelector('#loggedas a.user');
	if (!link) {
		return null;
	}

	const match = link.getAttribute('href')?.match(/^\/users\/(\d+)$/);
	return match ? Number(match[1]) : null;
}

/**
 * Является ли текущий пользователь админом (ID есть в ADMIN_IDS).
 *
 * Учитывает отладочный переключатель adminOverride: если он задан
 * (через vrtIAmAdmin из консоли), именно он определяет роль.
 *
 * @returns {boolean}
 */
const isAdmin = () => {
	if (adminOverride !== null) {
		return adminOverride;
	}
	const id = getCurrentUserId();
	return id !== null && ADMIN_IDS.includes(id);
}

/**
 * Отладочная функция для консоли браузера: включает или выключает режим
 * админа для текущей страницы.
 *
 * vrtIAmAdmin(true)  — показать все кнопки (как админу)
 * vrtIAmAdmin(false) — скрыть админские кнопки (как обычному пользователю)
 *
 * Работает только для админов (ID в ADMIN_IDS): не-админы не могут
 * включить себе админские кнопки — функция просто ничего не делает.
 *
 * @param {boolean} enable
 * @returns {void}
 */
window.vrtIAmAdmin = enable => {
	if (!isAdmin()) {
		console.log('%c[vrt] vrtIAmAdmin: вызывающий не админ — роль не изменена', 'color: #c0392b');
		return;
	}

	adminOverride = Boolean(enable);
	console.log(`%c[vrt] Режим админа: ${adminOverride ? 'включён' : 'выключен'}`, 'color: #4a7fbb');
	renderUI();
}

/* Состояние страницы: наличие конфига и референса, права пользователя.
 * Заполняется при инициализации и обновляется после действий на странице */
let configExists = false;
let referenceExists = false;
let isAdminUser = false;

/* Ссылки на кнопки — нужны для удаления при перерисовке */
const buttons = { project: null, reference: null, test: null, report: null, advanced: null };

/**
 * Удалить все кнопки блока.
 *
 * @returns {void}
 */
const clearButtons = () => {
	Object.values(buttons).forEach(btn => btn?.remove());
	buttons.project = null;
	buttons.reference = null;
	buttons.test = null;
	buttons.report = null;
	buttons.advanced = null;
};

/* Расширенная проверка всего сайта живёт отдельным интерфейсом на том же
 * HTTPS-origin. Она доступна администраторам независимо от наличия старого
 * backstop.json у проекта. */
const openAdvancedCheck = () => {
	window.open(`${API_HOST}/visual/`, '_blank', 'noopener,noreferrer');
};

/**
 * Показать сообщение вместо кнопок (для не-админов без конфига/референса).
 *
 * @param {string} text
 * @returns {void}
 */
const showMessage = text => {
	const el = document.createElement('span');
	el.className = 'vrt-message';
	el.textContent = text;
	wrapper.appendChild(el);
}

/**
 * Перерисовать блок кнопок в зависимости от прав пользователя и наличия
 * конфига/референса.
 *
 * Логика:
 * - Не-админ без конфига: «Визуальное тестирование не доступно, обратитесь
 *   к руководителю для подключения».
 * - Не-админ без референса: «Референсы ещё не созданы. Обратитесь
 *   к руководителю.».
 * - Админ без конфига: «Создать проект».
 * - Админ с конфигом: «Настроить проект», «Создать референс», «Проверить
 *   визуально» (если есть референс).
 * - Не-админ с конфигом и референсом: «Проверить визуально» (+ «Открыть
 *   отчёт» после теста).
 *
 * @returns {void}
 */
const renderUI = () => {
	clearButtons();

	if (!isAdmin() && !configExists) {
		showMessage('Визуальное тестирование не доступно, обратитесь к руководителю для подключения');
		return;
	}
	if (!isAdmin() && !referenceExists) {
		showMessage('Референсы ещё не созданы. Обратитесь к руководителю.');
		return;
	}

	if (!configExists) {
		buttons.project = addBtn('Создать проект', addProject);
		buttons.advanced = addBtn('Проверить весь сайт', openAdvancedCheck, 'green');
		return;
	}

	buttons.project = addBtn('Настроить проект', setupProject);
	if (isAdmin()) {
		buttons.reference = addBtn('Создать референс', createReference);
		buttons.advanced = addBtn('Проверить весь сайт', openAdvancedCheck, 'green');
	}
	if (referenceExists) {
		buttons.test = addBtn('Проверить визуально', startTest, 'green');
	}
};

/**
 * Сообщить, что конфиг и/или референс на сервере есть (или их нет), обновить
 * кэш и перерисовать кнопки.
 *
 * Здесь значения достоверные — их знает локальное действие: конфиг только
 * что создан, сохранён или удалён, референс только что создан.
 *
 * @param {string} name
 * @param {boolean} nextConfigExists
 * @param {boolean} [nextReferenceExists=false]
 * @returns {void}
 */
const setConfigStatus = (name, nextConfigExists, nextReferenceExists = false) => {
	configExists = nextConfigExists;
	referenceExists = nextReferenceExists;
	writeConfigStatus(name, configExists, referenceExists);
	renderUI();
};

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
 * Создание проекта: открывает форму с пустым конфигом
 *
 * @param {Event} event
 * @returns {void}
 */
const addProject = event => {
	const name = getProjectName();
	if (!name) {
		return;
	}

	openConfigForm(name, null);
}

/**
 * Настройка проекта: читает текущий конфиг и открывает форму с ним
 *
 * Конфиг мог исчезнуть после того, как кэш признал его существующим:
 * тогда возвращаем кнопку к «Создать проект» и обновляем кэш.
 *
 * @param {Event} event
 * @returns {Promise<void>}
 */
const setupProject = async event => {
	const name = getProjectName();
	if (!name) {
		return;
	}

	const btn = event.currentTarget;
	setLoading(btn);

	try {
		const data = await apiGetConfig(name);

		// Проекта ещё нет — править нечего, его создаст форма
		if (!data || data.status === 'error') {
			setConfigStatus(name, false, false);
			alert(data?.message || `Конфиг проекта ${name} прочитать не удалось`);
			return;
		}

		openConfigForm(name, data.config);
	} finally {
		clearLoading(btn);
	}
}

/**
 * Создаем референсы.
 *
 * После успешного ответа сервера перерисовываем блок: пока референса не
 * было, кнопки «Проверить визуально» не было (а у не-админов и весь блок
 * был заменён сообщением), и она должна появиться сразу, без
 * перезагрузки страницы.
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
		const data = await apiCreateReference(name);

		if (data && data.status !== 'error') {
			referenceExists = true;
			renderUI();
		}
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

		// Удаляем кнопку от прошлого прогона, если она ещё на странице
		buttons.report?.remove();

		buttons.report = addBtn('Открыть отчёт', () => openReport(name, res, issueId), 'orange', 'open-report-btn');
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

/**
 * Пресеты вьюпортов. Совпадают с набором в шаблоне конфига, поля в строке
 * можно править руками — пресет только подставляет значения.
 */
const VIEWPORT_PRESETS = {
	phone: { width: 375, height: 667 },
	tablet: { width: 768, height: 1024 },
	desktop: { width: 1920, height: 1080 },
	wide: { width: 2560, height: 1440 },
};

/* Подписи сценариев и вьюпортов — обязательные и только латиницей:
 BackstopJS подставляет label в имена файлов скриншотов и в пути отчёта.
 Проверка повторяет серверную — здесь она нужна, чтобы показать причину
 прямо в форме, не дожидаясь ответа API */
const LABEL_RE = /^[A-Za-z0-9_-]{1,64}$/;
const URL_RE = /^https?:\/\/\S+$/i;

/* Границы полей формы — те же, что проверяет сервер */
const MAX_DELAY = 120000;
const MIN_DIMENSION = 100;
const MAX_DIMENSION = 5000;
const MAX_VIEWPORTS = 20;
const MAX_SCENARIOS = 200;

/* Формы слов для счётчиков в информационном блоке: 1 тест, 2 теста, 5 тестов */
const TESTS_FORMS = ['тест', 'теста', 'тестов'];
const SCENARIOS_FORMS = ['сценарий', 'сценария', 'сценариев'];
const VIEWPORTS_FORMS = ['вьюпорт', 'вьюпорта', 'вьюпортов'];

/**
 * Русское склонение по числу: 1 сценарий, 2 сценария, 5 сценариев.
 *
 * Особые случаи — числа, оканчивающиеся на 11..14 (12 тестов, а не
 * 12 теста), и числа с нулём на конце.
 *
 * @param {number} count
 * @param {string[]} forms - формы для 1, 2-4 и 5-0
 * @returns {string}
 */
const plural = (count, [one, few, many]) => {
	const tail = Math.abs(count) % 100;
	const last = tail % 10;

	if (tail > 10 && tail < 20) {
		return many;
	}
	if (last > 1 && last < 5) {
		return few;
	}
	if (last === 1) {
		return one;
	}
	return many;
};

/**
 * Пресет, совпадающий с размерами вьюпорта, — чтобы строка открылась
 * с выбранным в списке значением, а не с «Свой…».
 *
 * @param {string} label
 * @param {number|string} width
 * @param {number|string} height
 * @returns {string|undefined}
 */
const matchViewportPreset = (label, width, height) => Object.keys(VIEWPORT_PRESETS).find(key => {
	const preset = VIEWPORT_PRESETS[key];
	return preset.width === Number(width) && preset.height === Number(height) && key === label;
});

/**
 * Список CSS-селекторов из многострочного поля: по строке на селектор,
 * пустые строки выбрасываются.
 *
 * @param {string} text
 * @returns {string[]}
 */
const parseSelectors = text => String(text || '')
	.split('\n')
	.map(line => line.trim())
	.filter(Boolean);

/**
 * Подпись, которая уже встречалась в группе.
 *
 * Уникальность нужна не для красоты: BackstopJS называет снимки парой
 * «подпись сценария + подпись вьюпорта», и две одинаковые подписи внутри
 * группы дают два неразличимых сценария в отчёте. Между группами
 * совпадение допустимо. Регистр не различаем — иначе «Main» и «main»
 * выглядели бы по-разному, а в файлах попали бы в один регистр на
 * некоторых системах.
 *
 * @param {Array<{label:string}>} items
 * @returns {string|null} повторяющаяся подпись или null
 */
const findDuplicateLabel = items => {
	const seen = new Set();

	for (const item of items) {
		const label = String(item.label || '').trim().toLowerCase();
		if (!label) {
			continue;
		}
		if (seen.has(label)) {
			return item.label;
		}
		seen.add(label);
	}

	return null;
};

/**
 * Проверка конфига перед отправкой.
 *
 * Возвращает первую найденную проблему вместе с разделом, где она
 * лежит: вьюпорты по умолчанию свёрнуты, и без раздела ошибку из
 * свёрнутого блока не найти.
 *
 * @param {object} config
 * @returns {{message:string, section:'scenarios'|'viewports'}|null}
 */
const findConfigProblem = config => {
	if (!config.scenarios?.length) {
		return { message: 'Нужен хотя бы один сценарий', section: 'scenarios' };
	}

	if (!config.viewports?.length) {
		return { message: 'Нужен хотя бы один вьюпорт', section: 'viewports' };
	}

	for (const [i, scenario] of config.scenarios.entries()) {
		if (!LABEL_RE.test(scenario.label)) {
			return { message: `Сценарий ${i + 1}: подпись обязательна, только латиница, цифры, дефис и подчёркивание`, section: 'scenarios' };
		}
		if (!URL_RE.test(scenario.url)) {
			return { message: `Сценарий «${scenario.label}»: укажите адрес страницы с http:// или https://`, section: 'scenarios' };
		}
		const delay = Number(scenario.delay);
		if (!Number.isFinite(delay) || delay < 0 || delay > MAX_DELAY) {
			return { message: `Сценарий «${scenario.label}»: задержка — число от 0 до ${MAX_DELAY} мс`, section: 'scenarios' };
		}
	}

	const repeatedScenario = findDuplicateLabel(config.scenarios);
	if (repeatedScenario) {
		return { message: `Подпись «${repeatedScenario}» уже есть среди сценариев — все подписи должны быть разными`, section: 'scenarios' };
	}

	for (const [i, viewport] of config.viewports.entries()) {
		if (!LABEL_RE.test(viewport.label)) {
			return { message: `Вьюпорт ${i + 1}: подпись обязательна, только латиница, цифры, дефис и подчёркивание`, section: 'viewports' };
		}
		for (const size of ['width', 'height']) {
			const value = Number(viewport[size]);
			if (!Number.isFinite(value) || value < MIN_DIMENSION || value > MAX_DIMENSION) {
				return { message: `Вьюпорт «${viewport.label}»: ширина и высота — числа от ${MIN_DIMENSION} до ${MAX_DIMENSION}`, section: 'viewports' };
			}
		}
	}

	const repeatedViewport = findDuplicateLabel(config.viewports);
	if (repeatedViewport) {
		return { message: `Подпись «${repeatedViewport}» уже есть среди вьюпортов — все подписи должны быть разными`, section: 'viewports' };
	}

	return null;
}

/**
 * Форма конфига проекта: сценарии и вьюпорты, всё остальное собирает
 * сервер.
 *
 * Оформление повторяет окно отчёта — тот же оверлей, та же шапка с
 * кнопками справа, отличается тело. Ошибка сохранения показывается
 * строкой в подвале: закрывать форму ради сообщения незачем, а ответ
 * 400 всегда указывает на конкретное поле.
 *
 * Порядок объявлений внутри функции важен: сначала собирается DOM и
 * складывается в form, потом пишутся обработчики. Читать они могут
 * только готовые элементы.
 *
 * @param {string} name - код проекта в Redmine
 * @param {object|null} config - текущий конфиг, null при создании
 * @returns {void}
 */
const openConfigForm = (name, config) => {
	/* Состояние формы — тот же объект, который уедет в API */
	const state = config ? structuredClone(config) : {
		viewports: Object.keys(VIEWPORT_PRESETS)
			.slice(0, 3)
			.map(label => ({ label, ...VIEWPORT_PRESETS[label] })),
		scenarios: [{ label: '', url: '', delay: 10000, hideSelectors: [] }],
	};

	/* --- Сборка окна --- */

	const overlay = document.createElement('div');
	overlay.className = 'vrt-form';

	const box = document.createElement('div');
	box.className = 'vrt-form__box';

	const head = document.createElement('div');
	head.className = 'vrt-form__head';

	const title = document.createElement('span');
	title.className = 'vrt-form__title';
	title.textContent = config ? `Конфиг проекта ${name}` : `Новый проект ${name}`;

	const subtitle = document.createElement('span');
	subtitle.className = 'vrt-form__subtitle';
	subtitle.textContent = config
		? 'сценарии и вьюпорты загружены с сервера'
		: 'подписи латиницей, без пробелов';

	head.appendChild(title);
	head.appendChild(subtitle);

	const body = document.createElement('div');
	body.className = 'vrt-form__body';

	/* Кнопка-инструмент строки: перестановка и удаление */
	const toolBtn = (text, title, disabled, onClick) => {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'vrt-form__tool';
		btn.textContent = text;
		btn.title = title;
		btn.disabled = disabled;
		btn.addEventListener('click', onClick);
		return btn;
	}

	/* Поле с подписью: подпись, элемент управления и модификатор класса */
	const field = (caption, control, modifier) => {
		const wrap = document.createElement('label');
		wrap.className = `vrt-form__field${modifier ? ' ' + modifier : ''}`;

		const label = document.createElement('span');
		label.className = 'vrt-form__caption';
		label.textContent = caption;

		wrap.appendChild(label);
		wrap.appendChild(control);

		return wrap;
	}

	const input = (value, attrs = {}) => {
		const el = document.createElement('input');
		el.type = attrs.type || 'text';
		el.value = value ?? '';

		Object.entries(attrs)
			.filter(([key]) => key !== 'type')
			.forEach(([key, val]) => el.setAttribute(key, val));

		return el;
	}

	/* Секция со сворачиваемым заголовком, счётчиком строк и кнопкой
	 * добавления.
	 *
	 * Обе секции сделаны на <details>: у вьюпортов он закрыт по
	 * умолчанию — их почти никогда не трогают, а места на форме они
	 * занимают больше всего. В заголовке видно, сколько строк внутри,
	 * поэтому закрытый блок не выглядит пустым. Кнопка «+» лежит в теле,
	 * а не в summary: клик по вложенной кнопке иначе сворачивал бы
	 * секцию вместо добавления строки */
	const makeSection = ({ legend, hint, addTitle, onAdd, open = true }) => {
		const section = document.createElement('details');
		section.className = 'vrt-form__section';
		section.open = open;

		const summary = document.createElement('summary');
		summary.className = 'vrt-form__summary';

		const legendText = document.createElement('span');
		legendText.textContent = legend;
		summary.appendChild(legendText);

		const counter = document.createElement('span');
		counter.className = 'vrt-form__count';
		summary.appendChild(counter);

		if (hint) {
			const hintText = document.createElement('span');
			hintText.className = 'vrt-form__note';
			hintText.textContent = hint;
			summary.appendChild(document.createTextNode(' — '));
			summary.appendChild(hintText);
		}

		const add = document.createElement('button');
		add.type = 'button';
		add.className = 'vrt-form__tool';
		add.textContent = '+ Добавить';
		add.title = addTitle;
		add.addEventListener('click', onAdd);

		const rows = document.createElement('div');
		rows.className = 'vrt-form__rows';

		const inner = document.createElement('div');
		inner.className = 'vrt-form__inner';
		inner.appendChild(add);
		inner.appendChild(rows);

		section.appendChild(summary);
		section.appendChild(inner);

		return { section, rows, add, counter };
	}

	/* Информационный блок: сколько получится проверок и что такое
	 * сценарий с вьюпортом. Пересчитывается renderTotal при каждом
	 * структурном изменении секций */
	const info = document.createElement('div');
	info.className = 'vrt-form__info';

	const totalTitle = document.createElement('div');
	totalTitle.className = 'vrt-form__total-title';

	const totalNote = document.createElement('div');
	totalNote.className = 'vrt-form__total-note';

	const totalWarn = document.createElement('div');
	totalWarn.className = 'vrt-form__total-warn';

	const glossary = document.createElement('dl');
	glossary.className = 'vrt-form__glossary';

	[
		['Сценарий', 'одна проверяемая страница сайта: адрес, подпись в отчёте, пауза перед снимком и элементы, которые нужно скрыть'],
		['Вьюпорт', 'размер окна, в котором снимается страница — в каждом вьюпорте делается свой снимок'],
	].forEach(([term, text]) => {
		const dt = document.createElement('dt');
		dt.textContent = term;

		const dd = document.createElement('dd');
		dd.textContent = text;

		glossary.appendChild(dt);
		glossary.appendChild(dd);
	});

	info.appendChild(totalTitle);
	info.appendChild(totalNote);
	info.appendChild(totalWarn);
	info.appendChild(glossary);

	const error = document.createElement('span');
	error.className = 'vrt-form__error';

	const form = {
		body,
		error,
		sections: {},
		scenarios: null,
		viewports: null,
		addScenario: null,
		addViewport: null,
		totalTitle,
		totalNote,
		totalWarn,
	};

	const scenarios = makeSection({
		legend: 'Сценарии',
		hint: 'проверяемые страницы сайта',
		addTitle: 'Добавить сценарий',
		onAdd: () => {
			readState();
			state.scenarios.push({ label: '', url: '', delay: 10000, hideSelectors: [] });
			renderScenarios();
		},
	});

	const viewports = makeSection({
		legend: 'Вьюпорты',
		hint: 'размеры окна для снимка',
		addTitle: 'Добавить вьюпорт',
		onAdd: () => {
			readState();
			state.viewports.push(nextViewport());
			renderViewports();
		},
		open: false,
	});

	form.sections = { scenarios: scenarios.section, viewports: viewports.section };
	form.scenarios = scenarios.rows;
	form.viewports = viewports.rows;
	form.addScenario = scenarios.add;
	form.addViewport = viewports.add;

	body.appendChild(info);
	body.appendChild(scenarios.section);
	body.appendChild(viewports.section);

	/* --- Поведение --- */

	/**
	 * Чтение полей формы обратно в состояние.
	 *
	 * Поля — единственный источник правды: обработчики перестановки и
	 * удаления строк сперва читают их, иначе несохранённый ввод
	 * потерялся бы при перерисовке.
	 *
	 * @returns {object} state
	 */
	const readState = () => {
		const readRow = (row, selector) => row.querySelector(selector)?.value ?? '';
		// Тримим тут же, как сервер: иначе подпись с пробелом на конце
		// прошла бы мимо проверки формы и вернула 400 с другим текстом
		const trim = text => String(text).trim();

		state.scenarios = [...form.body.querySelectorAll('.vrt-form__row--scenario')].map(row => ({
			label: trim(readRow(row, '.vrt-form__field--label input')),
			url: trim(readRow(row, '.vrt-form__field--url input')),
			delay: readRow(row, '.vrt-form__field--delay input'),
			hideSelectors: parseSelectors(readRow(row, '.vrt-form__field--full textarea')),
		}));

		state.viewports = [...form.body.querySelectorAll('.vrt-form__row--viewport')].map(row => ({
			label: trim(readRow(row, '.vrt-form__field--label input')),
			width: readRow(row, '.vrt-form__field--width input'),
			height: readRow(row, '.vrt-form__field--height input'),
		}));

		return state;
	}

	/** Ошибка показывается строкой в подвале, а не во всплывающем окне */
	const showError = text => {
		form.error.textContent = text || '';
	}

	const close = () => {
		overlay.remove();
		document.removeEventListener('keydown', onKeyDown);
	}

	/** Следующий вьюпорт для кнопки «+» — первый свободный пресет */
	const nextViewport = () => {
		const taken = state.viewports.find(v => v.label === 'wide')
			? Object.keys(VIEWPORT_PRESETS)
			: Object.keys(VIEWPORT_PRESETS).filter(key => !state.viewports.some(v => v.label === key));

		const label = taken[0];

		// Все пресеты заняты — добавляем пустую строку под свой размер
		return label ? { label, ...VIEWPORT_PRESETS[label] } : { label: '', width: 1280, height: 800 };
	}

	/**
	 * Пересчёт количества проверок.
	 *
	 * BackstopJS снимает каждый сценарий в каждом вьюпорте, поэтому
	 * число проверок — это произведение. Показывается первым блоком и
	 * меняется сразу: человек должен видеть, во сколько раз вырастет
	 * прогон, прежде чем добавит строку.
	 *
	 * @returns {void}
	 */
	const renderTotal = () => {
		const scenarios = state.scenarios.length;
		const viewports = state.viewports.length;
		const tests = scenarios * viewports;

		// Число отдельным узлом: textContent съел бы форматирование
		form.totalTitle.textContent = 'Количество тестов: ';
		form.totalTitle.appendChild(Object.assign(document.createElement('b'), {
			textContent: String(tests),
		}));

		form.totalNote.textContent =
			`${tests} ${plural(tests, TESTS_FORMS)} — это ${scenarios} ${plural(scenarios, SCENARIOS_FORMS)} × ${viewports} ${plural(viewports, VIEWPORTS_FORMS)}`;

		form.totalWarn.textContent = tests === 0
			? 'Без сценариев или вьюпортов проверка ничего не снимет'
			: '';
	}

	const renderScenarios = () => {
		const rows = form.scenarios;
		rows.textContent = '';

		state.scenarios.forEach((scenario, index) => {
			const row = document.createElement('div');
			row.className = 'vrt-form__row vrt-form__row--scenario';

			row.appendChild(field('Подпись (латиница)', input(scenario.label, { maxlength: 64, placeholder: 'main' }), 'vrt-form__field--label'));
			row.appendChild(field('Адрес страницы', input(scenario.url, { placeholder: 'https://site.ru/' }), 'vrt-form__field--url'));
			row.appendChild(field('Задержка, мс', input(scenario.delay, { type: 'number', min: 0, max: MAX_DELAY, step: 500 }), 'vrt-form__field--delay'));

			const hide = document.createElement('textarea');
			hide.className = 'vrt-form__input vrt-form__textarea';
			hide.rows = 2;
			hide.placeholder = '#cookie-banner';
			hide.value = (scenario.hideSelectors || []).join('\n');
			row.appendChild(field('Скрывать перед снимком — по строке на селектор', hide, 'vrt-form__field--full'));

			// Порядок сценариев попадает в отчёт, поэтому перестановка
			// нужна чаще, чем кажется
			const move = shift => {
				readState();

				const target = index + shift;
				if (target < 0 || target >= state.scenarios.length) {
					return;
				}

				const [moved] = state.scenarios.splice(index, 1);
				state.scenarios.splice(target, 0, moved);
				renderScenarios();
			}

			row.appendChild(toolBtn('↑', 'Поднять выше', index === 0, () => move(-1)));
			row.appendChild(toolBtn('↓', 'Опустить ниже', index === state.scenarios.length - 1, () => move(1)));
			row.appendChild(toolBtn('✕', 'Удалить сценарий', state.scenarios.length === 1, () => {
				readState();
				state.scenarios.splice(index, 1);
				renderScenarios();
			}));

			rows.appendChild(row);
		});

		form.addScenario.disabled = state.scenarios.length >= MAX_SCENARIOS;
		scenarios.counter.textContent = `${state.scenarios.length}`;
		renderTotal();
	}

	const renderViewports = () => {
		const rows = form.viewports;
		rows.textContent = '';

		state.viewports.forEach((viewport, index) => {
			const row = document.createElement('div');
			row.className = 'vrt-form__row vrt-form__row--viewport';

			const select = document.createElement('select');
			select.className = 'vrt-form__input';

			Object.entries(VIEWPORT_PRESETS).forEach(([label, size]) => {
				const option = document.createElement('option');
				option.value = label;
				option.textContent = `${label} — ${size.width}×${size.height}`;
				select.appendChild(option);
			});

			const custom = document.createElement('option');
			custom.value = '';
			custom.textContent = 'Свой…';
			select.appendChild(custom);

			select.value = matchViewportPreset(viewport.label, viewport.width, viewport.height) || '';

			// Пресет только подставляет значения: подпись и размеры
			// остаются редактируемыми, свой вьюпорт задаётся руками
			select.addEventListener('change', () => {
				const preset = VIEWPORT_PRESETS[select.value];
				if (!preset) {
					return;
				}
				row.querySelector('.vrt-form__field--label input').value = select.value;
				row.querySelector('.vrt-form__field--width input').value = preset.width;
				row.querySelector('.vrt-form__field--height input').value = preset.height;
			});

			row.appendChild(field('Пресет', select, 'vrt-form__field--select'));
			row.appendChild(field('Подпись', input(viewport.label, { maxlength: 64 }), 'vrt-form__field--label'));
			row.appendChild(field('Ширина', input(viewport.width, { type: 'number', min: MIN_DIMENSION, max: MAX_DIMENSION }), 'vrt-form__field--width'));
			row.appendChild(field('Высота', input(viewport.height, { type: 'number', min: MIN_DIMENSION, max: MAX_DIMENSION }), 'vrt-form__field--height'));

			row.appendChild(toolBtn('✕', 'Удалить вьюпорт', state.viewports.length === 1, () => {
				readState();
				state.viewports.splice(index, 1);
				renderViewports();
			}));

			rows.appendChild(row);
		});

		form.addViewport.disabled = state.viewports.length >= MAX_VIEWPORTS;
		viewports.counter.textContent = `${state.viewports.length}`;
		renderTotal();
	}

	/* --- Подвал и сохранение --- */

	const footer = document.createElement('div');
	footer.className = 'vrt-form__footer';

	const note = document.createElement('span');
	note.className = 'vrt-form__note';
	note.textContent = 'пути, движок и отчёт сервер подставит сам';

	const actions = document.createElement('div');
	actions.className = 'vrt-form__actions';

	const saveBtn = document.createElement('button');
	saveBtn.type = 'button';
	saveBtn.className = 'vrt-blue';
	saveBtn.textContent = config ? 'Сохранить' : 'Создать проект';

	const cancelBtn = document.createElement('button');
	cancelBtn.type = 'button';
	cancelBtn.className = 'vrt-grey';
	cancelBtn.textContent = 'Отмена';
	cancelBtn.addEventListener('click', close);

	const onKeyDown = e => {
		if (e.key === 'Escape') {
			close();
		}
	};
	document.addEventListener('keydown', onKeyDown);

	saveBtn.addEventListener('click', async () => {
		const current = readState();
		const problem = findConfigProblem(current);

		if (problem) {
			showError(problem.message);

			// Ошибка из свёрнутого блока иначе осталась бы невидимой —
			// вьюпорты закрыты по умолчанию
			const section = form.sections[problem.section];
			if (section) {
				section.open = true;
			}

			return;
		}

		showError('');
		setLoading(saveBtn);

		const res = config ? await apiSaveConfig(name, current) : await apiCreateProject(name, current);

		clearLoading(saveBtn);

		// Ошибка остаётся в форме: 400 всегда указывает на конкретное
		// поле, и закрывать окно ради сообщения незачем
		if (res && res.status === 'error') {
			showError(res.message || 'Не удалось сохранить конфиг');
			return;
		}

		// Конфиг теперь есть на сервере — кнопка переключается сама,
		// кэш обновляется, чтобы не ходить за тем же ответом
		setConfigStatus(name, true);

		close();
	});

	actions.appendChild(saveBtn);
	actions.appendChild(cancelBtn);

	footer.appendChild(error);
	footer.appendChild(note);
	footer.appendChild(actions);

	box.appendChild(head);
	box.appendChild(body);
	box.appendChild(footer);
	overlay.appendChild(box);

	// Клик по затемнению (но не по самому окну) закрывает — как в отчёте
	overlay.addEventListener('click', e => {
		if (e.target === overlay) {
			close();
		}
	});

	document.body.appendChild(overlay);

	renderScenarios();
	renderViewports();
}

const init = async () => {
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
		// второй набор кнопок пользоватему не нужен
		return;
	}

	isAdminUser = isAdmin();

	const name = getProjectName();

	// Страница без проекта: админу доступно создание, остальным нечего
	// показывать — проекта нет, значит и настраивать нечего
	if (!name) {
		if (isAdminUser) {
			buttons.project = addBtn('Создать проект', addProject);
		}
		return;
	}

	const status = await resolveConfigStatus(name);
	configExists = status.configExists;
	referenceExists = status.referenceExists;

	renderUI();
}

init();
