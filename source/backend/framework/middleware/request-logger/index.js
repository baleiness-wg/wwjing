const { randomUUID } = require('node:crypto')
const pinoHttp = require('pino-http')

const HEALTH_PATHS = new Set(['/api/health', '/api/health/'])

function requestIdOf(req) {
  const header = req.headers['x-request-id']
  const value = Array.isArray(header) ? header[0] : header
  return value && String(value).trim() ? String(value).trim() : randomUUID()
}

function createRequestLogger(logger, options = {}) {
  if (!logger || typeof logger.child !== 'function') {
    throw new TypeError('createRequestLogger requires a pino logger')
  }

  return pinoHttp({
    logger,
    genReqId(req, res) {
      const reqId = requestIdOf(req)
      res.setHeader('x-request-id', reqId)
      return reqId
    },
    serializers: {
      // 只保留定位请求所需的字段，避免把 headers、cookie、请求体写进日志。
      req(req) {
        return { id: req.id, method: req.method, url: req.url }
      },
      res(res) {
        return { statusCode: res.statusCode }
      }
    },
    customLogLevel(req, res, err) {
      if (err || res.statusCode >= 500) return 'error'
      if (res.statusCode >= 400) return 'warn'
      return 'info'
    },
    customSuccessMessage(req, res) {
      return `${req.method} ${req.url} ${res.statusCode}`
    },
    customErrorMessage(req, res, err) {
      return `${req.method} ${req.url} ${res.statusCode} ${err?.message || 'request failed'}`
    },
    autoLogging: {
      ignore(req) {
        const path = String(req.url || '').split('?')[0]
        return HEALTH_PATHS.has(path)
      }
    },
    ...options
  })
}

module.exports = { createRequestLogger }
