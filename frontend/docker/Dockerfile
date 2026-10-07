# Раздача mbo_main.js: nginx + подстановка переменных окружения.
# Значения приходят из docker-compose.yml (environment), см. .env в корне.
FROM nginx:alpine

# Значения по умолчанию — только на случай запуска контейнера без compose.
# В бою они приходят из .env через environment: (см. docker-compose.yml).
ENV MBO_API_HOST="http://localhost:5555" \
    MBO_VERSION="0.0.1"

COPY default.conf /etc/nginx/conf.d/default.conf
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 80

ENTRYPOINT ["/entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]