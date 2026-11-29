const { verifyIdentity } = require("../office/guest-service");

module.exports = [
  async (req, res, next) => {
    try {
      req.auth = await verifyIdentity(req.headers["x-office-guest-id"], req.headers["x-office-guest-credential"], req.headers["x-office-session"]);
      if (!req.auth) return res.status(401).json({ message: "游客身份无效，请恢复原有凭证" });
      next();
    } catch (error) { next(error); }
  }
];
