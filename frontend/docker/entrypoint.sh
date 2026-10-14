#!/bin/sh
# Собирает vrt_main.js с подстановкой переменных окружения и следит за изменениями
# исходника в примонтированной папке, перегенерируя файл при каждой правке.
set -e

SRC="${VRT_SRC:-/usr/share/nginx/html/vrt_main.js}"
OUT="${VRT_OUT:-/var/www/generated/vrt_main.js}"
VARS='${VRT_API_HOST} ${VRT_VERSION} ${VRT_ADMIN_IDS}'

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
			render || echo "vrt_main.js: не удалось перегенерировать $SRC" >&2
		fi
		sleep 1
	done
) &

exec /docker-entrypoint.sh "$@"