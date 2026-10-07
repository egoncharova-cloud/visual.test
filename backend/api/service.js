import express from "express";
import backstop from "backstopjs";
import fs from "fs/promises";
import path from "path";

const app = express();

/* Настройки приходят из .env (docker-compose.yml → env_file) */
const PORT = process.env.PORT || 5555;
const STORAGE_DIR = process.env.STORAGE_DIR || "/storage";
const SITES_DIR = path.join(STORAGE_DIR, "sites");
const RESULTS_DIR = path.join(STORAGE_DIR, "results");
const ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || "https://seo3.altera")
	.split(",")
	.map(o => o.trim())
	.filter(Boolean);
const NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;

// CORS
app.use((req, res, next) => {
	res.header("Vary", "Origin");
	if (ALLOWED_ORIGINS.includes("*")) {
		res.header("Access-Control-Allow-Origin", "*");
	} else {
		const origin = req.headers.origin;
		if (origin && ALLOWED_ORIGINS.includes(origin)) {
			res.header("Access-Control-Allow-Origin", origin);
		}
	}
	res.header("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
	res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
	if (req.method === "OPTIONS") {
		return res.sendStatus(204);
	}
	next();
});

app.use(express.json());
app.use("/results", express.static(RESULTS_DIR));

const sitePath = name => path.join(SITES_DIR, name, "backstop.json");

/* Защита от path traversal: имя проекта — только безопасные символы */
const validateName = (req, res, next) => {
	if (!NAME_RE.test(req.params.name || "")) {
		return res.status(400).json({
			status: "error",
			message: `Некорректное имя проекта: ${req.params.name}`
		});
	}
	next();
};

/* Проверка, что конфиг проекта существует.
 * Именно fs.access, а не sitePath(...).then: sitePath возвращает строку,
 * а не Promise — вызов .then на ней даёт "sitePath(...).then is not a function" */
const requireConfig = (req, res, next) => {
	fs.access(sitePath(req.params.name))
		.then(() => next())
		.catch(() => {
			res.status(404).json({
				status: "error",
				message: `Проект ${req.params.name} не найден. Сначала создайте его.`
			});
		});
};

/* Блокировка параллельных запусков backstop по одному проекту */
const inFlight = new Set();

/* Рекурсивное копирование каталога */
const copyDir = async (src, dest) => {
	await fs.mkdir(dest, { recursive: true });
	for (const entry of await fs.readdir(src, { withFileTypes: true })) {
		const srcPath = path.join(src, entry.name);
		const destPath = path.join(dest, entry.name);
		if (entry.isDirectory()) await copyDir(srcPath, destPath);
		else await fs.copyFile(srcPath, destPath);
	}
};

/**
 * Архивирование HTML-отчёта и референсов в reports/<timestamp> с починкой
 * относительных путей в config.js.
 *
 * @param {string} name
 * @param {string} timestamp
 * @returns {Promise<string|null>} reportUrl либо null, если архив не собрался
 */
const archiveReport = async (name, timestamp) => {
	const siteResultsDir = path.join(RESULTS_DIR, name);
	const dstReportDir = path.join(siteResultsDir, "reports", timestamp, "report");
	const dstRefDir = path.join(siteResultsDir, "reports", timestamp, "ref");

	try {
		await copyDir(path.join(siteResultsDir, "report"), dstReportDir);
		await copyDir(path.join(siteResultsDir, "ref"), dstRefDir);
	} catch (e) {
		console.error(`Не удалось архивировать отчёт ${name}:`, e.message);
		return null;
	}

	// В config.js пути к тестовым скриншотам ведут на один уровень выше
	try {
		const dstConfig = path.join(dstReportDir, "config.js");
		const configData = await fs.readFile(dstConfig, "utf-8");
		await fs.writeFile(dstConfig, configData.replace(/"\.\.\/test\//g, '"../../../test/'), "utf-8");
	} catch {
		// Файл может отсутствовать — это не критично
	}

	return `/results/${name}/reports/${timestamp}/report/index.html`;
};

/* Чтение jsonReport.json */
const readJsonReport = async name => {
	try {
		const raw = await fs.readFile(
			path.join(RESULTS_DIR, name, "json_report", "jsonReport.json"),
			"utf-8"
		);
		return JSON.parse(raw);
	} catch {
		return null;
	}
};

/**
 * Подсчёт статистики по json-отчёту backstop
 *
 * @param {object} data
 * @returns {{total:number, passed:number, failed:number, skipped:number, diffs:Array}}
 */
const collectStats = data => {
	const tests = data?.tests || [];
	const diffs = [];
	let passed = 0, failed = 0, skipped = 0;

	for (const t of tests) {
		if (t.status === "pass") passed++;
		else if (t.status === "fail") {
			failed++;
			diffs.push({
				label: t.pair?.label ?? "без названия",
				viewport: t.pair?.viewportLabel ?? "?",
				url: t.pair?.url ?? ""
			});
		} else skipped++;
	}

	return { total: tests.length, passed, failed, skipped, diffs };
};

/**
 * Формирование текстового summary для Telegram/консоли
 *
 * @param {object} stats
 * @param {string|null} reportUrl
 * @param {boolean} withErrors
 * @returns {string}
 */
const buildSummary = (stats, reportUrl, withErrors = false) => {
	const { total, passed, failed, skipped, diffs } = stats;

	let summary = withErrors
		? "🔍 Визуальная проверка завершена с ошибками\n\n"
		: "🔍 Визуальная проверка завершена\n\n";
	summary += failed
		? "⚠️ Обнаружены различия\n\n"
		: "✅ Отличий не обнаружено\n\n";
	summary += "━━━━━━━━━━━━━━━━━━━━━━━━━\n";
	summary += `📊 Статистика:\n   • Всего проверок: ${total}\n   • Пройдено: ✅ ${passed}\n   • Различий: ⚠️ ${failed}\n`;
	if (skipped) {
		summary += `   • Пропущено: ⏭ ${skipped}\n`;
	}

	if (failed) {
		summary += `\n⚠️ Страницы с изменениями:\n`;
		diffs.forEach((d, i) => {
			summary += `   ${i + 1}. ${d.label} - ${d.viewport}\n`;
		});
	}

	summary += `\n📄 Полный отчет: ${reportUrl ?? "не сформирован"}\n`;
	return summary;
};

/* Для проверки работы */
app.get("/", (req, res) => {
	res.json({ status: "im ok" });
});

/* Создание проекта */
app.post("/site/:name", validateName, async (req, res) => {
	const name = req.params.name;
	const dir = path.join(SITES_DIR, name);
	const configFile = path.join(dir, "backstop.json");

	try {
		await fs.mkdir(dir, { recursive: true });

		if (!(await exists(configFile))) {
			await fs.writeFile(configFile, JSON.stringify({
				id: name,
				viewports: [
					{ label: "phone", width: 375, height: 667 },
					{ label: "tablet", width: 768, height: 1024 },
					{ label: "desktop", width: 1920, height: 1080 }
				],
				scenarios: [
					{ label: "main", url: "https://www.site.ru/", delay: 10000, hideSelectors: [] }
				],
				paths: {
					bitmaps_reference: `${RESULTS_DIR}/${name}/ref`,
					bitmaps_test: `${RESULTS_DIR}/${name}/test`,
					html_report: `${RESULTS_DIR}/${name}/report`,
					json_report: `${RESULTS_DIR}/${name}/json_report`
				},
				report: ["browser", "json"],
				engine: "playwright",
				engineOptions: {
					browser: "chromium",
					ignoreHTTPSErrors: true,
					args: [
						"--disable-http2",
						"--disable-quic",
						"--no-sandbox",
						"--disable-dev-shm-usage"
					]
				}
			}, null, 2));

			await fs.chmod(configFile, 0o666); // rw-rw-rw-
		}

		res.json({
			status: true,
			message: `Проект ${name} создан. Заполните конфиг по пути ${dir} и запустите создание референсов.`
		});
	} catch (e) {
		console.error(`Ошибка создания проекта ${name}:`, e.message);
		res.status(500).json({ status: "error", message: `Не удалось создать проект: ${e.message}` });
	}
});

/* Создание первых скринов */
app.post("/site/:name/reference", validateName, requireConfig, async (req, res) => {
	const name = req.params.name;
	const config = sitePath(name);

	if (inFlight.has(name)) {
		return res.status(409).json({ status: "error", message: `Операция для проекта ${name} уже выполняется` });
	}

	inFlight.add(name);
	try {
		await backstop("reference", { config });
		res.json({ status: true, result: "reference_created" });
	} catch (e) {
		console.error(`Ошибка создания референсов ${name}:`, e.message);
		res.status(500).json({ status: "error", result: "error", message: e.message });
	} finally {
		inFlight.delete(name);
	}
});

/* Запуск проверки */
app.post("/site/:name/test", validateName, requireConfig, async (req, res) => {
	const name = req.params.name;
	const config = sitePath(name);
	const timestamp = Date.now().toString();

	if (inFlight.has(name)) {
		return res.status(409).json({ status: "error", message: `Проверка для проекта ${name} уже выполняется` });
	}

	inFlight.add(name);
	let testError = null;

	try {
		await backstop("test", { config });
	} catch (e) {
		testError = e;
		console.error(`Ошибка тестирования ${name}:`, e.message);
	}

	try {
		const reportUrl = await archiveReport(name, timestamp);
		const data = await readJsonReport(name);
		const stats = data ? collectStats(data) : { total: 0, passed: 0, failed: 0, skipped: 0, diffs: [] };
		const summary = buildSummary(stats, reportUrl, Boolean(testError));

		res.json({
			status: testError ? "error" : "done",
			result: !reportUrl || !data
				? "report_unavailable"
				: stats.failed
					? "differences_found"
					: "diff_generated",
			message: testError ? `Backstop завершился с ошибкой: ${testError.message}` : undefined,
			reportUrl,
			summary,
			total: stats.total,
			passed: stats.passed,
			failed: stats.failed,
			skipped: stats.skipped,
			failedTests: stats.diffs
		});
	} finally {
		inFlight.delete(name);
	}
});

/* Подтверждение изменений */
app.post("/site/:name/approve", validateName, requireConfig, async (req, res) => {
	const name = req.params.name;

	if (inFlight.has(name)) {
		return res.status(409).json({ status: "error", message: `Операция для проекта ${name} уже выполняется` });
	}

	inFlight.add(name);
	try {
		await backstop("approve", { config: sitePath(name) });
		res.json({ status: true, approved: true });
	} catch (e) {
		console.error(`Ошибка подтверждения ${name}:`, e.message);
		res.status(500).json({ status: "error", message: e.message });
	} finally {
		inFlight.delete(name);
	}
});

/* Удаление проекта */
app.delete("/site/:name", validateName, async (req, res) => {
	try {
		await fs.rm(path.join(SITES_DIR, req.params.name), { recursive: true, force: true });
		res.json({ status: true, deleted: true });
	} catch (e) {
		console.error(`Ошибка удаления ${req.params.name}:`, e.message);
		res.status(500).json({ status: "error", message: e.message });
	}
});

async function exists(p) {
	try {
		await fs.access(p);
		return true;
	} catch {
		return false;
	}
}

/* Обработчик необработанных ошибок маршрутов */
app.use((err, req, res, next) => {
	console.error(`Необработанная ошибка ${req.method} ${req.originalUrl}:`, err.message);
	if (res.headersSent) return next(err);
	res.status(500).json({ status: "error", message: err.message });
});

app.listen(PORT, () => console.log(`API running on ${PORT}`));
