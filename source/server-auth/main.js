//导入 express 模块
require('dotenv').config();
const express = require('express')
const pool = require('#db/index.js')
//创建 express的服务器实例
const app = express()
const userRoute = require('#auth/api/user.js')
const errcode = require('#framework/errcode/middleware.js')
app.use(express.json()); // 解析 JSON body
app.use(errcode)


app.use('/api',userRoute)
app.get('/health', async (req, res) => {
    try {
        await pool.query('SELECT 1')
        res.success({ status: 'ok' }, '操作成功')
    } catch (err) {
        res.fail('DB_QUERY_ERROR', undefined, { className: 'health' })
    }
})

const port = Number(process.env.PORT) || 3007
const server = app.listen(port, function () {
    console.log(`api server running at http://127.0.0.1:${port}`)
})

async function shutdown(signal) {
    console.log(`${signal} received, shutting down`)
    server.close(async () => {
        await pool.end()
        process.exit(0)
    })
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
