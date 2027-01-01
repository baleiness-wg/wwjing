const express = require('express')
const userService = require('../service/user.service.js')
const { BusinessError } = require('@wwj/errcode')
const { createAuthMiddleware } = require('@wwj/middleware-auth')
const { logger } = require('@wwj/logger')

const auth = createAuthMiddleware({
  authenticate: token => userService.authAuthenticateAccessToken(token),
  createError: ({ type, message }) => new BusinessError({
    errorCode: type,
    msg: message
  })
})

const router = express.Router()

router.post('/register', async (req, res, next) => {
  const { username, password } = req.body || {}

  if (!username || !password) {
    return res.fail({ errorCode: 'PARAMS_INVALID', msg: '请求参数错误' })
  }

  try {
    await userService.authRegister(username, password)
    res.success({ data: {}, msg: 'register OK' })
  } catch (err) {
    return next(err)
  }
})

router.post('/login', async (req, res, next) => {
  const { username, password } = req.body || {}

  if (!username || !password) {
    return res.fail({ errorCode: 'PARAMS_INVALID', msg: '请求参数错误' })
  }
  logger.info(`Login attempt for username: ${username}`)
  try {
    const result = await userService.authLogin(username, password, {
      deviceName: req.body.deviceName,
      userAgent: req.get('user-agent'),
      ipAddress: req.ip
    })
    res.success({ data: result, msg: 'login OK' })
  } catch (err) {
    return next(err)
  }
})

router.post('/refresh', async (req, res, next) => {
  const { refreshToken } = req.body || {}

  if (!refreshToken) {
    return res.fail({ errorCode: 'PARAMS_INVALID', msg: '请求参数错误' })
  }

  try {
    const result = await userService.authRefresh(refreshToken, {
      deviceName: req.body.deviceName,
      userAgent: req.get('user-agent'),
      ipAddress: req.ip
    })
    res.success({ data: result, msg: 'Token 刷新成功' })
  } catch (err) {
    return next(err)
  }
})

router.post('/password', auth, async (req, res, next) => {
  const { oldPassword, newPassword, confirmPassword } = req.body || {}

  if (!oldPassword || !newPassword || !confirmPassword) {
    return res.fail({ errorCode: 'PARAMS_INVALID', msg: '请求参数错误' })
  }

  if (newPassword !== confirmPassword) {
    return res.fail({ errorCode: 'PARAMS_INVALID', msg: '请求参数错误' })
  }

  try {
    await userService.authChangePassword(req.user.sub, oldPassword, newPassword)
    res.success({ data: {}, msg: '密码更新成功' })
  } catch (err) {
    return next(err)
  }
})

router.get('/user-profile', auth, async (req, res, next) => {
  try {
    const user = await userService.authGetProfile(req.user.sub)
    res.success({ data: { user }, msg: '操作成功' })
  } catch (err) {
    return next(err)
  }
})

router.patch('/user-profile', auth, async (req, res, next) => {
  try {
    const user = await userService.authUpdateProfile(req.user.sub, req.body && req.body.description)
    res.success({ data: { user }, msg: '个人简介已更新' })
  } catch (err) {
    return next(err)
  }
})

router.post('/logout', auth, async (req, res, next) => {
  try {
    await userService.authLogout(req.user.sub, req.user.sid)
    res.success({ data: {}, msg: '退出登录成功' })
  } catch (err) {
    return next(err)
  }
})

router.post('/logout-all', auth, async (req, res, next) => {
  try {
    await userService.authLogoutAll(req.user.sub)
    res.success({ data: {}, msg: '已退出所有设备' })
  } catch (err) {
    return next(err)
  }
})

module.exports = router
