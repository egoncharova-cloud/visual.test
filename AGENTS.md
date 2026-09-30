# AGENTS.md

Сервис визуального (VRT) тестирования сайтов: Docker-сервис BackstopJS (Express API) + браузерный скрипт, вставляемый в Redmine (MBO).

## Структура

- `backend/` — Express + backstopjs (`backend/api/service.js`, единственный файл приложения, ESM, `"type": "module"`).
  - Собирается в Docker (`Dockerfile`: `node:20` + системные библиотеки Chromium + `npx playwright install`), запускается `docker compose up` на порту **5555**.
  - `backend/storage/` монтируется в контейнер как `/storage` (bind mount, `./storage:/storage`) и содержит рантайм-данные: `sites/<name>/backstop.json`, `results/<name>/{ref,test,report,json_report,reports/<timestamp>}`.
- `frontend/mbo_main.js` — userscript-подобный скрипт для страницы проекта Redmine. Вставляет кнопки в `.attributes .actions` (соседний блок — `#main-menu .issues.selected`), имя проекта берётся из `href` по regex `/^\/projects\/([^\/]+)\//`.
  - Раздаётся вторым сервисом compose — `frontend` (`backend/frontend.Dockerfile`, `nginx:alpine`) на порту **15555**: `http://localhost:15555/mbo_main.js`.
  - `frontend/` монтируется в контейнер (`../frontend:/usr/share/nginx/html:ro`). `frontend-entrypoint.sh` перед стартом nginx прогоняет исходник через `envsubst` (подставляет `${MBO_API_HOST}`, `${MBO_VERSION}`) в `/var/www/generated/mbo_main.js` и раз в секунду сверяет md5 исходника — правка файла на хосте подхватывается сама, рестарт не нужен. Отдаётся именно сгенерированная копия (`location = /mbo_main.js` в `frontend.conf.template`).
  - Значения `MBO_API_HOST`/`MBO_VERSION` задаются в `backend/.env` (шаблон — `.env.example`) и прокидываются в контейнер через `environment:`. `MBO_API_HOST` собирается в compose как `https://${MBO_HOST}` — хост вводится один раз. Смена значения в `.env` требует `docker compose up -d frontend` (пересоздание контейнера), правка самого `mbo_main.js` — нет.
  - Плейсхолдеры `${MBO_*}` в `mbo_main.js:1` при открытии файла напрямую с диска остаются строками — это ожидаемо, в браузер попадает уже подставленная версия.
- **HTTPS-прокси (сервис `proxy`, профиль `https`)** — `backend/Caddyfile.template` + `proxy-entrypoint.sh` + `caddy:2-alpine`, автоматический сертификат Let's Encrypt.
  - Нужен потому, что MBO открыт по HTTPS, и браузер режет `http://.../mbo_main.js` как Mixed Content. Прокси отдаёт и скрипт (`/mbo_main.js` → `frontend:80`), и API/отчёты (всё остальное → `api:5555`).
  - **Хост вводится один раз** — `MBO_HOST` в `backend/.env`. Это может быть IP или домен; `MBO_API_HOST` во фронте выводится из него, отдельно ничего вводить не нужно.
  - `proxy-entrypoint.sh` собирает `Caddyfile` из шаблона: если `MBO_HOST` — IP, добавляет блок `tls { issuer acme { profile shortlived; disable_http_challenge } }` (Let's Encrypt выдаёт на IP только 6-дневные сертификаты, и только через `tls-alpn-01`, потому что 80 занят хостовым nginx), если домен — блок не добавляется и Caddy сам выбирает выпускающий центр. ACME-почта (`ACME_EMAIL`) необязательна; пустое значение не ломает конфиг, потому что подстановка идёт скриптом, а не Caddy.
  - Включается профилем: `docker compose --profile https up -d`. Без профиля `docker compose up` его не поднимает.
  - **Пробросится только 443. Порт 80 не пробрасывается** — на сервере его держит системный nginx, и трогать его нельзя (обслуживает другие сайты). Проброс Docker идёт через iptables/DNAT, поэтому `tls-alpn-01` на 443 работает, хоть ACME-запрос приходит снаружи. Редиректа `http://` → `https://` для этого IP нет; для MBO он и не нужен, всё подключается по https.
  - 443 должен быть свободен на сервере и доступен снаружи, иначе сертификат не выпустится. В MBO скрипт подключается как `https://<MBO_HOST>/mbo_main.js`.

## Команды

```bash
cd backend && docker compose up --build      # единственный способ запустить: пути в коде абсолютные /storage/...
cd backend && docker compose up -d frontend # только статика mbo_main.js на :15555
cd backend && docker compose --profile https up -d # + Caddy с TLS на :443 (нужен MBO_HOST)
cd backend/api && npm install               # локально, только если запускаешь вне Docker
```

- Нет тестов, линтера, тайпчека и билда. Верификация изменений — вручную: `curl http://localhost:5555/` возвращает `{"status":"im ok"}`.
- `package-lock.json` в `.gitignore` — зависимости не зафиксированы.
- Оба сервиса запущены с `restart: unless-stopped` — поднимаются после падения и после перезагрузки хоста; `docker compose stop` их отключает до следующего `up`.

## API (backend/api/service.js)

Все маршруты — `/site/:name`, где `name` = код проекта в Redmine.

- `POST /site/:name` — создаёт `storage/sites/<name>/backstop.json` (шаблон: 3 viewport'а phone/tablet/desktop, сценарий `main`, engine `playwright`/`chromium`), **только если файла ещё нет** — повторный вызов конфиг не перезаписывает. Дальше конфиг правится руками в `storage/sites/<name>/backstop.json`.
- `POST /site/:name/reference` — `backstop reference` (создаёт эталонные скриншоты).
- `POST /site/:name/test` — `backstop test` + архивирование отчёта в `results/<name>/reports/<Date.now()>/{report,ref}`, починка относительных путей в `config.js` (`"../test/"` → `"../../../test/"`), чтение `json_report/jsonReport.json` и сборка `summary` для Telegram. Отчёт раздаётся статикой: `GET /results/<name>/reports/<ts>/report/index.html`.
- `POST /site/:name/approve` — `backstop approve` (текущие скриншоты становятся эталоном).
- `DELETE /site/:name` — удаляет только `storage/sites/<name>` (результаты остаются).

## Квирки, которые легко пропустить

- **Все пути в `service.js` абсолютные и завязаны на `/storage` и порт 5555** — запуск `node service.js` вне Docker-контейнера с compose-mount'ом не заработает.
- **CORS разрешён для домена из `CORS_ORIGIN`** (по умолчанию `https://seo3.altera`, backend/api/service.js:13). Это домен MBO/Redmine, откуда грузится скрипт, а не `MBO_HOST` — их нельзя путать. `fetch` со страницы `https://seo3.altera` на API уходит с `Origin: https://seo3.altera`, поэтому IP/домен сервиса в `CORS_ORIGIN` указывать не нужно.
- **`POST /site/:name/test` не бросает 500** — при падении backstop отдаёт `200` с `result: "differences_found"`. Ошибки логируются только в catch, наружу не возвращаются.
- **Архив `reports/<timestamp>` копируется в обоих ветках** (успех и catch) — при правке логики отчёта правь обе, иначе `reportUrl` будет битым.
- `configs/` и `reports/` в `backend/storage/` существуют, но код их не использует.
- **Пустые каталоги `backend/storage/{sites,results,configs,reports}/` держатся в репозитории через `.gitkeep`** — git не умеет хранить пустые папки, а `Dockerfile` делает `COPY ./storage /storage` (без папки сборка падает). В обоих `.gitignore` для `results/*` и `sites/*` есть исключения `!*/.gitkeep` — без них `.gitkeep` отфильтруется.
- В `frontend` кнопка «Удалить проект» намеренно закомментирована (frontend/mbo_main.js:305).
- Комментарии и пользовательские тексты в этом репозитории — на русском; придерживаться того же.

## Стиль

- JS: **табы**, одинарные кавычки, точка с запятой в JS; в `service.js` встречаются двойные кавычки — единого правила нет, следовать соседнему коду.
- Форматирование/lint не настроены — не добавляй конфиги, если не попросили.
