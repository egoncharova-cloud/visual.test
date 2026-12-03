# AGENTS.md

Сервис визуального (VRT) тестирования сайтов. Всё разворачивается одним
`docker compose` из корня репозитория, наружу смотрит только `https://autotests.altera-test.ru`.

## Структура

- `docker-compose.yml` + `Caddyfile` + `.env`/`.env.example` — в корне, это единая точка запуска.
- `backend/api/service.js` — Express + backstopjs (единственный файл приложения, ESM, `"type": "module"`).
  - Собирается в Docker (`backend/Dockerfile`: `node:20` + системные библиотеки Chromium + `npx playwright install`).
  - `backend/storage/` монтируется в контейнер как `/storage` (bind mount `${STORAGE_HOST_DIR}:${STORAGE_DIR}`) и содержит рантайм-данные: `sites/<name>/backstop.json`, `results/<name>/{ref,test,report,json_report,reports/<timestamp>}`.
- `frontend/vrt_main.js` — userscript-подобный скрипт для страницы проекта Redmine. Вставляет кнопки в `.attributes .actions` (соседний блок — `#main-menu .issues.selected`), имя проекта берётся из `href` по regex `/^\/projects\/([^\/]+)\//`.
	- Для администраторов добавлена кнопка «Проверить весь сайт»: открывает отдельный интерфейс `/visual/`.
  - **Права на кнопки** определяются по ID пользователя из блока `#loggedas` (`<a class="user active" href="/users/120">`). Список админов приходит из `.env` (`VRT_ADMIN_IDS`, через запятую) и подставляется в скрипт через envsubst — правится без пересборки. Админы видят все кнопки («Создать/Настроить проект», «Создать референс», «Проверить визуально»). Остальные — только «Проверить визуально» и «Открыть отчёт» (после прогона), и только если у проекта есть конфиг и создан референс; без конфига — сообщение «Визуальное тестирование не доступно, обратитесь к руководителю для подключения».
  - **Отладка прав**: в консоли браузера `vrtIAmAdmin(true/false)` — включает/выключает админские кнопки для текущей страницы. Работает только если текущий пользователь есть в `VRT_ADMIN_IDS`; не-админы не могут включить себе админские кнопки.
  - **Раздаётся сервисом `frontend`** (`frontend/docker/`: `nginx:alpine` + `envsubst`), наружу — через прокси по `https://autotests.altera-test.ru/vrt_main.js`. В Redmine подключается этот адрес.
  - `frontend/` монтируется в контейнер (`./frontend:/usr/share/nginx/html:ro`). `frontend/docker/entrypoint.sh` перед стартом nginx прогоняет исходник через `envsubst` (подставляет `${VRT_API_HOST}`, `${VRT_VERSION}`) в `/var/www/generated/vrt_main.js` и раз в секунду сверяет md5 исходника — правка файла на хосте подхватывается сама, рестарт не нужен. Отдаётся именно сгенерированная копия (`location = /vrt_main.js` в `frontend/docker/default.conf`), с `Cache-Control: no-store`.
  - Значения приходят из `.env` в корне. `VRT_API_HOST` собирается в compose как `https://${DOMAIN}` — домен вводится один раз. Смена значения в `.env` требует `docker compose up -d frontend`; правка самого `vrt_main.js` — нет.
  - Плейсхолдеры `${VRT_*}` в `vrt_main.js:1` при открытии файла напрямую с диска остаются строками — это ожидаемо, в браузер попадает уже подставленная версия.
- `docs/` — документация сервиса на **docsify 4**, отдаётся nginx-контейнером `docs` с basic-auth, наружу доступна на `https://autotests.altera-test.ru/docs/`.
- `backend/api/visual-check/` — расширенная проверка всего сайта. Запускается отдельным compose-сервисом `visual` из того же backend-образа, доступна на `/visual/`, данные хранит в `/storage/visual-check`. Старые `/storage/sites` и `/storage/results` не меняет. Очередь FIFO сохраняется в `queue.json`: один активный запуск, до 100 ожидающих, отмена и восстановление после перезапуска. В новых отчётах `grouping.cjs` объединяет одинаковые пары снимков шапки/подвала и одинаковые изменения заголовков на нескольких страницах, отдельно по устройствам; полные результаты страниц сохраняются.

## Сервисы compose и порты

| Сервис | Порт внутри | Наружу | Комментарий |
|---|---|---|---|
| `proxy` (caddy:2-alpine) | 443 | 443 | Единственный открытый порт. Сертификат Let's Encrypt выпускается и обновляется автоматически |
| `api` | 5555 | `127.0.0.1:5555` | Порт наружу не публикуется — иначе доступен по `http://` и провоцирует смешанный контент |
| `visual` | 43127 | `127.0.0.1:43127` | Проверка всего сайта; основной путь — `/visual/` |
| `frontend` | 80 | `127.0.0.1:15555` | Отладка |
| `docs` | 80 | `127.0.0.1:5050` | Отладка, основной путь — `/docs/` |

Маршрутизация в `Caddyfile`:

| Путь | Куда | Как |
|---|---|---|
| `/vrt_main.js` | `frontend:80` | `handle` |
| `/mbo_main.js` | — | `redir` на `/vrt_main.js` — временный, пока страница проекта в Redmine не переведена на новый адрес; после перевода строку убрать |
| `/docs` | — | `redir` на `/docs/` |
| `/docs/*` | `docs:80` | `handle_path` срезает префикс `/docs` |
| `/visual/*` | `visual:43127` | `handle_path` срезает префикс `/visual` |
| `/api/*`, `/files/*`, `/report-acceptance.js` | `visual:43127` | API, отчёты и принятие отдельной страницы расширенного режима |
| всё остальное (`/`, `/site/*`, `/results/*`) | `api:5555` | `handle` |

- В Caddy `redir` отрабатывает раньше `handle` (порядок директив, а не порядок строк), поэтому временный редирект старого пути не конфликтует с `handle /vrt_main.js`: у него точный матч по пути.

- `name: vrtbackstopjs` в compose зафиксирован: без него имя проекта выводилось бы из имени каталога, и при переезде контейнеры получили бы новые имена, а старые остались бы висеть.
- Сертификаты лежат в томах `caddy_data`/`caddy_config`. Без них Caddy выпускал бы сертификат заново при каждом старте и упирался в лимит Let's Encrypt.
- **Порт 80 не публикуется** — на сервере его держит системный nginx, трогать его нельзя. Сертификат берётся по `tls-alpn-01` на 443, поэтому 443 должен быть свободен и доступен снаружи, а DNS домена — резолвиться **до** старта.
- Caddy читает `{$DOMAIN}` и `{$ACME_EMAIL}` прямо из окружения, поэтому шаблонизатор конфига (Caddyfile.template + entrypoint) не нужен.

## Домен и смешанный контент

- `DOMAIN` в `.env` — единственный адрес сервиса: `https://autotests.altera-test.ru`. В нём **только домен**, без схемы и без порта.
- Из него собираются: маршруты и сертификат в `Caddyfile`, `VRT_API_HOST` во фронте (`https://${DOMAIN}`).
- Скрипт и API живут на одном `https`-origin, поэтому страница Redmine (открытая по `https://seo3.altera`) не блокирует ни сам скрипт, ни его `fetch`-запросы как Mixed Content. Это конструктивное свойство схемы, а не совпадение.
- `CORS_ORIGIN` в `.env` — это домен Redmine, **откуда грузится скрипт** (`https://seo3.altera`), а не `DOMAIN`. Их нельзя путать: `fetch` со страницы Redmine уходит с `Origin: https://seo3.altera`, поэтому адрес сервиса в `CORS_ORIGIN` указывать не нужно.

## Команды

```bash
docker compose up -d --build       # единственная точка запуска, из корня
docker compose up -d --build api   # пересобрать только API
docker compose up -d frontend      # пересоздать фронт после смены DOMAIN/VRT_VERSION в .env
docker compose restart proxy       # применить правку Caddyfile
docker compose exec proxy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
cd backend/api && npm install      # локально, только если запускаешь вне Docker
```

## Выкладка на сервер

`git pull` в каталоге с `docker-compose.yml`, дальше — по тому, что менялось:

| Что изменилось | Действие |
|---|---|
| `frontend/vrt_main.js`, `docs/*.md`, `docs/index.html` | ничего: bind mount, контейнер подхватывает сам, в браузере Ctrl+F5 |
| `backend/api/service.js` | `docker compose up -d --build api` — код в образе, без `--build` правка не видна |
| `backend/api/visual-check/*` | `docker compose up -d --build visual` |
| `frontend/docker/*`, `docs/docker/*` | `docker compose up -d --build <сервис>` |
| `Caddyfile` | `docker compose restart proxy` |
| `docker-compose.yml` | `docker compose up -d` |
| `.env` | compose читает файл только при создании контейнера: `DOCS_PASSWORD` → `restart docs`, `VRT_VERSION` → `up -d frontend`, `VRT_ADMIN_IDS` → `up -d frontend`, `DOMAIN` → `up -d frontend` + `up -d api`, `SEO3_TOKEN`/`REDMINE_URL`/`REDMINE_IP` → `up -d api`, порты → `up -d` |

⚠ Правка `.js` в `backend/api/` без `--build` применяется **молча**: контейнер продолжает работать на старой версии, ошибок нет. Проверка — `docker compose logs api --tail 5`, время старта должно измениться после пересборки.

### Деплой после правок прав доступа (ADMIN_IDS, vrtIAmAdmin)

Текущие правки затронули `backend/api/service.js`, `frontend/vrt_main.js`, `.env.example` и `docker-compose.yml`. Порядок выкладки:

```bash
git pull

# 1. Backend: расширен GET /site/:name/status (referenceExists)
docker compose up -d --build api

# 2. Frontend: VRT_ADMIN_IDS из .env подставляется через envsubst
docker compose up -d frontend

# 3. Проверка
docker compose logs api --tail 5
curl -I https://autotests.altera-test.ru/vrt_main.js
```

В браузере на странице проекта Redmine — Ctrl+F5. В консоли проверить роль: `vrtIAmAdmin(true/false)`.

Разбор целиком — в разделе [Эксплуатация](/ops.md), раздел «Выкладка правок на сервер».

- Нет тестов, линтера, тайпчека и билда. Верификация изменений — вручную: `curl https://autotests.altera-test.ru/` возвращает `{"status":"im ok"}`, `curl -I https://autotests.altera-test.ru/docs/` — `401`, с логином — `200`, `curl -I https://autotests.altera-test.ru/vrt_main.js` — `200`.
- `package-lock.json` в `.gitignore` — зависимости не зафиксированы.
- Все сервисы запущены с `restart: unless-stopped` — поднимаются после падения и после перезагрузки хоста; `docker compose stop` отключает до следующего `up`.
- Переезд на сервере, где compose уже запущен из `backend/`: сначала `docker compose -p vrtbackstopjs down` в старом каталоге, иначе новый API не поднимется на занятом 5555.

## API (backend/api/service.js)

Все маршруты — `/site/:name`, где `name` = код проекта в Redmine.

- `POST /site/:name` — создаёт `storage/sites/<name>/backstop.json`. Тело необязательно: без него — шаблон (3 viewport'а phone/tablet/desktop, сценарий `main`, engine `playwright`/`chromium`), с телом `{ viewports, scenarios }` — конфиг из формы. **`id`, `paths`, `report`, `engine`, `engineOptions` собирает сервер**, в теле их быть не должно — лишние поля отбрасываются. Валидация: подписи `label` обязательны, латиница `/^[A-Za-z0-9_-]{1,64}$/` и уникальны внутри своей группы (сценарии и вьюпорты считаются отдельно, регистр не различается), `url` только `http(s)://`, `delay` 0..120000 (пустое поле — 10000), размеры 100..5000. Нарушение — `400` с текстом конкретного поля. **Если конфиг уже есть — `409`, файл не трогается**: правка существующего конфига идёт через `PUT`.
- `GET /site/:name/status` — есть ли конфиг и референс: `{ status: true, exists, referenceExists, updatedAt }`. Отдельный лёгкий маршрут, потому что статус спрашивается на каждой странице проекта (во фронтенде с кэшем в `localStorage` на 5 минут, ключ `vrt.configStatus.<API_HOST>/<name>`). **Отсутствие конфига — не ошибка**: `exists: false` отдаётся с `200`, а не с `404`, как у остальных маршрутов. `referenceExists` — непустая ли директория `results/<name>/ref` (фронтенд прячет кнопку «Проверить визуально», пока референса нет). Ответ с ошибкой сети во фронтенде не кэшируется.
- `GET /site/:name` — отдаёт `{ status: true, config }` как есть с диска, без нормализации; `404`, если проекта нет. Наполняет форму «Настроить проект».
- `PUT /site/:name` — сохраняет конфиг из тела: перезаписывает существующий, создаёт отсутствующий. Перед перезаписью копирует текущий файл в `backstop.json.bak` — бэкап один, при каждом `PUT` перезаписывается.
- `POST /site/:name/reference` — `backstop reference` (создаёт эталонные скриншоты).
- `POST /site/:name/test` — `backstop test` + архивирование отчёта в `results/<name>/reports/<Date.now()>/{report,ref}`, починка относительных путей в `config.js` (`"../test/"` → `"../../../test/"`), чтение `json_report/jsonReport.json`, сборка `summary` для Telegram **и** публикация комментария с отчётом в задачу Redmine. Отчёт раздаётся статикой: `GET /results/<name>/reports/<ts>/report/index.html`.
- `POST /site/:name/approve` — `backstop approve` (текущие скриншоты становятся эталоном) + комментарий «Изменения приняты, референсы обновлены.» в задачу.
- `DELETE /site/:name` — удаляет только `storage/sites/<name>` (результаты остаются).
- Оба маршрута выше принимают в теле необязательное `issueId` — ID задачи Redmine из адреса страницы; без него маршрут работает как раньше, а в ответе приходит `comment: { posted: false, error }`.

## Комментарии в задачах Redmine

- Публикует backend, **не** фронтенд: ключ API лежит в `SEO3_TOKEN` в `.env` на сервере и во `vrt_main.js` не попадает. Запрос — `PUT /issues/{issueId}.json` с `{"issue":{"notes":"..."}}` и заголовком `X-Redmine-API-Key`.
- **Подключение к Redmine идёт через `node:https`, а не `fetch`**, потому что нужны три разных значения: адрес соединения (`REDMINE_IP`, имя из контейнера не резолвится), SNI и заголовок `Host` (оба — имя из `REDMINE_URL`). У `fetch` `Host` запрещён спецификацией и выбрасывается, SNI задать нельзя. Сертификат проверяется по `servername`, а не по IP — валидный сертификат домена при подключении к IP проходит, а вот на IP он бы не прошёл. Пустой `REDMINE_IP` — подключение по имени, как раньше.
- Текст комментария — **разметка textile**: Redmine рендерит notes именно так, и в задаче комментарий выглядит отформатированным (`*жирный*`, `+подчёркнутый+`, `# пункт списка`, `---` линия). Отдельная функция `buildComment`, консольный `summary` с эмодзи для задачи не годится. Эмодзи в комментарии не используются, `label`/`viewport` прогоняются через `plainText`, чтобы знаки разметки из `backstop.json` не стали форматированием.
- **Проверка сертификата Redmine отключается только флагом `REDMINE_TLS_INSECURE`** (в `.env`, по умолчанию проверка включена). `rejectUnauthorized: false` нельзя зашивать в код: в том же запросе уходит `SEO3_TOKEN`, и без проверки перехват соединения даёт доступ к комментариям во всех задачах. SNI при этом остаётся, флаг принимает `true`/`1`/`yes`, а при старте с ним API пишет предупреждение в лог. Ошибка про сертификат при выключенном флаге дополняется подсказкой с именем флага.
- Ссылка на отчёт в комментарии собирается из `DOMAIN` (в `.env`, попадает в контейнер `api` через `env_file`) — относительный `reportUrl` в задаче не откроется. Без `DOMAIN` ссылка не добавляется.
- **Ошибка публикации не ломает маршрут**: `/test` и `/approve` отвечают `200` как обычно, результат приходит в поле `comment`. Таймаут запроса в Redmine — 15 секунд.
- Без `issueId` (страница не `/issues/<id>`) комментарий просто не публикуется — проверка при этом работает.

## Квирки, которые легко пропустить

- **Все пути в `service.js` абсолютные и завязаны на `/storage`** — запуск `node service.js` вне Docker-контейнера с compose-mount'ом не заработает. Путь внутри контейнера (`STORAGE_DIR`) и путь на хосте (`STORAGE_HOST_DIR`) — разные переменные: в коде путь всегда `/storage`, а compose монтирует в него каталог с данными.
- **CORS разрешён для домена из `CORS_ORIGIN`** (по умолчанию `https://seo3.altera`, backend/api/service.js:13). Это домен Redmine, откуда грузится скрипт, а не `DOMAIN` — их нельзя путать.
- **`DOMAIN` теперь нужен не только прокси и фронту, но и API** — из него `service.js` собирает абсолютную ссылку на отчёт в комментарии Redmine. Смена `DOMAIN` требует `docker compose up -d frontend` **и** `docker compose up -d api`.
- **`POST /site/:name/test` не бросает 500** — при падении backstop отдаёт `200` с `result: "differences_found"`. Ошибки логируются только в catch, наружу не возвращаются.
- **Архив `reports/<timestamp>` копируется в обоих ветках** (успех и catch) — при правке логики отчёта правь обе, иначе `reportUrl` будет битым.
- **`basePath: '/docs/'` в `docs/index.html` обязателен** — документация смонтирована на `/docs/`, и без basePath docsify запросит `/index.md` от корня домена и получит 404 от API.
- **Вендоренные библиотеки docsify лежат в образе в `/usr/share/nginx/vendor` рядом с точкой монтирования и раздаются через `location /vendor/`** — если положить их внутрь `html`, bind-mount их перекроет. Через прокси это даёт путь `/docs/vendor/…`, который `handle_path` срезает до `/vendor/…`.
- `configs/` и `reports/` в `backend/storage/` существуют, но код их не использует.
- **Пустые каталоги `backend/storage/{sites,results,configs,reports}/` держатся в репозитории через `.gitkeep`** — git не умеет хранить пустые папки, а `Dockerfile` делает `COPY ./storage /storage` (без папки сборка падает). В обоих `.gitignore` для `results/*` и `sites/*` есть исключения `!*/.gitkeep` — без них `.gitkeep` отфильтруется.
- В `frontend` кнопка «Удалить проект» намеренно закомментирована (frontend/vrt_main.js:316).
- **Значения в `.env` — только ASCII**, без кириллицы и без BOM. `DOCS_PASSWORD` дополнительно не должен содержать двоеточие, иначе контейнер `docs` откажется стартовать.
- Комментарии и пользовательские тексты в этом репозитории — на русском; придерживаться того же.

## Стиль

- JS: **табы**, одинарные кавычки, точка с запятой в JS; в `service.js` встречаются двойные кавычки — единого правила нет, следовать соседнему коду.
- Форматирование/lint не настроены — не добавляй конфиги, если не попросили.
