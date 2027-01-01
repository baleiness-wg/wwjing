const express = require('express')
const responseMiddleware = require('@wwj/middleware-response')
const errorHandlerMiddleware = require('@wwj/middleware-error-handler')
const { createRequestLogger } = require('@wwj/middleware-request-logger')
const defaultErrcode = require('@wwj/errcode')

function createApp({ errcode = defaultErrcode, response, setupRoutes, json = true, logger } = {}) {
  const app = express()

  if (logger) {
    app.use(createRequestLogger(logger))
  }

  app.use(responseMiddleware({ errcode, response }))

  if (json) {
    app.use(express.json())
  }

  if (typeof setupRoutes === 'function') {
    setupRoutes(app)
  }

  app.use((req, res) => {
    return res.status(404).fail({
      ...(errcode ? { errorCode: 'NOT_FOUND' } : {}),
      msg: '接口不存在'
    })
  })

  app.use(errorHandlerMiddleware({ errcode, logger }))

  return app
}

module.exports = {
  createApp
}
