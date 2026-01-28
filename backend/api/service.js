import express from "express";
import backstop from "backstopjs";
import fs from "fs/promises";
import path from "path";

const app = express();

// CORS
app.use((req, res, next) => {
	res.header('Access-Control-Allow-Origin', 'https://seo3.altera'); // или '*'
	res.header('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
	res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
	if (req.method === 'OPTIONS') {
		return res.sendStatus(204);
	}
	next();
});

app.use(express.json());
app.use("/results", express.static("/storage/results"));

const SITES_DIR = "/storage/sites";

const sitePath = name => path.join(SITES_DIR, name, "backstop.json");

/* Для проверки работы */
app.get("/", (req, res) => {
	res.json({ status: "im ok" });
});

/* Создание проекта */
app.post("/site/:name", async (req, res) => {
	const dir = path.join(SITES_DIR, req.params.name);
	await fs.mkdir(dir, { recursive: true });

	const configFile = path.join(dir, "backstop.json");

	if (!(await exists(configFile))) {
		await fs.writeFile(configFile, JSON.stringify({
			id: req.params.name,
			viewports: [
				{ label: "phone", width: 375, height: 667 },
				{ label: "tablet", width: 768, height: 1024 },
				{ label: "desktop", width: 1920, height: 1080 }
			],
			scenarios: [
				{label: "main", url: "https:\/\/www.site.ru\/", delay: 10000, hideSelectors: []}
			],
			paths: {
				bitmaps_reference: `/storage/results/${req.params.name}/ref`,
				bitmaps_test: `/storage/results/${req.params.name}/test`,
				html_report: `/storage/results/${req.params.name}/report`,
				json_report: `/storage/results/${req.params.name}/json_report`
			},
			report: ["browser", "json"],
			engine: "playwright",
			engineOptions: {
				browser: 'chromium',
				ignoreHTTPSErrors: true,
				args: [
					'--disable-http2',
					'--disable-quic',
					'--no-sandbox',
					'--disable-dev-shm-usage'
				]
			}
		}, null, 2));

		await fs.chmod(configFile, 0o666); // rw-rw-rw-
	}

	res.json({
		status: true,
		message: `Проект ${req.params.name} создан. Заполните конфиг по пути ${dir} и запустите созадние референсов.`,
	});
});

/* Создание первых скринов */
app.post("/site/:name/reference", async (req, res) => {
	const config = sitePath(req.params.name);

	try {
		await backstop("reference", { config });
		res.json({ status: true, result: "reference_created" });
	} catch (e) {
		res.status(500).json({ status: "error", message: e.message });
	}
});

/* Запуск проверки */
app.post("/site/:name/test", async (req, res) => {
	const config = sitePath(req.params.name);

	const siteResultsDir = `/storage/results/${req.params.name}`;

	const timestamp = Date.now().toString();

	const srcReportDir = path.join(siteResultsDir, "report");
	const srcRefDir = path.join(siteResultsDir, "ref");
	const reportsBaseDir = path.join(siteResultsDir, "reports");
	const dstReportDir = path.join(reportsBaseDir, timestamp, "report");
	const dstRefDir = path.join(reportsBaseDir, timestamp, "ref");

	const reportJsonDir = path.join(siteResultsDir, "json_report");
	const ciReportPath = path.join(reportJsonDir, 'jsonReport.json');

	try {
		await backstop("test", { config });

		// Архивируем HTML-отчёт с теста
		const copyDir = async (src, dest) => {
			await fs.mkdir(dest, { recursive: true });
			for (const entry of await fs.readdir(src, { withFileTypes: true })) {
				const srcPath = path.join(src, entry.name);
				const destPath = path.join(dest, entry.name);
				if (entry.isDirectory()) await copyDir(srcPath, destPath);
				else await fs.copyFile(srcPath, destPath);
			}
		};
		await copyDir(srcReportDir, dstReportDir);
		await copyDir(srcRefDir, dstRefDir);
		const reportUrl = `/results/${req.params.name}/reports/${timestamp}/report/index.html`;

		const dstConfig = path.join(dstReportDir, "config.js");
		try {
			let configData = await fs.readFile(dstConfig, "utf-8");
			// configData = configData.replace(/"\.\.\/ref\//g, '"../../../ref/');
			configData = configData.replace(/"\.\.\/test\//g, '"../../../test/');
			await fs.writeFile(dstConfig, configData, "utf-8");
		} catch (e) {
			// Можно залогировать, если нужно
		}

		let data;
		try {
			const raw = await fs.readFile(ciReportPath, "utf-8");
			data = JSON.parse(raw);
		} catch (e) {
			return res.json({
				status: "done",
				result: "diff_generated",
				reportUrl,
				summary: "Отчёт не найден, см. HTML-отчёт: " + reportUrl
			});
		}

		const total = data.tests?.length || 0;
		const diffs = [];
		let passed = 0;

		for (const t of data.tests || []) {
			if (t.status === "pass") passed++;
			else if (t.status === "fail") {
				diffs.push({
					label: t.pair.label,
					viewport: t.pair.viewportLabel,
					url: t.pair.url
				});
			}
		}

		const failed = diffs.length;

		let summary = "🔍 Визуальная проверка завершена\n\n";
		summary += failed
			? "⚠️ Обнаружены различия\n\n"
			: "✅ Отличий не обнаружено\n\n";
		summary += "━━━━━━━━━━━━━━━━━━━━━━━━━\n";
		summary += `📊 Статистика:\n   • Всего проверок: ${total}\n   • Пройдено: ✅ ${passed}\n   • Различий: ⚠️ ${failed}\n`;

		if (failed) {
			summary += `\n⚠️ Страницы с изменениями:\n`;
			diffs.forEach((d, i) => {
				summary += `   ${i + 1}. ${d.label} - ${d.viewport}\n`;
			});
		}
		summary += `\n📄 Полный отчет: ${reportUrl}\n`;

		res.json({
			status: "done",
			result: failed ? "differences_found" : "diff_generated",
			reportUrl,
			summary,
			total,
			passed,
			failed,
			failedTests: diffs,
		});
	} catch (e) {
		let summary = "Произошла ошибка тестирования.";
		let diffs = [];
		let total = 0, passed = 0, failed = 0;

		const copyDir = async (src, dest) => {
			await fs.mkdir(dest, { recursive: true });
			for (const entry of await fs.readdir(src, { withFileTypes: true })) {
				const srcPath = path.join(src, entry.name);
				const destPath = path.join(dest, entry.name);
				if (entry.isDirectory()) await copyDir(srcPath, destPath);
				else await fs.copyFile(srcPath, destPath);
			}
		};

		await copyDir(srcReportDir, dstReportDir);
		await copyDir(srcRefDir, dstRefDir);
		const reportUrl = `/results/${req.params.name}/reports/${timestamp}/report/index.html`;

		const dstConfig = path.join(dstReportDir, "config.js");
		try {
			let configData = await fs.readFile(dstConfig, "utf-8");
			// configData = configData.replace(/"\.\.\/ref\//g, '"../../../ref/');
			configData = configData.replace(/"\.\.\/test\//g, '"../../../test/');
			await fs.writeFile(dstConfig, configData, "utf-8");
		} catch (e) {
			// Можно залогировать, если нужно
		}

		let data;

		try {
			const raw = await fs.readFile(ciReportPath, "utf-8");
			data = JSON.parse(raw);
			total = data.tests?.length || 0;
			for (const t of data.tests || []) {
				if (t.status === "pass") passed++;
				else if (t.status === "fail") {
					failed++;
					diffs.push({
						label: t.pair.label,
						viewport: t.pair.viewportLabel,
						url: t.pair.url
					});
				}
			}
			summary = "🔍 Визуальная проверка завершена с ошибками\n\n";
			summary += failed
				? "⚠️ Обнаружены различия\n\n"
				: "✅ Отличий не обнаружено\n\n";
			summary += "━━━━━━━━━━━━━━━━━━━━━━━━━\n";
			summary += `📊 Статистика:\n   • Всего проверок: ${total}\n   • Пройдено: ✅ ${passed}\n   • Различий: ⚠️ ${failed}\n`;
			if (failed) {
				summary += "\n⚠️ Страницы с изменениями:\n";
				diffs.forEach((d, i) => {
					summary += `   ${i + 1}. ${d.label} - ${d.viewport}\n`;
				});
			}
			summary += `\n📄 Полный отчет: ${reportUrl}\n`;
		} catch { /* ничегонеделание */ }

		res.json({
			status: "done",
			result: "differences_found",
			reportUrl,
			summary,
			total,
			passed,
			failed,
			failedTests: diffs,
		});
	}
});

/* Подтверждение изменений */
app.post("/site/:name/approve", async (req, res) => {
	const config = sitePath(req.params.name);
	await backstop("approve", { config });
	res.json({ approved: true });
});

/* Удаление проекта */
app.delete("/site/:name", async (req, res) => {
	await fs.rm(path.join(SITES_DIR, req.params.name), { recursive: true, force: true });
	res.json({ deleted: true });
});

async function exists(p) {
	try { await fs.access(p); return true; }
	catch { return false; }
}

app.listen(5555, () => console.log("API running on 5555"));
