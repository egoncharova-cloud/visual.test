# AGENTS.md

Сервис визуального (VRT) тестирования сайтов: Docker-сервис BackstopJS (Express API) + браузерный скрипт, вставляемый в Redmine (MBO).

## Структура

- `backend/` — Express + backstopjs (`backend/api/service.js`, единственный файл приложения, ESM, `"type": "module"`).
  - Собирается в Docker (`Dockerfile`: `node:20` + системные библиотеки Chromium + `npx playwright install`), запускается `docker compose up` на порту **5555**.
  - `backend/storage/` монтируется в контейнер как `/storage` (bind mount, `./storage:/storage`) и содержит рантайм-данные: `sites/<name>/backstop.json`, `results/<name>/{ref,test,report,json_report,reports/<timestamp>}`.
- `frontend/mbo_main.js` — userscript-подобный скрипт для страницы проекта Redmine. Вставляет кнопки в `.attributes .actions` (соседний блок — `#main-menu .issues.selected`), имя проекта берётся из `href` по regex `/^\/projects\/([^\/]+)\//`.
  - **Раздаётся отдельно от бэка, своим сервером** — в compose его больше нет. Подключается в MBO как `https://<домен>/mbo_main.js`; страница MBO открыта по HTTPS, поэтому по `http://` браузер заблокирует скрипт как Mixed Content.
  - Настройки (`VERSION`, `API_HOST`, `WRAPPER_ID`) — **обычные константы в начале файла** (`mbo_main.js:1`), никаких переменных окружения и подстановок: сервиса-фронта в проекте не существует, править прямо в файле перед выкладкой.
  - `API_HOST` обязан быть `https://` — иначе `fetch` со страницы MBO упадёт как mixed content, и должен быть origin, разрешённый в `CORS_ORIGIN` бэка.

## Команды

```bash
cd backend && docker compose up --build      # единственный способ запустить: пути в коде абсолютные /storage/...
cd backend/api && npm install               # локально, только если запускаешь вне Docker
```

- Нет тестов, линтера, тайпчека и билда. Верификация изменений — вручную: `curl http://localhost:5555/` возвращает `{"status":"im ok"}`.
- `package-lock.json` в `.gitignore` — зависимости не зафиксированы.
- Сервис один, запущен с `restart: unless-stopped` — поднимается после падения и после перезагрузки хоста; `docker compose stop` отключает до следующего `up`.

## API (backend/api/service.js)

Все маршруты — `/site/:name`, где `name` = код проекта в Redmine.

- `POST /site/:name` — создаёт `storage/sites/<name>/backstop.json` (шаблон: 3 viewport'а phone/tablet/desktop, сценарий `main`, engine `playwright`/`chromium`), **только если файла ещё нет** — повторный вызов конфиг не перезаписывает. Дальше конфиг правится руками в `storage/sites/<name>/backstop.json`.
- `POST /site/:name/reference` — `backstop reference` (создаёт эталонные скриншоты).
- `POST /site/:name/test` — `backstop test` + архивирование отчёта в `results/<name>/reports/<Date.now()>/{report,ref}`, починка относительных путей в `config.js` (`"../test/"` → `"../../../test/"`), чтение `json_report/jsonReport.json` и сборка `summary` для Telegram. Отчёт раздаётся статикой: `GET /results/<name>/reports/<ts>/report/index.html`.
- `POST /site/:name/approve` — `backstop approve` (текущие скриншоты становятся эталоном).
- `DELETE /site/:name` — удаляет только `storage/sites/<name>` (результаты остаются).

## Квирки, которые легко пропустить

- **Все пути в `service.js` абсолютные и завязаны на `/storage` и порт 5555** — запуск `node service.js` вне Docker-контейнера с compose-mount'ом не заработает.
- **CORS разрешён для домена из `CORS_ORIGIN`** (по умолчанию `https://seo3.altera`, backend/api/service.js:13). Это домен MBO/Redmine, откуда грузится скрипт, а не адрес бэка — их нельзя путать. `fetch` со страницы `https://seo3.altera` на API уходит с `Origin: https://seo3.altera`, поэтому IP/домен бэка в `CORS_ORIGIN` указывать не нужно.
- **`POST /site/:name/test` не бросает 500** — при падении backstop отдаёт `200` с `result: "differences_found"`. Ошибки логируются только в catch, наружу не возвращаются.
- **Архив `reports/<timestamp>` копируется в обоих ветках** (успех и catch) — при правке логики отчёта правь обе, иначе `reportUrl` будет битым.
- `configs/` и `reports/` в `backend/storage/` существуют, но код их не использует.
- **Пустые каталоги `backend/storage/{sites,results,configs,reports}/` держатся в репозитории через `.gitkeep`** — git не умеет хранить пустые папки, а `Dockerfile` делает `COPY ./storage /storage` (без папки сборка падает). В обоих `.gitignore` для `results/*` и `sites/*` есть исключения `!*/.gitkeep` — без них `.gitkeep` отфильтруется.
- В `frontend` кнопка «Удалить проект» намеренно закомментирована (frontend/mbo_main.js:305).
- Комментарии и пользовательские тексты в этом репозитории — на русском; придерживаться того же.

## Стиль

- JS: **табы**, одинарные кавычки, точка с запятой в JS; в `service.js` встречаются двойные кавычки — единого правила нет, следовать соседнему коду.
- Форматирование/lint не настроены — не добавляй конфиги, если не попросили.
