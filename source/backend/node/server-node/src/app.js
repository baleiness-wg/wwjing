const express = require("express");
const cors = require("cors");
const crypto = require("node:crypto");
const pinoHttp = require("pino-http");
const apiRoutes = require("./routes");
const notFound = require("./middlewares/not-found");
const errorHandler = require("./middlewares/error-handler");
const logger = require("./logger");

const app = express();

app.use(pinoHttp({
  logger,
  genReqId(req, res) {
    const requestId = req.headers["x-request-id"] || crypto.randomUUID();
    res.setHeader("x-request-id", requestId);
    return requestId;
  },
  serializers: {
    req(req) {
      return {
        id: req.id,
        method: req.method,
        url: new URL(req.url, "http://localhost").pathname
      };
    },
    res(res) {
      return { statusCode: res.statusCode };
    }
  }
}));

app.use(
  cors({
    origin: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);
// AI 请求会携带当前收藏上下文；业务层还会继续限制并截断上下文长度。
app.use(express.json({ limit: "512kb" }));

app.use("/api", apiRoutes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
