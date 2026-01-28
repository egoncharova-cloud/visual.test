FROM node:20

# Установка зависимостей для Chromium
RUN apt-get update && apt-get install -y \
    libxkbcommon0 \
    libnss3 \
    libnspr4 \
    libatk1.0-0 \
    libatk-bridge2.0-0 \
    libx11-xcb1 \
    libxcomposite1 \
    libxdamage1 \
    libxrandr2 \
    libgbm1 \
    libasound2 \
    libpangocairo-1.0-0 \
    libpango-1.0-0 \
    libcups2 \
    libdrm2 \
    libxshmfence1 \
    libxcb-dri3-0 \
    libxfixes3 \
    libxrender1 \
    libxext6 \
    libx11-6 \
    libxtst6 \
    ca-certificates \
    fonts-liberation \
    wget \
    --no-install-recommends && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY ./api /app
COPY ./storage /storage

RUN npm install
RUN npx playwright install

CMD ["node", "service.js"]
