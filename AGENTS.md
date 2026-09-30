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
- `docs/` — документация сервиса на **docsify 4**, отдельный контейнер `docs` в том же compose, порт **5050**, закрыт nginx basic-auth.

## Документация (docs/)

- Контент — markdown в `docs/*.md`, рендерится docsify **в браузере**: сборки нет, правка `.md` видна после Ctrl+F5. Тома монтируется в контейнер ro (`../docs:/usr/share/nginx/html:ro`), поэтому пересборка образа не нужна.
- **Добавить страницу = создать `docs/<имя>.md` + добавить строку в `docs/_sidebar.md`.** Больше нигде регистрировать не нужно.
- `docs/docker/{Dockerfile,default.conf,entrypoint.sh}` — образ: nginx:alpine + вендоренный docsify из npm-стадии сборки (CDN не используется) + openssl для htpasswd.
- Авторизация — nginx `auth_basic`; htpasswd генерируется в entrypoint при каждом старте из `DOCS_USER`/`DOCS_PASSWORD` (`.env`). Правила: пароль только ASCII (0x20–0x7E) и без двоеточия, нарушение → отказ старта. Смена пароля = правка `.env` + `docker compose restart docs`.
- Вендоренные библиотеки лежат в образе в `/usr/share/nginx/vendor` **рядом** с точкой монтирования и раздаются через `location /vendor/ { alias ... }` — если положить их внутрь `html`, bind-mount их перекроет.
- В `docs/index.html` конфиг `window.$docsify` обязан идти **до** подключения `docsify.min.js` — иначе `$docsify is not defined` и молча пропадает поиск.
- Prism с языками вшит в `docsify.min.js`, отдельно компоненты подключать не нужно (в docsify 4 их больше нет в `lib/components`).

## Команды

```bash
cd backend && docker compose up --build      # единственный способ запустить: пути в коде абсолютные /storage/...
cd backend && docker compose up -d docs      # поднять только документацию (5050)
cd backend/api && npm install               # локально, только если запускаешь вне Docker
```

- Нет тестов, линтера, тайпчека и билда. Верификация изменений — вручную: `curl http://localhost:5555/` возвращает `{"status":"im ok"}`, `curl -I http://localhost:5050/` — `401`, с логином — `200`.
- `package-lock.json` в `.gitignore` — зависимости не зафиксированы.
- Сервисы запущены с `restart: unless-stopped` — поднимаются после падения и после перезагрузки хоста; `docker compose stop` отключает до следующего `up`.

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
- **Запущенный на сервере контейнер API принадлежит другому compose-проекту** (`mbobackstopjs-api-1`, проект `mbobackstopjs`), а сервис `docs` из этого репозитория поднят как проект `backend`. `docker compose up` из `backend/` попытается создать ещё один API на занятом 5555 — поднимать только `docker compose up -d docs` либо развести проекты по имени.
- Комментарии и пользовательские тексты в этом репозитории — на русском; придерживаться того же.

## Стиль

- JS: **табы**, одинарные кавычки, точка с запятой в JS; в `service.js` встречаются двойные кавычки — единого правила нет, следовать соседнему коду.
- Форматирование/lint не настроены — не добавляй конфиги, если не попросили.
