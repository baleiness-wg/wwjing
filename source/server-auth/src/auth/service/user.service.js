const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const crypto = require('crypto')
const userMapper = require('#auth/mapper/user.mapper.js')
const sessionMapper = require('#auth/mapper/session.mapper.js')
const { BusinessError } = require('#framework/error.js')

const refreshTokenTtlMs = Number(process.env.REFRESH_TOKEN_TTL_MS) || 30 * 24 * 60 * 60 * 1000

function authCreateRefreshToken() {
  return crypto.randomBytes(32).toString('hex')
}

function authHashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

function authIssueAccessToken(user, sessionId) {
  return jwt.sign(
    {
      sub: String(user.id),
      sid: sessionId,
      username: user.username
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '15m' }
  )
}

async function authCreateSession(user, metadata = {}) {
  const refreshToken = authCreateRefreshToken()
  const sessionId = crypto.randomUUID()
  const expiresAt = new Date(Date.now() + refreshTokenTtlMs)

  await sessionMapper.authSessionCreate({
    id: sessionId,
    userId: user.id,
    refreshTokenHash: hashToken(refreshToken),
    deviceName: metadata.deviceName || null,
    userAgent: metadata.userAgent || null,
    ipAddress: metadata.ipAddress || null,
    expiresAt
  })

  return {
    accessToken: `Bearer ${authIssueAccessToken(user, sessionId)}`,
    refreshToken
  }
}

async function authRegister(username, password) {
  const passwordHash = await bcrypt.hash(password, 10)

  try {
    const result = await userMapper.authUserCreate(username, passwordHash)
    return result.rows[0]
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'wj_auth_users_username_key') {
      throw new BusinessError('AUTH_USERNAME_EXISTS')
    }
    throw err
  }
}

async function authLogin(username, password, metadata = {}) {
  const user = await userMapper.authUserFindByUsername(username)

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new BusinessError('AUTH_CREDENTIALS_INVALID')
  }

  const session = await authCreateSession(user, metadata)

  return {
    user: {
      id: user.id,
      username: user.username
    },
    accessToken: session.accessToken,
    refreshToken: session.refreshToken
  }
}

async function authRefresh(refreshToken, metadata = {}) {
  const session = await sessionMapper.authSessionFindActiveByRefreshTokenHash(
    authHashToken(refreshToken)
  )

  if (!session) {
    throw new BusinessError('AUTH_REFRESH_TOKEN_INVALID')
  }

  const user = await userMapper.authUserFindById(session.user_id)
  const nextRefreshToken = authCreateRefreshToken()
  const nextSessionId = crypto.randomUUID()

  await sessionMapper.authSessionRotate(session.id, {
    id: nextSessionId,
    userId: session.user_id,
    refreshTokenHash: authHashToken(nextRefreshToken),
    deviceName: metadata.deviceName || session.device_name,
    userAgent: metadata.userAgent || session.user_agent,
    ipAddress: metadata.ipAddress || session.ip_address,
    expiresAt: new Date(Date.now() + refreshTokenTtlMs)
  })

  return {
    user: { id: user.id, username: user.username },
    accessToken: `Bearer ${authIssueAccessToken(user, nextSessionId)}`,
    refreshToken: nextRefreshToken
  }
}

async function authChangePassword(userId, oldPassword, newPassword) {
  const user = await userMapper.authUserFindById(userId)

  if (!user) {
    throw new BusinessError('AUTH_TOKEN_INVALID')
  }

  if (!(await bcrypt.compare(oldPassword, user.password_hash))) {
    throw new BusinessError('AUTH_PASSWORD_INVALID')
  }

  const result = await userMapper.authUserUpdatePassword(
    userId,
    await bcrypt.hash(newPassword, 10)
  )

  if (result.rowCount === 0) {
    throw new BusinessError('AUTH_PASSWORD_UPDATE_FAILED')
  }

  await sessionMapper.authSessionRevokeAllByUserId(userId)
}

async function authLogout(userId, sessionId) {
  await sessionMapper.authSessionRevokeById(sessionId, userId)
}

async function authLogoutAll(userId) {
  await sessionMapper.authSessionRevokeAllByUserId(userId)
}

module.exports = {
  authRegister,
  authLogin,
  authRefresh,
  authChangePassword,
  authLogout,
  authLogoutAll
}
