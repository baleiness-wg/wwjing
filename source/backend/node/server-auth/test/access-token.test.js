const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const userMapper = require('../src/auth/mapper/user.mapper.js')
const sessionMapper = require('../src/auth/mapper/session.mapper.js')
const userService = require('../src/auth/service/user.service.js')

test('登录签发无 exp 的令牌，仍校验和撤销会话', async (t) => {
  const oldSecret = process.env.JWT_SECRET
  const oldExpiresIn = process.env.JWT_EXPIRES_IN
  const originalFindUser = userMapper.authUserFindByUsername
  const originalCreate = sessionMapper.authSessionCreate
  const originalFindSession = sessionMapper.authSessionFindActiveById
  t.after(() => {
    if (oldSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = oldSecret
    if (oldExpiresIn === undefined) delete process.env.JWT_EXPIRES_IN
    else process.env.JWT_EXPIRES_IN = oldExpiresIn
    userMapper.authUserFindByUsername = originalFindUser
    sessionMapper.authSessionCreate = originalCreate
    sessionMapper.authSessionFindActiveById = originalFindSession
  })

  process.env.JWT_SECRET = 'test-secret'
  process.env.JWT_EXPIRES_IN = '15m'
  const passwordHash = await bcrypt.hash('test-password', 4)
  userMapper.authUserFindByUsername = async () => ({ id: 1, username: 'demo', password_hash: passwordHash })
  let session
  sessionMapper.authSessionCreate = async (value) => { session = value }
  sessionMapper.authSessionFindActiveById = async (id) => id === session.id ? { user_id: 1 } : null

  const result = await userService.authLogin('demo', 'test-password')
  const token = result.accessToken.slice('Bearer '.length)
  const claims = jwt.verify(token, process.env.JWT_SECRET)
  assert.equal(claims.exp, undefined)
  assert.equal(claims.sid, session.id)
  assert.ok(session.expiresAt instanceof Date)
  assert.equal((await userService.authAuthenticateAccessToken(token)).sub, '1')

  sessionMapper.authSessionFindActiveById = async () => null
  await assert.rejects(userService.authAuthenticateAccessToken(token), { errorCode: 'AUTH_TOKEN_REVOKED' })
})
