const { createRateLimiter } = require('../../service/write-limits');

const allowWrite = createRateLimiter({
  limit: 120,
  windowMs: 10000
});

function limitWrites(req, res, next) {
  // 不使用可伪造的游客昵称或转发头作为限流依据。
  if (allowWrite(req.socket.remoteAddress || 'unknown')) return next();

  res.set('Retry-After', '10');
  return res.fail({
    errorCode: 'OFFICE_RATE_LIMITED',
    msg: '操作过于频繁，请稍后重试'
  });
}

module.exports = limitWrites;
