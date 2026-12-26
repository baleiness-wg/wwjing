FROM node:22-alpine

WORKDIR /app

COPY server-wwjing/package.json server-wwjing/package-lock.json ./server-wwjing/
COPY framework ./framework

RUN npm install --prefix framework/middleware/response --omit=dev \
    && npm install --prefix framework/middleware/error-handler --omit=dev \
    && npm install --prefix framework/integrations/express --omit=dev \
    && npm cache clean --force
RUN cd server-wwjing && npm install --omit=dev && npm cache clean --force

COPY server-wwjing ./server-wwjing

WORKDIR /app/server-wwjing
ENV NODE_ENV=production \
    PORT=3008

EXPOSE 3008
USER node
CMD ["node", "main.js"]
