const express = require('express')
const userService = require('../service/user.service.js')

const router = express.Router()

router.post('/introspect', async (req, res, next) => {
  const authHeader = req.get('authorization')

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.fail({
      errorCode: 'AUTH_HEADER_MISSING',
      msg: '缺少 Authorization 请求头'
    })
  }

  try {
    const user = await userService.authAuthenticateAccessToken(
      authHeader.slice('Bearer '.length).trim()
    )

    return res.success({
      data: { id: user.sub, username: user.username },
      msg: 'Token 有效'
    })
  } catch (err) {
    return next(err)
  }
})

module.exports = router
