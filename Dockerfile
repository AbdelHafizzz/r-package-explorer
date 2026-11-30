FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium python3 python3-lxml ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build:ui
ENTRYPOINT ["sh","scripts/boot.sh"]
CMD ["./node_modules/.bin/tsx","src/worker.ts"]
