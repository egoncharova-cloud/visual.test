const VERSION = '0.0.1'
const API_HOST = 'https://mbo.xstnx.ru'
const WRAPPER_ID = 'vistest';

console.log(`\x1b[44m\x1b[37m Визуальное тестирование запущено [ver. ${VERSION}] \x1b[0m`);


const showConsole = (data, title = '') => {
	console.log(`\x1b[41m\x1b[37m (Ответ API) ${title}: \x1b[0m`);
	console.log(data);
}

// Запросы к API

/**
 * Проверка работы API
 *
 * @returns {Promise<void>}
 */
const apiCheckStatus = async () => {
	const res = await fetch(`${API_HOST}/`);
	const data = await res.json();

	showConsole(data);
}

/**
 * Создание конфига
 *
 * @param name
 * @returns {Promise<void>}
 */
const apiCreateProject = async name => {
	const res = await fetch(`${API_HOST}/site/${name}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
	});
	const data = await res.json();

	showConsole(data.message, 'Создание конфига');
}

/**
 * Создание рефернеса (после заполнения конфига)
 *
 * @param name
 * @returns {Promise<void>}
 */
const apiCreateReference = async name => {
	const res = await fetch(`${API_HOST}/site/${name}/reference`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
	});
	const data = await res.json();

	showConsole(data.result === 'reference_created' ? 'Рефернесы отслеживаемых страниц созданы.' : 'Ошибка создания рефернесов', 'Создание рефернеса');
}

/**
 * Запуск проверки
 *
 * @param name
 * @returns {Promise<void>}
 */
const apiRunTest = async name => {
	const res = await fetch(`${API_HOST}/site/${name}/test`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
	});
	const data = await res.json();

	showConsole(data.summary, 'Запуск проверки');

	return data;
}

/**
 * Подтверждение проверки (применяем изменения как рефернесы)
 *
 * @param name
 * @returns {Promise<void>}
 */
const apiApproveChanges = async name => {
	const res = await fetch(`${API_HOST}/site/${name}/approve`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
	});
	const data = await res.json();

	showConsole(data, 'Подтверждение проверки');
}

/**
 * Удаление проекта
 *
 * @param name
 * @returns {Promise<void>}
 */
const apiDeleteProject = async name => {
	const res = await fetch(`${API_HOST}/site/${name}`, {
		method: 'DELETE',
	});
	const data = await res.json();

	showConsole(data, 'Удаление проекта');
}



// Выводим кнопки на старницу
const addBtn = (name, callback) => {
	let mboDiv = document.getElementById(WRAPPER_ID);

	const btn = document.createElement('button');
	btn.textContent = name;
	btn.addEventListener('click', callback);

	mboDiv.appendChild(btn);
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
	const loadingSpan = document.createElement('span');
	loadingSpan.textContent = ' 🔄';
	btn.insertBefore(loadingSpan, btn.firstChild);

	try {
		await apiCreateProject(name);
	} finally {
		btn.removeChild(loadingSpan);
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
	const loadingSpan = document.createElement('span');
	loadingSpan.textContent = ' 🔄';
	btn.insertBefore(loadingSpan, btn.firstChild);

	try {
		await apiCreateReference(name);
	} finally {
		btn.removeChild(loadingSpan);
	}
}

const startTest = async (event) => {
	const name = getProjectName();
	if (!name) {
		return;
	}

	const btn = event.currentTarget;
	const loadingSpan = document.createElement('span');
	loadingSpan.textContent = ' 🔄';
	btn.insertBefore(loadingSpan, btn.firstChild);

	try {
		const res = await apiRunTest(name);

		// Проверяем и удаляем существующую кнопку "Открыть отчет"
		const existingBtn = btn.parentNode.querySelector('button.open-report-btn');
		if (existingBtn) {
			existingBtn.remove();
		}

		const openReportBtn = document.createElement('button');
		openReportBtn.textContent = 'Открыть отчет';
		openReportBtn.classList.add('open-report-btn');

		openReportBtn.addEventListener('click', () => {
			const overlay = document.createElement('div');
			overlay.style.position = 'fixed';
			overlay.style.top = '0';
			overlay.style.left = '0';
			overlay.style.width = '100vw';
			overlay.style.height = '100vh';
			overlay.style.backgroundColor = 'rgba(0,0,0,0.7)';
			overlay.style.display = 'flex';
			overlay.style.justifyContent = 'center';
			overlay.style.alignItems = 'center';
			overlay.style.zIndex = '9999';

			const container = document.createElement('div');
			container.style.position = 'relative';
			container.style.width = '80vw';
			container.style.height = '80vh';
			container.style.backgroundColor = '#fff';
			container.style.borderRadius = '8px';
			container.style.overflow = 'hidden';
			container.style.boxShadow = '0 0 10px rgba(0,0,0,0.5)';

			const closeBtn = document.createElement('button');
			closeBtn.textContent = 'Закрыть';
			closeBtn.style.position = 'absolute';
			closeBtn.style.top = '10px';
			closeBtn.style.right = '10px';
			closeBtn.style.zIndex = '10000';
			closeBtn.style.padding = '5px 10px';
			closeBtn.style.cursor = 'pointer';

			closeBtn.addEventListener('click', () => {
				document.body.removeChild(overlay);
			});

			const contentWrapper = document.createElement('div');
			contentWrapper.style.position = 'relative';
			contentWrapper.style.width = '100%';
			contentWrapper.style.height = '100%';
			contentWrapper.style.display = 'flex';
			contentWrapper.style.flexDirection = 'column';

			const approveBtn = document.createElement('button');
			approveBtn.textContent = 'Принять изменения';
			approveBtn.style.marginRight = '100px';
			approveBtn.style.alignSelf = 'flex-end';
			approveBtn.style.zIndex = '10001';

			approveBtn.addEventListener('click', async () => {
				await setReference(name);
				alert('Изменения приняты');
			});

			const iframe = document.createElement('iframe');
			iframe.src = `${API_HOST}${res.reportUrl}`;
			iframe.style.flexGrow = '1';
			iframe.style.border = 'none';

			contentWrapper.appendChild(approveBtn);
			contentWrapper.appendChild(iframe);

			container.appendChild(closeBtn);
			container.appendChild(contentWrapper);
			overlay.appendChild(container);
			document.body.appendChild(overlay);
		});

		btn.insertAdjacentElement('afterend', openReportBtn);
	} finally {
		btn.removeChild(loadingSpan);
	}
}

const setReference = async (event) => {
	const name = getProjectName();
	if (!name) {
		return;
	}

	await apiApproveChanges(name);
}

const init = () => {
	const actionsElem = document.querySelector('.attributes .actions');

	let mboDiv = document.getElementById(WRAPPER_ID);
	if (!mboDiv) {
		mboDiv = document.createElement('div');
		mboDiv.id = WRAPPER_ID;
		mboDiv.style.paddingTop = '10px';
		mboDiv.style.paddingBottom = '10px';
		mboDiv.style.display = 'flex';
		mboDiv.style.gap = '10px';
		mboDiv.style.marginTop = '10px';
		actionsElem.insertAdjacentElement('afterend', mboDiv);
	}

	addBtn('Создать проект', addProject);
	addBtn('Создать референс', createReference);

	addBtn('🔍 Проверить визуально', startTest);

	// addBtn('Удалить проект');
}

init();
