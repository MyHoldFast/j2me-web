# syntax=docker/dockerfile:1
# 游戏服务端镜像（单进程 + PostgreSQL，大单体部署）
#
# 构建上下文必须是 empire-ol/（见 deploy/docker-compose.yml），因为运行时要：
#   - tools/ + analysis/i18n-zh.json + branding/：动态生成 patch 后的 JAR
#   - server/：协议服务、内容包、静态 GM 页
#
# 原始 JAR 不打进镜像（体积/版权），运行时挂载到 /data/empire-src.jar：
#   EMPIRE_SRC_JAR=/data/empire-src.jar
FROM node:22-alpine AS deps
WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app

RUN addgroup -S empire && adduser -S empire -G empire
COPY --from=deps /app/server/node_modules ./server/node_modules
COPY server ./server
COPY tools ./tools
COPY analysis/i18n-zh.json ./analysis/i18n-zh.json
COPY branding ./branding
COPY deploy ./deploy

RUN mkdir -p /app/server/.data /app/server/.cache /app/server/captures /data \
    && chown -R empire:empire /app /data
USER empire

ENV EMPIRE_BIND_HOST=0.0.0.0 \
    EMPIRE_SERVER_PORT=18790 \
    EMPIRE_SRC_JAR=/data/empire-src.jar \
    EMPIRE_CONTENT_FILE=/app/server/content/world.v2.json \
    EMPIRE_WORLD_SOURCE=content \
    EMPIRE_CAPTURE_REQUESTS=0 \
    EMPIRE_DEBUG_STATE=0

EXPOSE 18790
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:18790/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/src/index.js"]