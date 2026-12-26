const dns = require("node:dns");

// Some production hosts resolve Agnes through IPv6 but do not have a working IPv6 route.
dns.setDefaultResultOrder("ipv4first");

const app = require("./src/app");
const config = require("./src/config");
const logger = require("./src/logger");
const { scheduleCoverRefresh } = require("./src/services/cover-refresh.service");
const pool = require("./src/db");

async function start() {
  app.listen(config.port, config.host, () => {
    logger.info({ host: config.host, port: config.port, address: `http://${config.host}:${config.port}` }, "server started");
    scheduleCoverRefresh();
  });
}
start().catch((error) => { logger.error({ err: error }, "服务未启动"); pool.end().finally(() => { process.exitCode = 1; }); });
