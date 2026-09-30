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
| `index.md` | Обзор, архитектура, порты, быстрый старт |
| `api.md` | HTTP API: маршруты, ответы, коды ошибок, примеры |
| `workflow.md` | Сценарий работы QA: создание → референс → тест → approve |
| `config.md` | `backstop.json`: все поля и типовые правки |
| `storage.md` | Раскладка `/storage`, результаты, архивы отчётов |
| `frontend.md` | Скрипт для Redmine: `API_HOST`, CORS, mixed content |
| `ops.md` | Переменные окружения, запуск, troubleshooting |
| `contributing.md` | **Как дописывать эту документацию** |
| `docker/` | Образ: nginx + basic-auth + вендоренный docsify |

## Запуск

```bash
cd ../backend
docker compose up -d --build docs
```

Документация — на `http://localhost:5050`, вход по `DOCS_USER` / `DOCS_PASSWORD`
из `backend/.env`.

Подробности, конвенции и список случаев, требующих пересборки образа, — в
[contributing.md](contributing.md).
