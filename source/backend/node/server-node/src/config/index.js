require("dotenv").config();

module.exports = {
  host: process.env.HOST || "0.0.0.0",
  port: Number(process.env.PORT) || 3000,
  jwtSecretKey: process.env.JWT_SECRET_KEY || "wwjing-development-secret",
  ai: {
    apiKey: process.env.AI_API_KEY || "",
    baseUrl: process.env.AI_BASE_URL || "",
    model: process.env.AI_MODEL || "",
    timeoutMs: Number(process.env.AI_TIMEOUT_MS) || 30000
  },
  oss: {
    region: process.env.OSS_REGION || "",
    bucket: process.env.OSS_BUCKET || "",
    endpoint: process.env.OSS_ENDPOINT || "",
    accessKeyId: process.env.OSS_ACCESS_KEY_ID || "",
    accessKeySecret: process.env.OSS_ACCESS_KEY_SECRET || "",
    publicBaseUrl: process.env.OSS_PUBLIC_BASE_URL || "",
    signedUrlExpires: Number(process.env.OSS_SIGNED_URL_EXPIRES) || 900
  },
  wechat: {
    appId: process.env.WX_MINIPROGRAM_APPID || "",
    appSecret: process.env.WX_MINIPROGRAM_SECRET || "",
    templateId: process.env.WX_OFFICE_SUBSCRIBE_TEMPLATE_ID || "",
    fields: {
      source: process.env.WX_OFFICE_FIELD_SOURCE || "thing1",
      room: process.env.WX_OFFICE_FIELD_ROOM || "thing7",
      author: process.env.WX_OFFICE_FIELD_AUTHOR || "thing12",
      content: process.env.WX_OFFICE_FIELD_CONTENT || "thing10",
      time: process.env.WX_OFFICE_FIELD_TIME || "time6"
    }
  },
  database: {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME || "postgres",
    user: process.env.DB_USER || "postgres",
    password: process.env.DB_PASSWORD || "123456"
  }
};
