const { verifyGuest } = require("../office/guest-service");

module.exports = [
  async (req, res, next) => {
    try {
      req.auth = await verifyGuest(req.headers["x-office-guest-id"], req.headers["x-office-guest-credential"]);
      if (!req.auth) return res.status(401).json({ message: "游客身份无效，请恢复原有凭证" });
      next();
    } catch (error) { next(error); }
  }
];
