FROM nginx:alpine

# Значения подставляются в конфиг при старте контейнера (envsubst, штатный entrypoint nginx).
# Сами значения приходят из переменных окружения compose (см. docker-compose.yml, .env).
ENV MBO_API_HOST="http://localhost:5555" \
    MBO_VERSION="0.0.1"

COPY frontend.conf.template /etc/nginx/templates/default.conf.template
COPY frontend-entrypoint.sh /frontend-entrypoint.sh
RUN rm -f /etc/nginx/conf.d/default.conf && chmod +x /frontend-entrypoint.sh

EXPOSE 80

ENTRYPOINT ["/frontend-entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
