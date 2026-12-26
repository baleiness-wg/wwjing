FROM node:22-alpine

WORKDIR /app

COPY server-auth/package.json server-auth/package-lock.json ./server-auth/
COPY framework ./framework

RUN npm install --prefix framework/middleware/response --omit=dev \
    && npm install --prefix framework/middleware/error-handler --omit=dev \
    && npm install --prefix framework/integrations/express --omit=dev \
    && npm cache clean --force
RUN cd server-auth && npm install --omit=dev && npm cache clean --force

COPY server-auth ./server-auth

WORKDIR /app/server-auth
ENV NODE_ENV=production \
    PORT=3007

EXPOSE 3007
USER node
CMD ["node", "main.js"]
