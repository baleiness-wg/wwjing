require('dotenv').config();
const { logger } = require('@wwj/logger')
const http = require('node:http')
const port = process.env.PORT
const host = process.env.HOST || '0.0.0.0'
const pool = require('./db/index.js')
const userRoute = require('./src/auth/api/user.js')
const internalAuthRoute = require('./src/auth/api/internal.js')
const { createApp } = require('@wwj/express-integration')

const app = createApp({
    logger,
    setupRoutes(expressApp) {
        expressApp.use('/api/internal/auth', internalAuthRoute)
        expressApp.use('/api', userRoute)
        expressApp.get('/api/health', async (req, res, next) => {
            try {
                await pool.query('SELECT 1')
                res.success({
                    data: { status: 'ok' },
                    msg: '操作成功'
                })
            } catch (err) {
                return next(err)
            }
        })
    }
})

// 不用 app.listen(port, host, cb)：Express 5 会把 cb 同时注册为 error 监听，
// 端口被占用时 cb 仍会执行并打印 "running"，看起来像启动成功又秒退。
const server = http.createServer(app)
server.on('error', (err) => {
    logger.error({ err }, 'api server failed to start')
    process.exitCode = 1
})
server.listen(port, host, function () {
    logger.info('api server running')
})

// 清理机制
async function shutdown(signal) {
    logger.info('shutting down')
    server.close(async () => {
        await pool.end()
        process.exit(0)
    })
}

// SIGINT：通常由终端中的 Ctrl+C 触发，用于手动停止服务。
process.on('SIGINT', () => shutdown('SIGINT'))
// SIGTERM：通常由 Docker、Kubernetes、PM2 或系统服务管理器发送，用于请求服务停止。
process.on('SIGTERM', () => shutdown('SIGTERM'))
