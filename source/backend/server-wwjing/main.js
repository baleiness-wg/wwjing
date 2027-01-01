require('dotenv').config();
const { logger } = require('@wwj/logger')
const port = Number(process.env.PORT) || 3008
const host = process.env.HOST || '0.0.0.0'
const pool = require('./db/index.js')
const http = require('node:http')
const officeAuthRoute = require('./src/office/api/office-auth.routes.js')
const officeCollabRoute = require('./src/office/api/office-collab.routes.js')
const officeRoomsRoute = require('./src/office/api/office-rooms.routes.js')
const bookmarkRoute = require('./src/bookmarks/api/bookmark.routes.js')
const aiRoute = require('./src/bookmarks/api/ai.routes.js')
const transferRoute = require('./src/transfer/api/transfer.routes.js')
const { attachOfficeWebSocket } = require('./src/office/api/office-ws.js')
const { scheduleCoverRefresh } = require('./src/bookmarks/service/cover-refresh.service.js')
const { initializeRoomStorage } = require('./src/office/service/room-manager.js')
const { createRoomRepository } = require('./src/office/mapper/room-repository.js')
const { createApp } = require('@wwj/express-integration')

const app = createApp({
    logger,
    setupRoutes(expressApp) {
        expressApp.use('/api/office', officeAuthRoute)
        expressApp.use('/api/office', officeCollabRoute)
        expressApp.use('/api/office/rooms', officeRoomsRoute)
        expressApp.use('/api/bookmarks', bookmarkRoute)
        expressApp.use('/api/ai', aiRoute)
        expressApp.use('/api/transfer', transferRoute)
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

const server = http.createServer(app)
attachOfficeWebSocket(server)

initializeRoomStorage(createRoomRepository(pool)).then(() => {
    server.listen(port, host, function () {
        logger.info('api server running')
        scheduleCoverRefresh()
    })
}).catch(err => {
    logger.error({ err }, '房间数据库加载失败，服务未启动')
    pool.end().finally(() => { process.exitCode = 1 })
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
