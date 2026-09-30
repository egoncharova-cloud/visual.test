# Стадия вендоринга: забираем файлы docsify, чтобы док не зависела от CDN
FROM node:20-alpine AS vendor

WORKDIR /v
RUN npm install --no-save --no-audit --no-fund docsify@4

# Стадия nginx: статика + вендоренные библиотеки + basic-auth
FROM nginx:alpine

# openssl нужен entrypoint'у, чтобы посчитать apr1-хеш пароля из DOCS_PASSWORD
RUN apk add --no-cache openssl

COPY default.conf /etc/nginx/conf.d/default.conf
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

# Вендоренные библиотеки живут рядом с точкой монтирования (/usr/share/nginx/html),
# поэтому bind-mount контента документации их не перекрывает.
# Prism с языками уже вшит в docsify.min.js - отдельно копировать нечего.
RUN mkdir -p /usr/share/nginx/vendor
COPY --from=vendor /v/node_modules/docsify/lib/docsify.min.js             /usr/share/nginx/vendor/
COPY --from=vendor /v/node_modules/docsify/lib/themes/vue.css              /usr/share/nginx/vendor/
COPY --from=vendor /v/node_modules/docsify/lib/plugins/search.min.js     /usr/share/nginx/vendor/
COPY --from=vendor /v/node_modules/docsify/lib/plugins/zoom-image.min.js /usr/share/nginx/vendor/

EXPOSE 80

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
