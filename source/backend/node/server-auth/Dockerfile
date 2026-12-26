FROM node:22-alpine

WORKDIR /app

COPY server-auth/package.json server-auth/package-lock.json ./server-auth/
COPY framework ./framework

RUN cd server-auth && npm install --omit=dev && npm cache clean --force

COPY server-auth ./server-auth

WORKDIR /app/server-auth
ENV NODE_ENV=production \
    PORT=3007

EXPOSE 3007
USER node
CMD ["node", "main.js"]
