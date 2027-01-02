FROM node:22-alpine

WORKDIR /app

COPY server-wwjing/package.json server-wwjing/package-lock.json ./server-wwjing/
COPY framework ./framework

RUN cd framework/packages/logger && npm install --omit=dev --no-package-lock \
    && cd /app/framework/middleware/request-logger && npm install --omit=dev --no-package-lock \
    && cd /app/framework/middleware/response && npm install --omit=dev --no-package-lock \
    && cd /app/framework/middleware/error-handler && npm install --omit=dev --no-package-lock \
    && cd /app/framework/integrations/express && npm install --omit=dev --no-package-lock \
    && test -f /app/framework/integrations/express/node_modules/express/index.js \
    && test -d /app/framework/packages/logger/node_modules/pino \
    && test -d /app/framework/middleware/request-logger/node_modules/pino-http \
    && npm cache clean --force
RUN cd server-wwjing && npm install --omit=dev && npm cache clean --force

COPY server-wwjing ./server-wwjing

WORKDIR /app/server-wwjing
ENV NODE_ENV=production \
    PORT=3008 \
    TZ=Asia/Shanghai

EXPOSE 3008
RUN apk add --no-cache tzdata \
    && mkdir -p /app/logs \
    && chown node:node /app/logs
USER node
CMD ["node", "main.js"]
