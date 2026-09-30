#!/bin/sh
# Собирает Caddyfile из шаблона, подставляя ACME-профиль и почту в зависимости
# от того, какой хост задан в MBO_HOST (IP или домен).
set -e

TPL=/etc/caddy/Caddyfile.template
OUT=/etc/caddy/Caddyfile

# Сертификаты на IP Let's Encrypt выдаёт только по профилю shortlived (~6 дней),
# поэтому для IP указываем issuer явно. Проверка отключается http-01: порт 80 на
# сервере занят системным nginx, и LE всё равно пришлось бы падать на 404 — сразу
# идём по tls-alpn-01 на 443. Для домена (и для localhost при локальной отладке)
# блок tls не нужен — Caddy сам подберёт выпускающий центр.
case "$MBO_HOST" in
	'' | *[!0-9.]* )
		TLS_BLOCK='' ;;
	* )
		TLS_BLOCK='	tls {
		issuer acme {
			profile shortlived
			disable_http_challenge
		}
	}' ;;
esac

if [ -n "$MBO_ACME_EMAIL" ]; then
	EMAIL_LINE="	email $MBO_ACME_EMAIL"
else
	EMAIL_LINE='	# email для аккаунта Let'\''s Encrypt не задан (необязательно)'
fi

awk -v email="$EMAIL_LINE" -v tls="$TLS_BLOCK" '
	{ gsub(/__ACME_EMAIL__/, email); gsub(/__TLS__/, tls); print }
' "$TPL" > "$OUT"

# Свои аргументы (например, `caddy validate`) выполняем вместо запуска сервера
if [ "$#" -gt 0 ]; then
	exec "$@"
fi

exec caddy run --config "$OUT" --adapter caddyfile
