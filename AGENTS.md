# AGENTS.md

Сервис визуального (VRT) тестирования сайтов: Docker-сервис BackstopJS (Express API) + браузерный скрипт, вставляемый в Redmine (MBO).

## Структура

- `backend/` — Express + backstopjs (`backend/api/service.js`, единственный файл приложения, ESM, `"type": "module"`).
  - Собирается в Docker (`Dockerfile`: `node:20` + системные библиотеки Chromium + `npx playwright install`), запускается `docker compose up` на порту **5555**.
  - `backend/storage/` монтируется в контейнер как `/storage` (bind mount, `./storage:/storage`) и содержит рантайм-данные: `sites/<name>/backstop.json`, `results/<name>/{ref,test,report,json_report,reports/<timestamp>}`.
- `frontend/mbo_main.js` — userscript-подобный скрипт для страницы проекта Redmine. Вставляет кнопки в `.attributes .actions` (соседний блок — `#main-menu .issues.selected`), имя проекта берётся из `href` по regex `/^\/projects\/([^\/]+)\//`.

## Команды

```bash
cd backend && docker compose up --build      # единственный способ запустить: пути в коде абсолютные /storage/...
cd backend/api && npm install               # локально, только если запускаешь вне Docker
```

- Нет тестов, линтера, тайпчека и билда. Верификация изменений — вручную: `curl http://localhost:5555/` возвращает `{"status":"im ok"}`.
- `package-lock.json` в `.gitignore` — зависимости не зафиксированы.

## API (backend/api/service.js)

Все маршруты — `/site/:name`, где `name` = код проекта в Redmine.

- `POST /site/:name` — создаёт `storage/sites/<name>/backstop.json` (шаблон: 3 viewport'а phone/tablet/desktop, сценарий `main`, engine `playwright`/`chromium`), **только если файла ещё нет** — повторный вызов конфиг не перезаписывает. Дальше конфиг правится руками в `storage/sites/<name>/backstop.json`.
- `POST /site/:name/reference` — `backstop reference` (создаёт эталонные скриншоты).
- `POST /site/:name/test` — `backstop test` + архивирование отчёта в `results/<name>/reports/<Date.now()>/{report,ref}`, починка относительных путей в `config.js` (`"../test/"` → `"../../../test/"`), чтение `json_report/jsonReport.json` и сборка `summary` для Telegram. Отчёт раздаётся статикой: `GET /results/<name>/reports/<ts>/report/index.html`.
- `POST /site/:name/approve` — `backstop approve` (текущие скриншоты становятся эталоном).
- `DELETE /site/:name` — удаляет только `storage/sites/<name>` (результаты остаются).

## Квирки, которые легко пропустить

- **Все пути в `service.js` абсолютные и завязаны на `/storage` и порт 5555** — запуск `node service.js` вне Docker-контейнера с compose-mount'ом не заработает.
- **CORS жёстко зашит** на `https://seo3.altera` (backend/api/service.js:10). Любой другой фронт (в т.ч. локальная отладка) требует правки этой строки. `API_HOST` во фронте (`https://mbo.xstnx.ru`) тоже хардкод — меняется в `frontend/mbo_main.js:2`.
- **`POST /site/:name/test` не бросает 500** — при падении backstop отдаёт `200` с `result: "differences_found"`. Ошибки логируются только в catch, наружу не возвращаются.
- **Архив `reports/<timestamp>` копируется в обоих ветках** (успех и catch) — при правке логики отчёта правь обе, иначе `reportUrl` будет битым.
- `configs/` и `reports/` в `backend/storage/` существуют, но код их не использует.
- В `frontend` кнопка «Удалить проект» намеренно закомментирована (frontend/mbo_main.js:305).
- Комментарии и пользовательские тексты в этом репозитории — на русском; придерживаться того же.

## Стиль

- JS: **табы**, одинарные кавычки, точка с запятой в JS; в `service.js` встречаются двойные кавычки — единого правила нет, следовать соседнему коду.
- Форматирование/lint не настроены — не добавляй конфиги, если не попросили.
