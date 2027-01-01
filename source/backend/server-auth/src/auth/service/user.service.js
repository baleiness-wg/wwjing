const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const crypto = require('crypto')
const userMapper = require('../mapper/user.mapper.js')
const sessionMapper = require('../mapper/session.mapper.js')
const { BusinessError } = require('@wwj/errcode')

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
    process.env.JWT_SECRET
  )
}

async function authCreateSession(user, metadata = {}) {
  const refreshToken = authCreateRefreshToken()
  const sessionId = crypto.randomUUID()
  const expiresAt = new Date(Date.now() + refreshTokenTtlMs)

  await sessionMapper.authSessionCreate({
    id: sessionId,
    userId: user.id,
    refreshTokenHash: authHashToken(refreshToken),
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
    if (err.code === '23505' && err.constraint === 'wj_auth_user_username_key') {
      throw new BusinessError({
        errorCode: 'AUTH_USERNAME_EXISTS',
        msg: '用户名已存在'
      })
    }
    throw err
  }
}

async function authLogin(username, password, metadata = {}) {
  const user = await userMapper.authUserFindByUsername(username)

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new BusinessError({
      errorCode: 'AUTH_CREDENTIALS_INVALID',
      msg: '用户名或密码错误'
    })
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

async function authAuthenticateAccessToken(token) {
  let decoded

  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET)
  } catch (err) {
    throw new BusinessError({
      errorCode: 'AUTH_TOKEN_INVALID',
      msg: 'Token 无效或已过期'
    })
  }

  if (!decoded.sub || !decoded.sid) {
    throw new BusinessError({
      errorCode: 'AUTH_TOKEN_INVALID',
      msg: 'Token 无效或已过期'
    })
  }

  const session = await sessionMapper.authSessionFindActiveById(decoded.sid)
  if (!session || String(session.user_id) !== String(decoded.sub)) {
    throw new BusinessError({
      errorCode: 'AUTH_TOKEN_REVOKED',
      msg: 'Token 已失效'
    })
  }

  return decoded
}

async function authRefresh(refreshToken, metadata = {}) {
  const session = await sessionMapper.authSessionFindActiveByRefreshTokenHash(
    authHashToken(refreshToken)
  )

  if (!session) {
    throw new BusinessError({
      errorCode: 'AUTH_REFRESH_TOKEN_INVALID',
      msg: 'Refresh Token 已失效'
    })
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
    throw new BusinessError({
      errorCode: 'AUTH_TOKEN_INVALID',
      msg: 'Token 无效或已过期'
    })
  }

  if (!(await bcrypt.compare(oldPassword, user.password_hash))) {
    throw new BusinessError({
      errorCode: 'AUTH_PASSWORD_INVALID',
      msg: '密码错误'
    })
  }

  const result = await userMapper.authUserUpdatePassword(
    userId,
    await bcrypt.hash(newPassword, 10)
  )

  if (result.rowCount === 0) {
    throw new BusinessError({
      errorCode: 'AUTH_PASSWORD_UPDATE_FAILED',
      msg: '密码更新失败'
    })
  }

  await sessionMapper.authSessionRevokeAllByUserId(userId)
}

async function authLogout(userId, sessionId) {
  await sessionMapper.authSessionRevokeById(sessionId, userId)
}

function toProfile(user) {
  return {
    id: user.id,
    username: user.username,
    profileDescription: user.profile_description || ''
  }
}

async function authGetProfile(userId) {
  const user = await userMapper.authUserFindById(userId)

  if (!user) {
    throw new BusinessError({
      errorCode: 'AUTH_USER_NOT_FOUND',
      msg: '用户不存在'
    })
  }

  return toProfile(user)
}

async function authUpdateProfile(userId, description) {
  // 只接受字符串，去首尾空白并限制 4000 字符；其他类型按空串处理
  const normalized = typeof description === 'string' ? description.trim().slice(0, 4000) : ''
  const user = await userMapper.authUserUpdateProfileDescription(userId, normalized)

  if (!user) {
    throw new BusinessError({
      errorCode: 'AUTH_USER_NOT_FOUND',
      msg: '用户不存在'
    })
  }

  return {
    id: user.id,
    username: user.username,
    profileDescription: user.profileDescription
  }
}

async function authLogoutAll(userId) {
  await sessionMapper.authSessionRevokeAllByUserId(userId)
}

module.exports = {
  authRegister,
  authLogin,
  authAuthenticateAccessToken,
  authRefresh,
  authChangePassword,
  authLogout,
  authLogoutAll,
  authGetProfile,
  authUpdateProfile
}
