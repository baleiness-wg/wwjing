const errcode = require('./index');

module.exports = (req, res, next) => {
  res.errcode = errcode;

  res.apiResponse = (code, msg, msgdata = {}, data = {}) => {
    return res.json(errcode.response(code, msg, msgdata, data));
  };

  res.success = (data = {}, msg, msgdata = {}) => {
    return res.apiResponse('SUCCESS', msg, msgdata, data);
  };

  res.fail = (code, msg, msgdata = {}, data = {}) => {
    return res.apiResponse(code, msg, msgdata, data);
  };

  next();
};
