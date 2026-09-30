#!/bin/sh
# Собирает mbo_main.js с подстановкой переменных окружения и следит за изменениями
# исходника в примонтированной папке, перегенерируя файл при каждой правке.
set -e

SRC="${MBO_SRC:-/usr/share/nginx/html/mbo_main.js}"
OUT="${MBO_OUT:-/var/www/generated/mbo_main.js}"
VARS='${MBO_API_HOST} ${MBO_VERSION}'

mkdir -p "$(dirname "$OUT")"

render() {
    envsubst "$VARS" < "$SRC" > "$OUT.tmp" && mv "$OUT.tmp" "$OUT"
}

render

(
    last=''
    while true; do
        current=$(md5sum "$SRC" 2>/dev/null | cut -d' ' -f1)
        if [ "$current" != "$last" ]; then
            last="$current"
            render || echo "mbo_main.js: не удалось перегенерировать $SRC" >&2
        fi
        sleep 1
    done
) &

exec /docker-entrypoint.sh "$@"
