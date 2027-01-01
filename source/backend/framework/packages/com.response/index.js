const defaultMessages = {
  success: '操作成功',
  failure: '请求处理失败'
}

function createGenResponse({ messages = {} } = {}) {
  const responseMessages = { ...defaultMessages, ...messages }

  function createResponse({ code, errorCode, data = {}, msg } = {}) {
    const response = {
      code,
      data,
      msg: msg || (code === 0 ? responseMessages.success : responseMessages.failure)
    }

    if (errorCode) {
      response.errorCode = errorCode
    }

    return response
  }

  return {
    createResponse,
    success(options = {}) {
      return createResponse({ code: 0, ...options })
    },
    failure(options = {}) {
      return createResponse({ code: 1, ...options })
    }
  }
}

module.exports = Object.assign(createGenResponse(), { createGenResponse })
