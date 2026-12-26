const express = require('express')
const responseMiddleware = require('@wwj/middleware-response')
const errorHandlerMiddleware = require('@wwj/middleware-error-handler')
const defaultErrcode = require('@wwj/errcode')

function createApp({ errcode = defaultErrcode, response, setupRoutes, json = true } = {}) {
  const app = express()

  if (json) {
    app.use(express.json())
  }

  app.use(responseMiddleware({ errcode, response }))

  if (typeof setupRoutes === 'function') {
    setupRoutes(app)
  }

  app.use((req, res) => {
    return res.status(404).fail({
      ...(errcode ? { errorCode: 'NOT_FOUND' } : {}),
      msg: '接口不存在'
    })
  })

  app.use(errorHandlerMiddleware({ errcode }))

  return app
}

module.exports = {
  createApp
}
