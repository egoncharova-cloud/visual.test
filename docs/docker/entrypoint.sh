#!/bin/sh
# Генерация htpasswd из переменных окружения (.env -> docker-compose.yml -> env_file).
# Пароль в репозитории не хранится: DOCS_PASSWORD живёт только в backend/.env,
# который уже в .gitignore. Файл .htpasswd живёт только в файловой системе контейнера
# и пересоздаётся при каждом старте, поэтому смена пароля = правка .env + restart.
set -e

if [ -z "${DOCS_USER}" ] || [ -z "${DOCS_PASSWORD}" ]; then
	echo "DOCS_USER или DOCS_PASSWORD не заданы. Заполни их в backend/.env (образец - backend/.env.example)" >&2
	exit 1
fi

# Двоеточие разделитель в формате htpasswd - пароль с ним не записать
case "$DOCS_PASSWORD" in
	*:*)
		echo "DOCS_PASSWORD не должен содержать двоеточие - формат htpasswd его не поддерживает" >&2
		exit 1
		;;
esac

# Файл .env читается как ASCII; не-ASCII пароль прочитается непредсказуемо.
# Проверка через tr: в локали C остаётся всё, что не printable ASCII (0x20-0x7E).
if [ -n "$(printf '%s' "$DOCS_PASSWORD" | LC_ALL=C tr -d ' -~')" ]; then
	echo "DOCS_PASSWORD должен состоять только из ASCII-символов (диапазон 0x20-0x7E)" >&2
	exit 1
fi

HTPASSWD_FILE=/etc/nginx/.htpasswd
HASH=$(printf '%s' "$DOCS_PASSWORD" | openssl passwd -apr1 -stdin)
umask 077
printf '%s:%s\n' "$DOCS_USER" "$HASH" > "$HTPASSWD_FILE"
# Воркеры nginx работают от пользователя nginx и должны прочитать файл,
# иначе авторизация падает с 500 (open() failed - Permission denied)
chown nginx:nginx "$HTPASSWD_FILE"
chmod 0640 "$HTPASSWD_FILE"

echo "Документация: пользователь '$DOCS_USER', htpasswd сформирован"

exec "$@"
