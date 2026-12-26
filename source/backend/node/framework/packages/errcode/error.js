class BusinessError extends Error {
  constructor({ errorCode, msg, msgData = {}, data = {}, httpStatus } = {}) {
    super(msg)
    this.name = 'BusinessError'
    Object.defineProperties(this, {
      errorCode: {
        value: errorCode,
        enumerable: false,
        writable: true
      },
      msgData: {
        value: msgData,
        enumerable: false,
        writable: true
      },
      data: {
        value: data,
        enumerable: false,
        writable: true
      },
      httpStatus: {
        value: httpStatus,
        enumerable: false,
        writable: true
      }
    })
  }
}

module.exports = {
  BusinessError
}
