const dns = require("node:dns");

// Some production hosts resolve Agnes through IPv6 but do not have a working IPv6 route.
dns.setDefaultResultOrder("ipv4first");

const http = require("node:http");
const app = require("./src/app");
const { attachOfficeWebSocket } = require("./src/office/office-ws");
const config = require("./src/config");
const logger = require("./src/logger");
const { scheduleCoverRefresh } = require("./src/services/cover-refresh.service");
const path = require("node:path");
const { initializeRoomStorage } = require("./src/office/room-manager");
const { createRoomRepository } = require("./src/office/room-repository");
const pool = require("./src/db");

const server = http.createServer(app);
attachOfficeWebSocket(server);
async function start() {
  await initializeRoomStorage(createRoomRepository(pool), process.env.OFFICE_DATA_DIR || path.join(__dirname, "data", "office"));
  server.listen(config.port, config.host, () => {
    logger.info({ host: config.host, port: config.port, address: `http://${config.host}:${config.port}` }, "server started");
    scheduleCoverRefresh();
  });
}
start().catch((error) => { logger.error({ err: error }, "房间数据库加载失败，服务未启动"); pool.end().finally(() => { process.exitCode = 1; }); });
