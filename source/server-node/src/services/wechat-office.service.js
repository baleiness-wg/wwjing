const https = require("node:https");
const config = require("../config");
const pool = require("../db");

let tokenCache = null;

function requestJson(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const requestHeaders = { "Content-Type": "application/json", "User-Agent": "wwjing-office/1.0", ...(options.headers || {}) };
    if (body) requestHeaders["Content-Length"] = Buffer.byteLength(body);
    const request = https.request(url, { ...options, headers: requestHeaders }, (response) => {
      let text = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => { text += chunk; });
      response.on("end", () => {
        let data;
        try { data = JSON.parse(text || "{}"); } catch { return reject(new Error("微信接口返回了无效 JSON")); }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          const reason = data.errmsg ? ` ${data.errmsg}` : ` ${text.slice(0, 300)}`;
          return reject(new Error(`微信接口 HTTP ${response.statusCode}${reason}`));
        }
        resolve(data);
      });
    });
    request.setTimeout(10000, () => request.destroy(new Error("微信接口请求超时")));
    request.on("error", reject);
    if (body) request.write(body);
    request.end();
  });
}

function configured() {
  return Boolean(config.wechat.appId && config.wechat.appSecret && config.wechat.templateId);
}

async function exchangeCode(code) {
  if (!configured()) throw new Error("微信小程序订阅服务尚未配置");
  const query = new URLSearchParams({ appid: config.wechat.appId, secret: config.wechat.appSecret, js_code: String(code || ""), grant_type: "authorization_code" });
  const result = await requestJson(`https://api.weixin.qq.com/sns/jscode2session?${query}`);
  if (!result.openid) throw new Error(result.errmsg || "微信登录凭证无效");
  return result;
}

async function getAccessToken() {
  if (tokenCache && tokenCache.expiresAt > Date.now() + 300000) return tokenCache.value;
  const query = new URLSearchParams({ grant_type: "client_credential", appid: config.wechat.appId, secret: config.wechat.appSecret });
  const result = await requestJson(`https://api.weixin.qq.com/cgi-bin/token?${query}`);
  if (!result.access_token) throw new Error(result.errmsg || "无法获取微信 access_token");
  tokenCache = { value: result.access_token, expiresAt: Date.now() + Number(result.expires_in || 7200) * 1000 };
  return tokenCache.value;
}

async function bindIdentity(identityId, identityType, code) {
  const identity = await exchangeCode(code);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // 一个微信用户只能绑定当前身份；身份变化时迁移旧绑定和订阅记录，避免 openid 唯一键冲突。
    const old = await client.query("SELECT identity_id FROM office_wechat_bindings WHERE openid = $1 AND identity_id <> $2", [identity.openid, String(identityId)]);
    for (const row of old.rows) {
      await client.query("DELETE FROM office_wechat_subscriptions WHERE identity_id = $1", [row.identity_id]);
      await client.query("DELETE FROM office_wechat_bindings WHERE identity_id = $1", [row.identity_id]);
    }
    await client.query(`INSERT INTO office_wechat_bindings (identity_id, identity_type, openid) VALUES ($1, $2, $3)
      ON CONFLICT (identity_id) DO UPDATE SET identity_type = EXCLUDED.identity_type, openid = EXCLUDED.openid, updated_at = NOW()`, [String(identityId), identityType, identity.openid]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return { openid: identity.openid };
}

async function saveSubscription(identityId, identityType, roomId, templateId, status) {
  const result = await pool.query("SELECT openid FROM office_wechat_bindings WHERE identity_id = $1", [String(identityId)]);
  const openid = result.rows[0]?.openid;
  if (!openid) throw new Error("请先绑定微信小程序身份");
  await pool.query(`INSERT INTO office_wechat_subscriptions (identity_id, identity_type, openid, template_id, status, room_id)
    VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (identity_id, template_id)
    DO UPDATE SET openid = EXCLUDED.openid, identity_type = EXCLUDED.identity_type, status = EXCLUDED.status, room_id = EXCLUDED.room_id, updated_at = NOW()`, [String(identityId), identityType, openid, templateId || config.wechat.templateId, status, roomId || null]);
  return { openid, templateId: templateId || config.wechat.templateId, status };
}

async function notifyEdit({ roomId, excludeIdentityIds, roomName, author, position, content, page }) {
  if (!configured()) return;
  const result = await pool.query(`SELECT DISTINCT openid, template_id FROM office_wechat_subscriptions
    WHERE room_id = $1 AND status = 'accept' AND ($2::text[] IS NULL OR NOT (identity_id = ANY($2::text[])))`, [roomId, excludeIdentityIds?.length ? excludeIdentityIds.map(String) : null]);
  if (!result.rows.length) {
    console.info("微信订阅消息没有匹配收件人", { roomId, excludedCount: excludeIdentityIds?.length || 0 });
    return;
  }
  const accessToken = await getAccessToken();
  const fields = config.wechat.fields;
  for (const recipient of result.rows) {
    const payload = {
      touser: recipient.openid,
      template_id: recipient.template_id,
      page,
      data: {
        [fields.source]: { value: "Office协作提醒" },
        [fields.room]: { value: String(roomName || "Office").slice(0, 20) },
        [fields.author]: { value: String(author || "成员").slice(0, 20) },
        [fields.content]: { value: `${String(position || "")}：${String(content || "")}`.slice(0, 20) },
        [fields.time]: { value: new Date().toISOString().replace("T", " ").slice(0, 19) }
      }
    };
    const response = await requestJson(`https://api.weixin.qq.com/cgi-bin/message/subscribe/send?access_token=${encodeURIComponent(accessToken)}`, { method: "POST" }, JSON.stringify(payload));
    if (response.errcode && response.errcode !== 0) console.warn("微信订阅消息发送失败", { roomId, openid: recipient.openid, templateId: recipient.template_id, errcode: response.errcode, errmsg: response.errmsg });
    else console.info("微信订阅消息发送成功", { roomId, openid: recipient.openid, templateId: recipient.template_id });
  }
}

module.exports = { configured, bindIdentity, saveSubscription, notifyEdit };
