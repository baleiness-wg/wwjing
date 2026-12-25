const express = require('express')
const auth = require('#middleware/auth.js')
const userService = require('#auth/service/user.service.js')

const router = express.Router()

router.post('/register', async (req, res) => {
  const { username, password } = req.body || {}

  if (!username || !password) {
    return res.fail('PARAMS_INVALID', '请求参数错误')
  }

  try {
    await userService.authRegister(username, password)
    res.success({}, 'register OK')
  } catch (err) {
    if (err.businessCode) {
      return res.fail(err.businessCode, err.message, err.msgdata)
    }

    console.error(err)
    return res.fail('AUTH_REGISTER_FAILED', '注册失败')
  }
})

router.post('/login', async (req, res) => {
  const { username, password } = req.body || {}

  if (!username || !password) {
    return res.fail('PARAMS_INVALID', '请求参数错误')
  }

  try {
    const result = await userService.authLogin(username, password, {
      deviceName: req.body.deviceName,
      userAgent: req.get('user-agent'),
      ipAddress: req.ip
    })
    res.success(result, 'login OK')
  } catch (err) {
    if (err.businessCode) {
      return res.fail(err.businessCode, err.message, err.msgdata)
    }

    console.error(err)
    return res.fail('DB_QUERY_ERROR', undefined, { className: 'user' })
  }
})

router.post('/refresh', async (req, res) => {
  const { refreshToken } = req.body || {}

  if (!refreshToken) {
    return res.fail('PARAMS_INVALID', '请求参数错误')
  }

  try {
    const result = await userService.authRefresh(refreshToken, {
      deviceName: req.body.deviceName,
      userAgent: req.get('user-agent'),
      ipAddress: req.ip
    })
    res.success(result, 'Token 刷新成功')
  } catch (err) {
    if (err.businessCode) {
      return res.fail(err.businessCode, err.message, err.msgdata)
    }

    console.error(err)
    return res.fail('DB_QUERY_ERROR', undefined, { className: 'session' })
  }
})

router.post('/password', auth, async (req, res) => {
  const { oldPassword, newPassword, confirmPassword } = req.body || {}

  if (!oldPassword || !newPassword || !confirmPassword) {
    return res.fail('PARAMS_INVALID', '请求参数错误')
  }

  if (newPassword !== confirmPassword) {
    return res.fail('PARAMS_INVALID', '请求参数错误')
  }

  try {
    await userService.authChangePassword(req.user.sub, oldPassword, newPassword)
    res.success({}, '密码更新成功')
  } catch (err) {
    if (err.businessCode) {
      return res.fail(err.businessCode, err.message, err.msgdata)
    }

    console.error(err)
    return res.fail('DB_QUERY_ERROR', undefined, { className: 'user' })
  }
})

router.post('/logout', auth, async (req, res) => {
  try {
    await userService.authLogout(req.user.sub, req.user.sid)
    res.success({}, '退出登录成功')
  } catch (err) {
    console.error(err)
    return res.fail('DB_QUERY_ERROR', undefined, { className: 'user' })
  }
})

router.post('/logout-all', auth, async (req, res) => {
  try {
    await userService.authLogoutAll(req.user.sub)
    res.success({}, '已退出所有设备')
  } catch (err) {
    console.error(err)
    return res.fail('DB_QUERY_ERROR', undefined, { className: 'session' })
  }
})

module.exports = router
