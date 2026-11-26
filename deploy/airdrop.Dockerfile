# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends util-linux ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node vendor ./vendor
RUN npm ci --omit=dev --strict-ssl=true --ignore-scripts --min-release-age=7
COPY --chown=node:node lib ./lib
COPY --chown=node:node releases ./releases
COPY --chown=node:node scripts ./scripts
RUN mkdir -p /data && chown node:node /data
COPY --chmod=755 deploy/airdrop-entrypoint.sh /usr/local/bin/enigma-airdrop-entrypoint
ENV ENIGMA_AIRDROP_DATA_DIR=/data
ENTRYPOINT ["enigma-airdrop-entrypoint"]
CMD ["sh", "-c", "if [ \"$ENIGMA_AIRDROP_ENABLED\" != true ]; then echo \"Delivery disabled; add the reviewed settings before activation.\"; exec sleep infinity; fi; exec node scripts/start-airdrop.mjs"]
