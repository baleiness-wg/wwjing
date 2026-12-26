FROM node:22-alpine

WORKDIR /app

COPY server-wwjing/package.json server-wwjing/package-lock.json ./server-wwjing/
COPY framework ./framework

RUN cd server-wwjing && npm install --omit=dev && npm cache clean --force

COPY server-wwjing ./server-wwjing

WORKDIR /app/server-wwjing
ENV NODE_ENV=production \
    PORT=3008

EXPOSE 3008
USER node
CMD ["node", "main.js"]
