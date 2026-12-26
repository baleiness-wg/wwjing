function createAuthMiddleware({
  authenticate,
  authServiceUrl = process.env.AUTH_SERVICE_URL,
  fetchImpl = global.fetch,
  createError = createDefaultError
} = {}) {
  if (!authenticate && !authServiceUrl) {
    throw new TypeError('createAuthMiddleware requires authenticate or authServiceUrl')
  }

  if (!authenticate) {
    authenticate = createRemoteAuthenticate(authServiceUrl, fetchImpl, createError)
  }

  if (typeof authenticate !== 'function') {
    throw new TypeError('createAuthMiddleware requires an authenticate function')
  }

  return async (req, res, next) => {
    const authHeader = req.headers.authorization

    if (!authHeader) {
      return next(createError({
        type: 'AUTH_HEADER_MISSING',
        message: '缺少 Authorization 请求头'
      }))
    }

    if (!authHeader.startsWith('Bearer ')) {
      return next(createError({
        type: 'AUTH_FORMAT_INVALID',
        message: 'Authorization 格式必须为 Bearer <token>'
      }))
    }

    const token = authHeader.slice('Bearer '.length).trim()
    if (!token) {
      return next(createError({
        type: 'AUTH_TOKEN_MISSING',
        message: '缺少 Token'
      }))
    }

    try {
      req.user = await authenticate(token, req)
      return next()
    } catch (err) {
      return next(err)
    }
  }
}

function createRemoteAuthenticate(authServiceUrl, fetchImpl, createError) {
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('createAuthMiddleware requires a fetch implementation')
  }

  return async token => {
    const response = await fetchImpl(
      `${authServiceUrl.replace(/\/$/, '')}/api/internal/auth/introspect`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    )
    const result = await response.json()

    if (!response.ok || result.code !== 0) {
      throw createError({
        type: result.errorCode || 'AUTH_TOKEN_INVALID',
        message: result.msg || 'Token 无效或已过期'
      })
    }

    return result.data
  }
}

function createDefaultError({ type, message }) {
  const error = new Error(message)
  Object.defineProperty(error, 'errorCode', {
    value: type,
    enumerable: false
  })
  return error
}

module.exports = {
  createAuthMiddleware
}
