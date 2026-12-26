const defaultResponse = require('@wwj/com.response')

module.exports = ({ errcode, response = defaultResponse } = {}) => (req, res, next) => {
  res.apiResponse = (errorCode, options = {}) => {
    const protocolCode = errorCode === 'SUCCESS' ? 0 : 1
    const errcodeResponse = errcode
      ? errcode.response(errorCode, options.msg, options.msgData)
      : null

    if (errcodeResponse) {
      res.statusCode = errcodeResponse.httpStatus
    }

    return res.json(response.createResponse({
      code: protocolCode,
      errorCode: errcodeResponse?.errorCode,
      data: options.data,
      msg: errcodeResponse?.msg || options.msg
    }))
  }

  res.success = ({ data = {}, msg, msgData = {} } = {}) => {
    res.statusCode = 200
    const errcodeResponse = errcode?.response('SUCCESS', msg, msgData)

    return res.json(response.success({
      data,
      msg: errcodeResponse?.msg || msg
    }))
  }

  res.fail = ({ errorCode, msg, msgData = {}, data = {} } = {}) => {
    const resolvedErrorCode = errcode && errorCode && errcode.hasCode(errorCode)
      ? errorCode
      : undefined
    const errcodeResponse = errcode
      ? errcode.response(resolvedErrorCode || 'SYSTEM_UNKNOWN_ERROR', msg, msgData)
      : null

    if (errcodeResponse) {
      res.statusCode = errcodeResponse.httpStatus
    }

    return res.json(response.failure({
      errorCode: errcodeResponse?.errorCode,
      data,
      msg: resolvedErrorCode ? errcodeResponse.msg : (msg || errcodeResponse?.msg)
    }))
  }

  next()
}
