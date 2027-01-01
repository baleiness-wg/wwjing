module.exports = ({ errcode, logger } = {}) => (err, req, res, next) => {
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

  const log = req.log || logger
  if (log && typeof log.error === 'function') {
    // 由请求日志中间件在响应结束时统一记录，带上 reqId 和真实堆栈，避免重复写两条 500 日志。
    res.err = err
  } else {
    console.error(err)
  }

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
