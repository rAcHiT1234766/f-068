FROM node:24-bookworm-slim AS build
WORKDIR /srv
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY requirements.txt .
RUN python3 -m venv /opt/provider && /opt/provider/bin/pip install --no-cache-dir -r requirements.txt
ENV PATH="/opt/provider/bin:$PATH" HOST="0.0.0.0"
COPY --from=build --chown=node:node /srv /srv
RUN mkdir -p /srv/data && chown node:node /srv/data
USER node
EXPOSE 8000
CMD ["npm","start"]
