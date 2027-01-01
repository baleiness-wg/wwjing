FROM node:22-alpine

WORKDIR /app

COPY server-auth/package.json server-auth/package-lock.json ./server-auth/
COPY framework ./framework

RUN cd framework/middleware/response && npm install --omit=dev --no-package-lock \
    && cd /app/framework/middleware/error-handler && npm install --omit=dev --no-package-lock \
    && cd /app/framework/integrations/express && npm install --omit=dev --no-package-lock \
    && test -f /app/framework/integrations/express/node_modules/express/index.js \
    && npm cache clean --force
RUN cd server-auth && npm install --omit=dev && npm cache clean --force

COPY server-auth ./server-auth

WORKDIR /app/server-auth
ENV NODE_ENV=production \
    PORT=3007

EXPOSE 3007
USER node
CMD ["node", "main.js"]
