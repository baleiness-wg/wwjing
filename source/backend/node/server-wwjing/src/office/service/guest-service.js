const crypto = require("node:crypto");
const pool = require("../../../db");

function digest(secret) {
  return crypto.createHash("sha256").update(secret).digest("hex");
}

function newSecret() { return crypto.randomBytes(32).toString("base64url"); }

async function createGuest() {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const id = crypto.randomUUID();
    const credential = newSecret();
    try {
      await pool.query("INSERT INTO wj_office_guest (id, credential_hash) VALUES ($1, $2)", [id, digest(credential)]);
      return { id, credential };
    } catch (error) {
      if (error.code !== "23505" || attempt === 2) throw error;
    }
  }
}

async function verifyGuest(id, credential) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id || "")) || !/^[A-Za-z0-9_-]{43}$/.test(String(credential || ""))) return null;
  const result = await pool.query("SELECT credential_hash FROM wj_office_guest WHERE id = $1", [id]);
  const expected = result.rows[0]?.credential_hash;
  if (!expected || !/^[0-9a-f]{64}$/.test(expected) || !crypto.timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(digest(credential), "hex"))) return null;
  return { sub: `guest:${id}`, username: "游客", guestId: id };
}

async function verifySession(token) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(String(token || ""))) return null;
  const result = await pool.query('SELECT s.user_id AS id, u.username FROM wj_office_session s JOIN wj_auth_user u ON u.id=s.user_id WHERE s.credential_hash=$1', [digest(token)]);
  const user = result.rows[0];
  return user ? { sub: `user:${user.id}`, username: user.username, userId: user.id, identityId: `user:${user.id}`, sessionHash: digest(token) } : null;
}

async function createSession(userId) {
  const token = newSecret();
  await pool.query("INSERT INTO wj_office_session (credential_hash,user_id) VALUES ($1,$2)", [digest(token), userId]);
  return token;
}

async function verifyIdentity(id, credential, token) {
  if (token) return verifySession(token);
  const guest = await verifyGuest(id, credential);
  return guest ? { ...guest, identityId: guest.guestId } : null;
}

async function logoutSession(sessionHash) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("DELETE FROM wj_office_session WHERE credential_hash=$1", [sessionHash]);
    if (result.rowCount !== 1) throw Object.assign(new Error("登录状态已失效"), { status: 401 });
    const identity = { id: crypto.randomUUID(), credential: newSecret() };
    await client.query("INSERT INTO wj_office_guest (id, credential_hash) VALUES ($1,$2)", [identity.id, digest(identity.credential)]);
    await client.query("COMMIT");
    return identity;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

module.exports = { createGuest, verifyGuest, verifyIdentity, verifySession, createSession, logoutSession, digest, newSecret };
