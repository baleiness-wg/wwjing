FROM node:22-alpine

WORKDIR /app

COPY --chown=node:node server-node/package.json server-node/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --chown=node:node server-node/server.js ./
COPY --chown=node:node server-node/src ./src

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000

EXPOSE 3000

USER node

CMD ["node", "server.js"]
