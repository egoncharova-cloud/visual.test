# Эксплуатация

## Порядок запуска

Всё поднимается из корня репозитория одной командой:

```bash
docker compose up -d --build
```

| Сервис | Порт внутри | Порт снаружи | Проверка |
|---|---|---|---|
| `proxy` | 443 | `443` | `curl -I https://autotests.altera-test.ru/` |
| `api` | 5555 | `127.0.0.1:5555` | `curl http://127.0.0.1:5555/` |
| `frontend` | 80 | `127.0.0.1:15555` | `curl http://127.0.0.1:15555/mbo_main.js` |
| `docs` | 80 | `127.0.0.1:5050` | `curl -u <user>:<pass> http://127.0.0.1:5050/` |

Наружу открыт только `443`. Три остальных порта слушают `127.0.0.1` — это
осознанно: прямой доступ к API по `http://` снаружи означал бы смешанный
контент на странице MBO и неавторизованный доступ к отчётам.

⚠ Запускать `node service.js` на хосте нельзя. Пути в коде абсолютные и завязаны
на `/storage`, и без compose-mount'а `/storage` не существует. Локальный
`npm install` в `backend/api` имеет смысл только для редактора — не для запуска.

## Требования к домену

- A/DNS-запись `DOMAIN` должна указывать на этот сервер **до** первого старта
  `proxy`, иначе Caddy не сможет выпустить сертификат;
- порт 443 на сервере должен быть свободен — если занят, контейнер не
  поднимется с ошибкой bind;
- порт 80 публиковать не нужно: он занят системным nginx, а сертификат
  берётся по `tls-alpn-01` на 443.

Сертификат Let's Encrypt выпускается и обновляется контейнером `proxy`
автоматически, вручную ничего продлевать не нужно. Тома `caddy_data` и
`caddy_config` хранят сертификаты: без них каждый старт выпускал бы сертификат
заново и упирался в лимиты Let's Encrypt.

## Переменные окружения

Все настройки приходят из `.env` в корне (в репозитории его нет, образец —
`.env.example`). Compose подхватывает файл через `env_file`.

| Переменная | По умолчанию | Где используется | Смысл |
|---|---|---|---|
| `DOMAIN` | — | proxy, frontend | Домен сервиса. Только домен, без `http://` и без порта. Вводится один раз, из него собираются маршруты, сертификат и `API_HOST` |
| `ACME_EMAIL` | — | proxy | Почта для аккаунта Let's Encrypt. Обязательна: без неё Caddy не стартует |
| `HTTPS_PORT` | `443` | proxy | Порт, который публикуется наружу |
| `PORT` | `5555` | api | Порт HTTP-сервера. Пробрасывается и внутрь контейнера, и на `127.0.0.1` |
| `STORAGE_DIR` | `/storage` | api | Точка монтирования хранилища внутри контейнера. Из неё собираются `SITES_DIR` и `RESULTS_DIR` |
| `STORAGE_HOST_DIR` | `./backend/storage` | api | Путь к хранилищу на хосте для bind mount. Данные лежат именно здесь, менять без переноса нельзя |
| `CORS_ORIGIN` | `https://seo3.altera` | api | Список разрешённых origin через запятую. `*` — пустить всех |
| `FRONTEND_PORT` | `15555` | frontend | Порт контейнера фронтенда на `127.0.0.1`, для отладки |
| `MBO_VERSION` | `0.0.1` | frontend | Версия, подставляется в `mbo_main.js` |
| `DOCS_PORT` | `5050` | docs | Порт контейнера документации на `127.0.0.1` (внутри nginx всегда 80) |
| `DOCS_USER` | — | docs | Логин для документации. Обязателен |
| `DOCS_PASSWORD` | — | docs | Пароль для документации. Обязателен |

### Пример `.env`

```ini
DOMAIN=autotests.altera-test.ru
ACME_EMAIL=admin@altera-test.ru

HTTPS_PORT=443

PORT=5555
STORAGE_DIR=/storage
STORAGE_HOST_DIR=./backend/storage
CORS_ORIGIN=https://seo3.altera

FRONTEND_PORT=15555
MBO_VERSION=0.0.1

DOCS_PORT=5050
DOCS_USER=docs
DOCS_PASSWORD=change_me_strong
```

`.env` в `.gitignore`, секреты в репозиторий не попадают.

⚠ Значения в `.env` — только ASCII, без кириллицы и без BOM.

### Требования к `DOCS_PASSWORD`

Документация закрыта nginx basic-auth. Файл `htpasswd` генерируется в
entrypoint при каждом старте контейнера из `DOCS_USER`/`DOCS_PASSWORD`:

- пароль должен состоять только из ASCII-символов (диапазон `0x20`–`0x7E`);
  `.env` читается как ASCII, не-ASCII символы прочитаются непредсказуемо;
- двоеточие в пароле не допускается — это разделитель в формате htpasswd.

Нарушение любого из правил не тишина, а отказ старта с внятной строкой в логах.

Смена пароля:

```bash
# правка .env в корне, затем
docker compose restart docs
```

Рестарт достаточен: пересобирать образ не нужно, htpasswd пересоздаётся при старте.
Значения в `.env` без перезапуска не подхватываются — compose читает файл при
создании контейнера.

### CORS

`CORS_ORIGIN` — это домен MBO/Redmine, **откуда грузится скрипт**, а не адрес
API. Это частая путаница, поэтому стоит запомнить:

```text
fetch со страницы https://seo3.altera на API
  → Origin: https://seo3.altera
  → CORS_ORIGIN должен быть https://seo3.altera
```

Адрес бэка в `CORS_ORIGIN` указывать не нужно: значение определяется страницей,
а не адресом назначения.

Несколько доменов — через запятую без пробелов:

```ini
CORS_ORIGIN=https://seo3.altera,https://seo4.altera
```

Значение `*` снимает ограничение — годится для отладки, но для продакшена
означает, что отчёт и результаты читает любой origin.

## Авторизация документации

Документация закрыта basic-auth на уровне nginx, без приложения и без базы:
проверка пароля делается сервером nginx.

Основной путь — по домену, пароль приходит по HTTPS:

```bash
# без логина
curl -I https://autotests.altera-test.ru/docs/
# HTTP/2 401
# www-authenticate: Basic realm="VRT docs"

# с логином
curl -u docs:change_me_strong https://autotests.altera-test.ru/docs/
# 200, рендерится index.md
```

⚠ Локальный порт 5050 отдаётся по голому HTTP, пароль уходит по сети в
кодировке Base64 — это не шифрование, а обратимое преобразование. Он нужен
только для отладки на самом сервере; снаружи доступен лишь путь `/docs/` за
прокси, где соединение защищено сертификатом.

## Маршрутизация на домене

| Путь | Сервис | Что происходит с URL |
|---|---|---|
| `/mbo_main.js` | `frontend:80` | как есть |
| `/docs` | — | 302 на `/docs/` |
| `/docs/*` | `docs:80` | префикс `/docs` срезается: `/docs/api.md` → `/api.md` |
| всё остальное | `api:5555` | как есть: `/`, `/site/*`, `/results/*` |

Срез префикса сделан директивой `handle_path` в `Caddyfile`: благодаря ему
nginx документации отдаёт свой корень и не нужно ни перекладывать файлы, ни
дублировать конфиг под другой префикс. В `docs/index.html` при этом обязательно
задан `basePath: '/docs/'` — иначе docsify запросит `/index.md` от корня домена
и получит 404 от API.

## Выкладка правок на сервер

Общий порядок: забрать изменения с сервера и применить. Что именно нужно
пересобирать — зависит от того, что поменялось.

```bash
cd /путь/к/репозиторию      # на сервере это каталог с docker-compose.yml
git pull
```

Дальше — по таблице:

| Что изменилось | Действие | Почему |
|---|---|---|
| `frontend/mbo_main.js` | ничего, только Ctrl+F5 в браузере | файл примонтирован в контейнер, entrypoint сам перегенерирует отдаваемую копию |
| `docs/*.md` | ничего | документация тоже на bind mount |
| `docs/index.html` | ничего | то же |
| `backend/api/service.js` | `docker compose up -d --build api` | код лежит в образе, без пересборки контейнер продолжит старый |
| `frontend/docker/*` | `docker compose up -d --build frontend` | изменился образ |
| `docs/docker/*` | `docker compose up -d --build docs` | изменился образ |
| `Caddyfile` | `docker compose restart proxy` | файл примонтирован, перезапуск достаточен |
| `docker-compose.yml` | `docker compose up -d` | изменился состав сервисов |
| `.env` | зависит от переменной, см. ниже | compose читает `.env` только при создании контейнера |

### Что делать с `.env`

Файл не коммитится, на сервере он свой: `git pull` его не трогает. Но значения
в нём **не подхватываются на лету** — compose читает файл при создании
контейнера.

| Переменная | После правки |
|---|---|
| `DOCS_PASSWORD` | `docker compose restart docs` |
| `MBO_VERSION` | `docker compose up -d frontend` |
| `DOMAIN` | `docker compose up -d frontend` |
| `PORT`, `FRONTEND_PORT`, `DOCS_PORT`, `STORAGE_HOST_DIR` | `docker compose up -d` |

### Частая ошибка: забыли пересобрать API

Правка `.js` в `backend/api/` не видна в работающем контейнере — код попадает
в образ на этапе сборки. Если забыть `--build`, на сервере продолжит работать
старая версия, и правка «не применится» без всяких ошибок.

Проверка, что новая версия действительно внутри:

```bash
docker compose logs api --tail 5      # время старта контейнера
docker compose up -d --build api      # пересобрать
docker compose logs api --tail 5      # время старта должно измениться
```

### Как убедиться, что скрипт обновился

Скрипт отдаётся с `Cache-Control: no-store`, но браузер или расширение всё
равно могут держать старую версию:

```bash
# что лежит на диске (исходник)
head -9 frontend/mbo_main.js
# что реально отдаётся контейнером (с подставленными значениями)
curl -s http://127.0.0.1:15555/mbo_main.js | head -9
```

В отдаваемой версии вместо `${MBO_API_HOST}` должен стоять реальный адрес
`https://<домен>`. Если в выводе остался `${...}` — контейнер не перегенерировал
файл, перезапустите его: `docker compose restart frontend`.

## Полезные команды

```bash
# состояние
docker compose ps

# логи сервисов
docker compose logs -f
docker compose logs -f api
docker compose logs -f proxy
docker compose logs -f docs

# перезапуск без пересборки
docker compose restart docs
docker compose restart proxy       # после правки Caddyfile

# пересборка (нужна после правки Dockerfile или кода API)
docker compose up -d --build

# только API, без остального
docker compose up -d api

# пересоздать фронтенд после смены DOMAIN или MBO_VERSION в .env
docker compose up -d frontend

# проверить, что Caddyfile валиден, не трогая работающий прокси
docker compose exec proxy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

# остановить (контейнеры останутся, до следующего up не поднимутся)
docker compose stop
```

Все четыре сервиса объявлены с `restart: unless-stopped`, поэтому перезапускаются
после падения и после перезагрузки хоста. `docker compose stop` отключает их до
следующего `up`.

## Проверка после выкладки

```bash
curl https://autotests.altera-test.ru/                             # {"status":"im ok"}
curl -I https://autotests.altera-test.ru/mbo_main.js               # 200, application/javascript
curl -I https://autotests.altera-test.ru/docs/                     # 401
curl -u docs:pass https://autotests.altera-test.ru/docs/            # 200 + HTML документации
curl -i -H "Origin: https://seo3.altera" https://autotests.altera-test.ru/ | grep -i access-control
docker compose config                                             # сервисы резолвятся, .env подхватан
docker compose ps                                                 # все Up
```

Отдельно про скрипт: `curl https://autotests.altera-test.ru/mbo_main.js | head -9`
должен показать `const API_HOST = 'https://<домен>'`, а не `${MBO_API_HOST}`.
`${...}` в выводе означает, что контейнер отдаёт неподставленную копию.

## Troubleshooting

### `proxy` перезапускается, в логах ошибка сертификата

Самая частая проблема первой выкладки. Проверять в таком порядке:

```bash
docker compose logs proxy
```

| Сообщение | Причина | Что делать |
|---|---|---|
| `no such host` | DNS не резолвит `DOMAIN` | Настроить A-запись, дождаться распространения, `docker compose up -d proxy` |
| `certificate obtain failed` + лимиты | Caddy выпускал сертификат заново при каждом старте | Проверить, что тома `caddy_data`/`caddy_config` на месте: `docker volume ls | grep caddy` |
| `bind: address already in use` | Порт 443 занят на сервере | Освободить 443, `docker compose up -d proxy` |
| `Caddyfile: ... is not valid` | Ошибка в конфиге | `docker compose exec proxy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile` |

Caddy сам ретраит выпуск сертификата, поэтому после исправления DNS иногда
достаточно подождать несколько минут без перезапуска.

### `proxy` не поднимается: порт 443 уже занят

Порт 443 держит другой процесс на хосте — это самая частая причина неудачной
первой выкладки. Кто слушает:

```bash
ss -tlnp | grep :443
```

Освободить порт и поднять заново.

### Старая выкладка мешает: API не стартует

Если контейнер API падает с `address already in use` на 5555, значит на сервере
уже работает API из предыдущего compose-проекта. Снести его:

```bash
docker compose -p mbobackstopjs down
```

Имя проекта зафиксировано в `docker-compose.yml` (`name: mbobackstopjs`), чтобы
при переезде каталога compose контейнеры не получили новые имена, а старые
остались висеть.

### Документация отдаёт 401

- нет/неверные `DOCS_USER`, `DOCS_PASSWORD` в `.env`, контейнер не перезапущен;
- посмотреть лог старта: `docker compose logs docs` — при нарушении требований
  к паролю там будет причина.

### `/docs/` открывается, но страницы не грузятся

Почти всегда виноват `basePath` в `docs/index.html`: без `basePath: '/docs/'`
docsify запрашивает markdown от корня домена, где живёт API, и получает `404`.
Быстрая проверка в браузере на вкладке Network: должен быть запрос
`/docs/index.md`, а не `/index.md`.

### В браузере кнопки не работают, `Cannot read properties of undefined`

Скрипт не применился: на странице нет ссылки `#main-menu .issues.selected`,
значит, это не страница проекта. Разбор — в [Фронтенде MBO](/frontend.md).

### `Mixed Content ... requested an insecure resource`

В `DOMAIN` в `.env` попалось `http://`, `https://` или адрес с портом —
`MBO_API_HOST` собирается из него как `https://${DOMAIN}` и получается
`https://https://…`. В `DOMAIN` пишется **только домен**. После правки:

```bash
docker compose up -d frontend
```

Проверить, что реально отдаётся: `curl https://autotests.altera-test.ru/mbo_main.js | head -4`.

### В логах браузера `API вернул не-JSON ответ (HTTP 404)`

Обычно это попытка открыть несуществующий проект. `POST /site/:name/reference`,
`/test` и `/approve` требуют существующего `backstop.json` и отвечают `404`
с JSON — если пришёл не-JSON, значит запрос ушёл по другому адресу. Частая
причина — `$` в `API_HOST` не подставился, и адрес схлопнулся в мусор.

### `report_unavailable` от `/test`

Отчёт или json-отчёт не собрались. Что смотреть:

- лог API: `docker compose logs -f api` — там пишется текст ошибки backstop;
- на диске ли `results/<name>/json_report/jsonReport.json`;
- в конфиге указан `report: ["browser", "json"]` — без `json` статистика
  не посчитается никогда;
- `paths.json_report` указывает внутрь `/storage/results/<name>/`.

### Пустой или битый отчёт

Открывается архив (`reports/<timestamp>/report/index.html`). Внутри пути к
скриншотам чинятся при архивировании. Если картинки не грузятся — проверить,
что в `report/` архива действительно лежат файлы, и что не менялась логика
копирования: архив создаётся **в обеих ветках** (успех и catch), правки надо
вносить в обе.

### Тест упал, но пришёл HTTP 200

Это ожидаемое поведение: `/test` не бросает 500 при падении backstop, ошибка
приходит в теле (`status: "error"`, `message`). Логика поведения —
в [API](/api.md).

### `409 Conflict`

Для этого проекта уже идёт операция (`reference`/`test`/`approve`). Дождаться
завершения. Если `409` пришёл на пустом месте — контейнер недавно
перезапустился? Нет, наоборот: блокировка живёт в памяти и после рестарта
сбрасывается.

### Порт занят

```bash
# что слушает 5555
ss -tlnp | grep :5555
```

Порт API меняется в `.env` через `PORT` — он же попадает и внутрь контейнера,
поэтому `default.conf` править не нужно. Аналогично `DOCS_PORT` и
`FRONTEND_PORT`, но внутри контейнеров nginx всегда слушает 80.

### Правится `.md`, а страница не меняется

Обычный кеш браузера — Ctrl+F5. Если не помогло, `.md` отдаётся с
`Cache-Control: no-store` намеренно; включённый в браузере агрессивный кеш
или расширение — единственные оставшиеся причины. Включённый режим инспектора
на DevTools бьёт любой кеш надёжно.

### `npm install` в образе падает

Нужен доступ к npm-реестру на хосте во время `docker compose up --build`.
Сборка образа в сети, где registry недоступен, невозможна — образы `api`,
`docs` и `frontend` тянут зависимости при сборке.

## Кодировка файлов конфигурации

`.env.example`, `docker-compose.yml`, `Caddyfile`, `.gitignore` и исходники
хранятся в UTF-8 без BOM — кириллица в комментариях читается корректно.

Единственный файл, где ограничение реально действует, — `.env` в корне: он
держится в ASCII, без кириллицы и без BOM. Compose читает его как текст, и
не-ASCII символы в значении могут прочитаться непредсказуемо.

Практическое правило: **значения в `.env` — только ASCII.**

Особенно это касается `DOCS_PASSWORD`: entrypoint проверяет пароль на ASCII и
на наличие двоеточия, и в случае нарушения отказывается стартовать с внятным
сообщением, а не открывает доступ без пароля.
