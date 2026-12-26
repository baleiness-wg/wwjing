module.exports = ({ errcode } = {}) => (err, req, res, next) => {
  if (res.headersSent) {
    return next(err)
  }

  if (err && err.errorCode) {
    if (errcode) {
      res.statusCode = err.httpStatus || errcode.response(
        err.errorCode,
        err.message,
        err.msgData
      ).httpStatus
    }

    return res.fail({
      ...(errcode ? { errorCode: err.errorCode } : {}),
      msgData: err.msgData,
      msg: err.message,
      data: err.data
    })
  }

  console.error(err)

  if (errcode) {
    const systemError = errcode.response('SYSTEM_UNKNOWN_ERROR')
    res.statusCode = systemError.httpStatus
  } else {
    res.statusCode = 500
  }

  return res.fail({
    ...(errcode ? { errorCode: 'SYSTEM_UNKNOWN_ERROR' } : {}),
    msg: errcode ? errcode.response('SYSTEM_UNKNOWN_ERROR').msg : '请求处理失败'
  })
}
