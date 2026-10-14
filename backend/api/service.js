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

/* Подписи сценариев и вьюпортов приходят из формы и обязательны.
 *
 * Латиница обязательна не по вкусу: BackstopJS подставляет label в имена
 * файлов эталонных и тестовых скриншотов и в пути отчёта. Кириллица в
 * именах файлов тянет за собой percent-encoding в ссылках архива отчёта,
 * а выражение то же самое, что и для имени проекта — лишних правил не
 * заводим */
const LABEL_RE = /^[A-Za-z0-9_-]{1,64}$/;

/* Границы значений из формы. Сервер проверяет их повторно, даже если
 * фронтенд уже проверил: правила всё равно должны работать при обращении
 * к API напрямую */
const MIN_DIMENSION = 100;
const MAX_DIMENSION = 5000;
const MAX_DELAY = 120000;
const DEFAULT_DELAY = 10000;
const MAX_VIEWPORTS = 20;
const MAX_SCENARIOS = 200;

const URL_RE = /^https?:\/\/\S+$/i;

/* Набор вьюпортов по умолчанию — как в шаблоне, которым заполняются
 * проекты, созданные без тела запроса */
const defaultViewports = () => [
	{ label: "phone", width: 375, height: 667 },
	{ label: "tablet", width: 768, height: 1024 },
	{ label: "desktop", width: 1920, height: 1080 }
];

const defaultScenarios = () => [
	{ label: "main", url: "https://www.site.ru/", delay: DEFAULT_DELAY, hideSelectors: [] }
];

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
	res.header("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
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

/* Создание проекта с конфигом из тела запроса */
app.post("/site/:name", validateName, async (req, res) => {
	const name = req.params.name;
	const dir = path.join(SITES_DIR, name);
	const configFile = sitePath(name);

	try {
		// Молча перезаписывать конфиг нельзя: нажатие «Создать проект» на
		// уже готовом проекте выглядело бы как успешное создание, и
		// настроенные вручную сценарии пропали бы незаметно
		if (await exists(configFile)) {
			return res.status(409).json({
				status: "error",
				message: `Проект ${name} уже создан, конфиг не тронут. Изменить его можно кнопкой «Настроить проект» или запросом PUT /site/${name}.`
			});
		}

		const parts = normalizeConfig(req.body);

		await fs.mkdir(dir, { recursive: true });
		await writeConfig(name, buildConfig(name, parts));

		res.json({
			status: true,
			created: true,
			message: `Проект ${name} создан с конфигом из формы. Запустите создание референсов.`
		});
	} catch (e) {
		if (e instanceof ConfigError) {
			return res.status(400).json({ status: "error", message: e.message });
		}
		console.error(`Ошибка создания проекта ${name}:`, e.message);
		res.status(500).json({ status: "error", message: `Не удалось создать проект: ${e.message}` });
	}
});

/* Чтение конфига проекта — форма заполняется тем, что уже лежит на диске */
app.get("/site/:name", validateName, requireConfig, async (req, res) => {
	const name = req.params.name;

	try {
		const raw = await fs.readFile(sitePath(name), "utf-8");
		res.json({ status: true, config: JSON.parse(raw) });
	} catch (e) {
		console.error(`Ошибка чтения конфига ${name}:`, e.message);
		res.status(500).json({ status: "error", message: `Не удалось прочитать конфиг: ${e.message}` });
	}
});

/* Статус конфига проекта — лёгкий ответ «существует ли конфиг».
 *
 * Отдельный маршрут, а не переиспользование GET /site/:name: статус
 * спрашивается на каждой странице проекта (с кэшем на стороне
 * браузера), и качать ради него весь конфиг — лишние килобайты.
 * Существование здесь не ошибка, поэтому `exists: false` отдаётся
 * с `200`, а не с `404` как у остальных маршрутов */
app.get("/site/:name/status", validateName, async (req, res) => {
	const name = req.params.name;

	try {
		// stat бросает исключение, если файла нет, — так и проверяем
		const stat = await fs.stat(sitePath(name)).catch(() => null);

		// Референс считаем существующим, если директория results/<name>/ref
		// есть и не пустая: пустой ref быть не должно, но проверяем на всякий случай
		const refDir = path.join(RESULTS_DIR, name, "ref");
		const refEntries = await fs.readdir(refDir).catch(() => []);
		const referenceExists = refEntries.length > 0;

		res.json({
			status: true,
			exists: Boolean(stat),
			referenceExists,
			updatedAt: stat ? stat.mtime.toISOString() : null
		});
	} catch (e) {
		console.error(`Ошибка проверки конфига ${name}:`, e.message);
		res.status(500).json({ status: "error", message: `Не удалось проверить конфиг: ${e.message}` });
	}
});

/* Сохранение конфига: перезаписывает существующий, создаёт отсутствующий */
app.put("/site/:name", validateName, async (req, res) => {
	const name = req.params.name;
	const dir = path.join(SITES_DIR, name);

	try {
		const parts = normalizeConfig(req.body);
		const existed = await exists(sitePath(name));

		await fs.mkdir(dir, { recursive: true });
		await writeConfig(name, buildConfig(name, parts), { backup: true });

		res.json({
			status: true,
			updated: true,
			message: existed
				? `Конфиг проекта ${name} сохранён, предыдущая версия — в backstop.json.bak. Если сценарии или вьюпорты изменились, переснимите референс.`
				: `Проект ${name} создан с конфигом из формы. Запустите создание референсов.`
		});
	} catch (e) {
		if (e instanceof ConfigError) {
			return res.status(400).json({ status: "error", message: e.message });
		}
		console.error(`Ошибка сохранения конфига ${name}:`, e.message);
		res.status(500).json({ status: "error", message: `Не удалось сохранить конфиг: ${e.message}` });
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

/* Ошибка разбора конфига из тела запроса: это 400, а не 500 — клиент
 * прислал не то, и отдельный класс отличает одно от другого в маршрутах */
class ConfigError extends Error {}

/**
 * Приведение значения из формы к строке: не строки — пустая строка,
 * чтобы следующая проверка дала внятное сообщение, а не TypeError.
 *
 * @param {*} value
 * @returns {string}
 */
const asString = value => (typeof value === "string" ? value.trim() : "");

/**
 * Значение не задано: пусто, null или строка из одних пробелов.
 * В отличие от asString различает число 0 и его отсутствие — иначе
 * задержка 0 мс была бы неотличима от незаполненного поля.
 *
 * @param {*} value
 * @returns {boolean}
 */
const isBlank = value =>
	value === undefined || value === null || (typeof value === "string" && value.trim() === "");

/**
 * Приведение значения из формы к целому числу.
 *
 * @param {*} value
 * @param {number} fallback - если значение не число
 * @returns {number}
 */
const asInt = (value, fallback) => {
	const n = Number(value);
	return Number.isFinite(n) ? Math.trunc(n) : fallback;
};

/**
 * Проверка уникальности подписей внутри одной группы.
 *
 * Уникальность нужна не для красоты: BackstopJS называет снимки парой
 * «подпись сценария + подпись вьюпорта», и две одинаковые подписи внутри
 * группы дают два разных сценария, которые в отчёте не отличить. Между
 * группами совпадение допустимо — пара остаётся различимой.
 *
 * @param {Array<{label:string}>} items
 * @param {string} group - группа родительным падежом: «сценариев» или «вьюпортов»
 * @returns {void}
 */
const assertUniqueLabels = (items, group) => {
	const seen = new Set();

	for (const item of items) {
		const label = item.label.toLowerCase();
		if (seen.has(label)) {
			throw new ConfigError(
				`Подпись «${item.label}» уже есть среди ${group} — все подписи должны быть разными`
			);
		}
		seen.add(label);
	}
};

/**
 * Вьюпорты из тела запроса.
 *
 * @param {*} raw
 * @returns {Array<{label:string, width:number, height:number}>}
 */
const normalizeViewports = raw => {
	if (raw === undefined) {
		return defaultViewports();
	}

	if (!Array.isArray(raw) || raw.length === 0) {
		throw new ConfigError("Нужен хотя бы один вьюпорт");
	}

	if (raw.length > MAX_VIEWPORTS) {
		throw new ConfigError(`Вьюпортов не больше ${MAX_VIEWPORTS}`);
	}

	const viewports = raw.map((item, i) => {
		const label = asString(item?.label);
		if (!LABEL_RE.test(label)) {
			throw new ConfigError(
				`Вьюпорт ${i + 1}: подпись обязательна, только латиница, цифры, дефис и подчёркивание`
			);
		}

		const width = asInt(item?.width, 0);
		const height = asInt(item?.height, 0);
		if (width < MIN_DIMENSION || width > MAX_DIMENSION) {
			throw new ConfigError(
				`Вьюпорт «${label}»: ширина от ${MIN_DIMENSION} до ${MAX_DIMENSION}`
			);
		}
		if (height < MIN_DIMENSION || height > MAX_DIMENSION) {
			throw new ConfigError(
				`Вьюпорт «${label}»: высота от ${MIN_DIMENSION} до ${MAX_DIMENSION}`
			);
		}

		return { label, width, height };
	});

	assertUniqueLabels(viewports, "вьюпортов");

	return viewports;
};

/**
 * Сценарии из тела запроса.
 *
 * @param {*} raw
 * @returns {Array<{label:string, url:string, delay:number, hideSelectors:string[]}>}
 */
const normalizeScenarios = raw => {
	if (raw === undefined) {
		return defaultScenarios();
	}

	if (!Array.isArray(raw) || raw.length === 0) {
		throw new ConfigError("Нужен хотя бы один сценарий");
	}

	if (raw.length > MAX_SCENARIOS) {
		throw new ConfigError(`Сценариев не больше ${MAX_SCENARIOS}`);
	}

	const scenarios = raw.map((item, i) => {
		const label = asString(item?.label);
		if (!LABEL_RE.test(label)) {
			throw new ConfigError(
				`Сценарий ${i + 1}: подпись обязательна, только латиница, цифры, дефис и подчёркивание`
			);
		}

		const url = asString(item?.url);
		if (!URL_RE.test(url)) {
			throw new ConfigError(
				`Сценарий «${label}»: нужен адрес страницы, начинающийся с http:// или https://`
			);
		}

		// Пустая строка в поле задержки — не ноль миллисекунд, а «не
		// задано». Проверять надо само значение, а не его приведение к
		// строке: asString на числе вернёт пустую строку и вместе с ним
		// и число, и его текст
		const delay = isBlank(item?.delay) ? DEFAULT_DELAY : asInt(item?.delay, DEFAULT_DELAY);
		if (delay < 0 || delay > MAX_DELAY) {
			throw new ConfigError(`Сценарий «${label}»: задержка от 0 до ${MAX_DELAY} мс`);
		}

		const hideSelectors = Array.isArray(item?.hideSelectors)
			? item.hideSelectors.map(asString).filter(Boolean)
			: [];

		return { label, url, delay, hideSelectors };
	});

	assertUniqueLabels(scenarios, "сценариев");

	return scenarios;
};

/**
 * Разбор тела запроса в набор полей, которые имеет смысл менять руками.
 *
 * Всё остальное — id, paths, report, engine, engineOptions — собирает
 * сервер: пути завязаны на RESULTS_DIR и имя проекта, а engineOptions
 * описывают контейнер, а не сайт.
 *
 * @param {*} body - тело запроса
 * @returns {{viewports:Array, scenarios:Array}}
 */
const normalizeConfig = body => ({
	viewports: normalizeViewports(body?.viewports),
	scenarios: normalizeScenarios(body?.scenarios)
});

/**
 * Полный конфиг проекта.
 *
 * @param {string} name
 * @param {{viewports:Array, scenarios:Array}} parts
 * @returns {object}
 */
const buildConfig = (name, { viewports, scenarios }) => ({
	id: name,
	viewports,
	scenarios,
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
});

/**
 * Запись конфига на диск.
 *
 * Перед перезаписью предыдущая версия остаётся в backstop.json.bak: смена
 * сценариев или вьюпортов делает старые эталонные скриншоты неполными,
 * а откатываться придётся вручную.
 *
 * @param {string} name
 * @param {object} config
 * @param {{backup?:boolean}} [opts]
 * @returns {Promise<void>}
 */
const writeConfig = async (name, config, { backup = false } = {}) => {
	const file = sitePath(name);

	if (backup && (await exists(file))) {
		await fs.copyFile(file, `${file}.bak`);
	}

	await fs.writeFile(file, JSON.stringify(config, null, 2), "utf-8");
	// rw-rw-rw-: конфиг правится на хосте, а uid контейнера и пользователя,
	// под которым запущен Docker, могут не совпадать
	await fs.chmod(file, 0o666);
};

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
