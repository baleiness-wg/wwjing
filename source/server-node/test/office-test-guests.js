const crypto = require("node:crypto");
const pool = require("../src/db");

const guests = new Map();
const originalQuery = pool.query.bind(pool);
pool.query = async (sql, values) => {
  if (sql.startsWith("INSERT INTO office_guests")) {
    guests.set(values[0], values[1]);
    return { rowCount: 1, rows: [] };
  }
  if (sql.startsWith("SELECT credential_hash FROM office_guests")) {
    const hash = guests.get(values[0]);
    return { rowCount: hash ? 1 : 0, rows: hash ? [{ credential_hash: hash }] : [] };
  }
  return originalQuery(sql, values);
};

function testGuest() {
  const id = crypto.randomUUID();
  const credential = crypto.randomBytes(32).toString("base64url");
  guests.set(id, crypto.createHash("sha256").update(credential).digest("hex"));
  return { id, credential, headers: { "X-Office-Guest-Id": id, "X-Office-Guest-Credential": credential }, protocols: ["office", `office-id.${id}`, `office-secret.${credential}`] };
}

module.exports = { testGuest };
