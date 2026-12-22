# Crowd Controll for a team. Build: docker compose build. Everything it keeps is in /data.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN ELECTRON_SKIP_BINARY_DOWNLOAD=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git openssh-client ripgrep tini \
  && rm -rf /var/lib/apt/lists/*
# Agents that run on the server itself. Leave this out when everyone uses their own computer:
#   docker compose build --build-arg AGENTS=""
ARG AGENTS="@anthropic-ai/claude-code @openai/codex"
RUN [ -z "$AGENTS" ] || (npm install -g --no-audit --no-fund $AGENTS && rm -rf /root/.npm)
WORKDIR /app
COPY --from=build /app/.next/standalone ./
RUN mkdir -p /data /link && chown node:node /data /link
USER node
# The logins of agents live in the home folder, so it is part of what is kept.
ENV NODE_ENV=production HOME=/data CROWD_HOME=/data/crowd PORT=4310
VOLUME /data
EXPOSE 4310
HEALTHCHECK --start-period=20s CMD curl -fs http://127.0.0.1:4310/api/health || exit 1
ENTRYPOINT ["tini", "--"]
CMD ["node", "scripts/start.mjs", "--team"]
