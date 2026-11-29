const crypto = require("node:crypto");
const pool = require("../db");

function digest(secret) {
  return crypto.createHash("sha256").update(secret).digest("hex");
}

async function createGuest() {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const id = crypto.randomUUID();
    const credential = crypto.randomBytes(32).toString("base64url");
    try {
      await pool.query("INSERT INTO office_guests (id, credential_hash) VALUES ($1, $2)", [id, digest(credential)]);
      return { id, credential };
    } catch (error) {
      if (error.code !== "23505" || attempt === 2) throw error;
    }
  }
}

async function verifyGuest(id, credential) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id || "")) || !/^[A-Za-z0-9_-]{43}$/.test(String(credential || ""))) return null;
  const result = await pool.query("SELECT credential_hash FROM office_guests WHERE id = $1", [id]);
  const expected = result.rows[0]?.credential_hash;
  if (!expected || !/^[0-9a-f]{64}$/.test(expected) || !crypto.timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(digest(credential), "hex"))) return null;
  return { sub: `guest:${id}`, username: "游客", guestId: id };
}

module.exports = { createGuest, verifyGuest };
