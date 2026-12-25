class BusinessError extends Error {
  constructor(businessCode, msgdata = {}, msg) {
    super(msg)
    this.name = 'BusinessError'
    this.businessCode = businessCode
    this.msgdata = msgdata
  }
}

module.exports = {
  BusinessError
}
