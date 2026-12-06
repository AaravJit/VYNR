# Build from the server/ directory: docker build -t vynr-recognition .
FROM node:22.18-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY scripts/backup.ts ./scripts/backup.ts
# Quotas, spend, the result cache and the economy database live here: mount a persistent volume at /app/data.
RUN mkdir -p /app/data && chown node:node /app/data
VOLUME ["/app/data"]
ENV STATE_FILE=/app/data/vynr-state.sqlite
ENV ECONOMY_STATE_FILE=/app/data/vynr-economy.sqlite
USER node
EXPOSE 8787
# Liveness only; /health/ready also checks the databases and economy invariants.
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# TRUST_PROXY must be set explicitly in production (1 behind a proxy that appends X-Forwarded-For, else 0).
CMD ["node", "src/index.ts"]
