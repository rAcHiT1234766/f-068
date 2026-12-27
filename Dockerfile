FROM node:26-bookworm-slim AS build
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json ./
COPY shared/ shared/
COPY app/ app/
COPY scripts/ scripts/
COPY web/ web/
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:26-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY requirements.txt .
RUN python3 -m venv /opt/provider && /opt/provider/bin/pip install --no-cache-dir -r requirements.txt
ENV PATH="/opt/provider/bin:$PATH" HOST="0.0.0.0" NODE_ENV=production
COPY --from=build /srv/node_modules node_modules/
COPY --from=build /srv/web/dist web/dist/
COPY package.json ./
COPY shared/ shared/
COPY app/ app/
COPY scripts/ scripts/
COPY migrations/ migrations/
COPY evals/reports/ evals/reports/
RUN mkdir -p /srv/data && chown node:node /srv/data
USER node
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=7s --start-period=10s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8000)+'/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","app/main.ts"]
