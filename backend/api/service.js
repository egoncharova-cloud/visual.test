import express from "express";
import backstop from "backstopjs";
import fs from "fs/promises";
import https from "https";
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
const ISSUE_ID_RE = /^\d{1,10}$/;

/* Redmine для комментариев в задачах. URL по умолчанию — тот же домен, что и
 * в CORS_ORIGIN; задаётся отдельно, чтобы можно было публиковать комментарии
 * в другую инсталляцию Redmine */
const REDMINE_URL = (process.env.REDMINE_URL || "https://seo3.altera").replace(/\/+$/, "");
const REDMINE_TOKEN = process.env.SEO3_TOKEN || "";

/* Из контейнера api имя Redmine может не резолвиться — доступ к Redmine идёт
 * только по внутреннему маршруту. Тогда соединение идёт напрямую на IP из
 * REDMINE_IP, а имя остаётся только в SNI и заголовке Host: без них сервер
 * не узнает, к какому сайту обращение, и отдаст чужой сертификат, который
 * не пройдёт проверку. При пустом REDMINE_IP подключение идёт по имени из
 * REDMINE_URL, как обычно */
const REDMINE_TARGET = new URL(REDMINE_URL);
const REDMINE_IP = process.env.REDMINE_IP || "";
const REDMINE_TIMEOUT = 15000;

/* Отключение проверки сертификата Redmine. Нужно, когда перед Redmine стоит
 * прокси с самоподписанным сертификатом: иначе соединение падает с
 * "self-signed certificate". ВНИМАНИЕ: вместе с проверкой отключается и
 * защита от подмены сервера, а в том же запросе уходит ключ API Redmine —
 * перехват соединения даст доступ к комментариям во всех задачах. Поэтому
 * флаг выключен по умолчанию и включается только осознанно и только в
 * доверенной сети; в лог при старте пишется предупреждение. */
const REDMINE_TLS_INSECURE = /^(1|true|yes)$/i.test(process.env.REDMINE_TLS_INSECURE || "");

/* Публичный адрес сервиса для ссылок в комментариях. Отчёт наружу отдаётся по
 * относительному пути (его же возвращает /test), а в задаче нужна ссылка,
 * по которой можно перейти, поэтому собираем абсолютный адрес из DOMAIN —
 * ровно так же, как это делает VRT_API_HOST во фронтенде */
const PUBLIC_URL = (process.env.DOMAIN ? `https://${process.env.DOMAIN}` : "").replace(/\/+$/, "");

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

/* Очистка знаков разметки textile/markdown и эмодзи для значений, которые
 * попадают в комментарий из backstop.json. Сам текст комментария размечен
 * textile осознанно, а вот label и viewport приходят из конфига проекта, где
 * `*`, `_`, `+` или `~` в названии сценария стали бы форматированием */
const MARKUP_RE = /[*_`@"<>|~=+^(){}\[\]\\]/g;
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu;

/**
 * Очистка произвольного значения для комментария в Redmine: без разметки,
 * без эмодзи, в одну строку.
 *
 * @param {*} value
 * @returns {string}
 */
const plainText = value =>
	String(value ?? "")
		.replace(EMOJI_RE, "")
		.replace(MARKUP_RE, "")
		.replace(/\s+/g, " ")
		.trim();

/**
 * Текст комментария в задачу по результатам проверки.
 *
 * Отдельная функция, а не buildSummary: в консоль уходит версия с эмодзи,
 * в задачу — текст разметкой textile, которую Redmine отрендерит (жирное,
 * подчёркивание, нумерованный список, линия). Эмодзи в комментарий не идут.
 * Значения из конфига проекта прогоняются через plainText, чтобы знаки
 * разметки из label и viewport не стали форматированием.
 *
 * @param {object} stats
 * @param {string|null} reportUrl - относительный путь к архиву отчёта
 * @param {boolean} withErrors - backstop завершился с ошибкой
 * @returns {string}
 */
const buildComment = (stats, reportUrl, withErrors = false) => {
	const { total, passed, failed, skipped, diffs } = stats;

	let text = withErrors
		? "h1. Визуальная проверка завершилась с ошибками."
		: "h1. Визуальная проверка завершена.";
	text += failed
		? "\n\n+Обнаружены различия.+"
		: "\n\n+Отличий не обнаружено.+";
	text += `\n\n---`;
	text += `\n\n*Всего проверок*: ${total}.\n*Пройдено*: ${passed}.\n*Различий*: ${failed}.`;
	if (skipped) {
		text += `\n\n*Пропущено*: ${skipped}.`;
	}

	// Заголовок списка — по фактическим расхождениям, а не по счётчику failed:
	// иначе при неполном json-отчёте остаётся пустой раздел
	if (diffs.length) {
		text += "\n\nh2. Страницы с различиями:\n";
		diffs.forEach(d => {
			// Маркер `#` — нумерованный список textile. Собственный маркер
			// списка полезнее цифр: нумерацию рисует Redmine
			text += `\n# ${plainText(d.label)} (${plainText(d.viewport)})`;
		});
	}

	// Ссылка на отчёт — только абсолютная: относительный путь из ответа API в
	// задаче не откроется. Без DOMAIN в .env ссылку не даём вовсе
	if (reportUrl && PUBLIC_URL) {
		text += `\n\n---`;
		text += `\n\nПолный отчёт: ${PUBLIC_URL}${reportUrl}`;
	}

	return text;
};

/** Текст комментария после принятия изменений */
const buildApproveComment = () =>
	"Изменения приняты, референсы обновлены.";

/**
 * Отправка комментария в задачу Redmine (PUT /issues/:id.json с notes).
 *
 * Авторизация — заголовком X-Redmine-API-Key, ключ лежит только в .env на
 * сервере и во фронтенд не попадает.
 *
 * Именно node:https, а не fetch: адрес соединения (REDMINE_IP) и имя сайта
 * (Host и SNI) тут независимы. У fetch заголовок Host запрещён спецификацией
 * и молча выбрасывается, а задать SNI нельзя вовсе — при подключении по IP
 * сервер отдал бы сертификат не на тот домен.
 *
 * Ошибки не бросаются наружу: упавший Redmine не должен ломать /test и
 * /approve, результат возвращается объектом.
 *
 * @param {string} issueId
 * @param {string} notes
 * @returns {Promise<{ok:boolean, error?:string}>}
 */
const postRedmineNote = async (issueId, notes) => {
	if (!REDMINE_TOKEN) {
		return { ok: false, error: "не задан SEO3_TOKEN" };
	}

	const payload = JSON.stringify({ issue: { notes } });
	// Префикс пути из REDMINE_URL — на случай Redmine не в корне
	const prefix = REDMINE_TARGET.pathname === "/" ? "" : REDMINE_TARGET.pathname;

	return new Promise(resolve => {
		const req = https.request(
			{
				host: REDMINE_IP || REDMINE_TARGET.hostname,
				port: Number(REDMINE_TARGET.port) || 443,
				path: `${prefix}/issues/${issueId}.json`,
				method: "PUT",
				// Имя для SNI: без него сертификат проверяется на IP
				// и валидный сертификат домена отклоняется
				servername: REDMINE_TARGET.hostname,
				// По флагу REDMINE_TLS_INSECURE; SNI при этом остаётся —
				// сервер продолжает отдавать сертификат своего домена
				rejectUnauthorized: !REDMINE_TLS_INSECURE,
				headers: {
					Host: REDMINE_TARGET.host,
					"Content-Type": "application/json",
					"Content-Length": Buffer.byteLength(payload),
					"X-Redmine-API-Key": REDMINE_TOKEN
				}
			},
			res => {
				let body = "";
				res.setEncoding("utf-8");
				res.on("data", chunk => {
					body += chunk;
				});
				res.on("end", () =>
					resolve(
						res.statusCode >= 200 && res.statusCode < 300
							? { ok: true }
							: {
									ok: false,
									error: `Redmine ответил ${res.statusCode}: ${body.slice(0, 300)}`
								}
					)
				);
			}
		);

		// Таймаут рвёт соединение, обработчик ниже превращает это в понятную ошибку
		req.setTimeout(REDMINE_TIMEOUT, () =>
			req.destroy(new Error(`превышено время ожидания ${REDMINE_TIMEOUT / 1000} с`))
		);
		req.on("error", e => {
			// Ошибка про сертификат почти всегда лечится одним флагом — подсказываем
			// его прямо в тексте, иначе придётся лезть в документацию
			const hint = /certificate/i.test(e.message) && !REDMINE_TLS_INSECURE
				? " (если перед Redmine прокси с самоподписанным сертификатом — помогает REDMINE_TLS_INSECURE=true в .env)"
				: "";

			resolve({ ok: false, error: `не удалось связаться с Redmine: ${e.message}${hint}` });
		});
		req.end(payload);
	});
};

/**
 * Публикация комментария в задачу: ID приходит из тела запроса — фронтенд
 * берёт его из адреса страницы. Без ID комментарий некуда слать, но и
 * ошибкой это не считается: сама проверка от него не зависит.
 *
 * @param {*} issueId - как пришло из запроса
 * @param {string} notes
 * @returns {Promise<{posted:boolean, issueId?:number, error?:string}>}
 */
const publishComment = async (issueId, notes) => {
	const id = String(issueId ?? "").trim();

	if (!ISSUE_ID_RE.test(id)) {
		return { posted: false, error: "ID задачи не передан — комментарий не отправлен" };
	}

	const result = await postRedmineNote(id, notes);

	if (!result.ok) {
		console.error(`Комментарий в задачу ${id} не отправлен: ${result.error}`);
	}

	return result.ok
		? { posted: true, issueId: Number(id) }
		: { posted: false, issueId: Number(id), error: result.error };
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
		const comment = await publishComment(
			req.body?.issueId,
			buildComment(stats, reportUrl, Boolean(testError))
		);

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
			comment,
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
		const comment = await publishComment(req.body?.issueId, buildApproveComment());

		res.json({ status: true, approved: true, comment });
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

if (REDMINE_TLS_INSECURE) {
	// Предупреждение при каждом старте: без него режим легко забыть и оставить
	// включённым после того, как счётчик Redmine сменили на настоящий сертификат
	console.warn(
		"ВНИМАНИЕ: REDMINE_TLS_INSECURE=true — сертификат Redmine не проверяется, " +
			"соединение с ним не защищено от подмены"
	);
}

app.listen(PORT, () => console.log(`API running on ${PORT}`));
