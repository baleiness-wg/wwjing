require('dotenv').config();
const port = process.env.PORT
const host = process.env.HOST || '0.0.0.0'
const pool = require('./db/index.js')
const userRoute = require('./src/auth/api/user.js')
const internalAuthRoute = require('./src/auth/api/internal.js')
const { createApp } = require('@wwj/express-integration')

const app = createApp({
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

const server = app.listen(port, host, function () {
    console.log(`api server running at http://${host}:${port}`)
})

// 清理机制
async function shutdown(signal) {
    console.log(`${signal} received, shutting down`)
    server.close(async () => {
        await pool.end()
        process.exit(0)
    })
}

// SIGINT：通常由终端中的 Ctrl+C 触发，用于手动停止服务。
process.on('SIGINT', () => shutdown('SIGINT'))
// SIGTERM：通常由 Docker、Kubernetes、PM2 或系统服务管理器发送，用于请求服务停止。
process.on('SIGTERM', () => shutdown('SIGTERM'))
