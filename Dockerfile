FROM node:22-bookworm-slim

WORKDIR /app
COPY package*.json ./
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl jq \
    && rm -rf /var/lib/apt/lists/*
RUN npm ci --omit=dev || npm install --omit=dev
COPY . .
RUN chmod +x scripts/*.sh
EXPOSE 3000
CMD ["node", "src/server.mjs"]
