const jwt = require("jsonwebtoken");
const sessionMapper = require('#auth/mapper/session.mapper.js');

const auth = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
        return res.fail('AUTH_HEADER_MISSING', '缺少 Authorization 请求头');
    }

    if (!authHeader.startsWith('Bearer ')) {
        return res.fail('AUTH_FORMAT_INVALID', 'Authorization 格式必须为 Bearer <token>');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
        return res.fail('AUTH_TOKEN_MISSING', '缺少 Token');
    }

    try {
        let decoded;

        try {
            decoded = jwt.verify(token, process.env.JWT_SECRET);
        } catch (err) {
            return res.fail('AUTH_TOKEN_INVALID', 'Token 无效或已过期');
        }

        if (!decoded.sub || !decoded.sid) {
            return res.fail('AUTH_TOKEN_INVALID', 'Token 无效或已过期');
        }

        const session = await sessionMapper.authSessionFindActiveById(decoded.sid);
        if (!session || String(session.user_id) !== String(decoded.sub)) {
            return res.fail('AUTH_TOKEN_REVOKED', 'Token 已失效');
        }

        req.user = decoded;
        next();
    } catch (err) {
        console.error(err);
        return res.fail('DB_QUERY_ERROR', undefined, { className: 'session' });
    }
};


module.exports = auth
