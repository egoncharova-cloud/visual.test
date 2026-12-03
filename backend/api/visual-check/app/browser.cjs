const { chromium } = require('playwright');
const journal = require('./journal.cjs');

const transient = error => /Target closed|Session closed|Connection closed|browser has been closed|page has been closed/i.test(String(error?.stack || error));

async function launch(options = {}) {
	let error;
	for (let attempt = 0; attempt < 2; attempt++) {
		let browser;
		const done = journal.start({ phase: 'browser', step: 'browser-start', timing: 'browser', message: 'Запускаем Chromium и проверяем тестовую вкладку' });
		try {
			browser = await chromium.launch({
				headless: options.headless === false ? false : true,
				timeout: 60000,
				args: [...new Set([...(options.args || []), '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage'])]
			});
			const context = await browser.newContext({ viewport: options.viewport || { width: 800, height: 600 }, ignoreHTTPSErrors: true });
			const probe = await context.newPage();
			await probe.close();
			await context.close();
			done();
			return browser;
		} catch (failure) {
			error = failure;
			done({ status: 'error', level: 'error', message: 'Запуск Chromium: ' + failure.message });
			if (browser) await browser.close().catch(() => {});
			if (!transient(failure) || attempt) throw failure;
			journal.record({ phase: 'browser', step: 'retry', status: 'warning', level: 'warning', message: 'Chromium оборвал соединение. Повторяем запуск браузера.' });
			await new Promise(resolve => setTimeout(resolve, 500));
		}
	}
	throw error;
}

module.exports = { launch, transient };
