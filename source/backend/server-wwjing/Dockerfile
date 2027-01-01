FROM node:22-alpine

WORKDIR /app

COPY server-wwjing/package.json server-wwjing/package-lock.json ./server-wwjing/
COPY framework ./framework

RUN cd framework/middleware/response && npm install --omit=dev --no-package-lock \
    && cd /app/framework/middleware/error-handler && npm install --omit=dev --no-package-lock \
    && cd /app/framework/integrations/express && npm install --omit=dev --no-package-lock \
    && test -f /app/framework/integrations/express/node_modules/express/index.js \
    && npm cache clean --force
RUN cd server-wwjing && npm install --omit=dev && npm cache clean --force

COPY server-wwjing ./server-wwjing

WORKDIR /app/server-wwjing
ENV NODE_ENV=production \
    PORT=3008

EXPOSE 3008
USER node
CMD ["node", "main.js"]
