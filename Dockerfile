FROM node:22-bookworm-slim

# Dependencias do Chromium para o Puppeteer
RUN apt-get update && apt-get install -y \
    chromium \
    --no-install-recommends \
  && rm -rf /var/lib/apt/lists/*

# Usar o Chromium do sistema (evita baixar ~400MB extra)
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

RUN mkdir -p data

EXPOSE 3000

CMD ["node", "server.js"]
