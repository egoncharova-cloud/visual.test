# docs/

Документация VRT-сервиса. Markdown рендерится в браузере библиотекой docsify,
поэтому **сборки нет**.

## Добавить или изменить страницу

```text
1. отредактировать нужный .md  (или создать новый)
2. добавить новую страницу в _sidebar.md
3. обновить браузер (Ctrl+F5)
```

## Файлы

| Файл | Назначение |
|---|---|
| `index.md` | Обзор, архитектура, адреса, быстрый старт |
| `api.md` | HTTP API: маршруты, ответы, коды ошибок, примеры |
| `workflow.md` | Сценарий работы QA: создание → референс → тест → approve |
| `config.md` | `backstop.json`: все поля и типовые правки |
| `storage.md` | Раскладка `/storage`, результаты, архивы отчётов |
| `frontend.md` | Скрипт для Redmine: `API_HOST`, CORS, mixed content |
| `ops.md` | Переменные окружения, запуск, домен и сертификат, troubleshooting |
| `contributing.md` | **Как дописывать эту документацию** |
| `docker/` | Образ: nginx + basic-auth + вендоренный docsify |

## Запуск

```bash
cd ..
docker compose up -d --build docs
```

Документация — на `https://autotests.altera-test.ru/docs/`, вход по
`DOCS_USER` / `DOCS_PASSWORD` из `.env` в корне. Локально на сервере доступна
`http://127.0.0.1:5050`.

Под доменом документация смонтирована на `/docs/` прокси, поэтому в
`docs/index.html` задан `basePath: '/docs/'`.

Подробности, конвенции и список случаев, требующих пересборки образа, — в
[contributing.md](contributing.md).
