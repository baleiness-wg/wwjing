const pool = require('../../../db/index.js')

async function authUserCreate(username, passwordHash) {
  return pool.query(
    'INSERT INTO wj_auth_users (username, password_hash) VALUES ($1, $2) RETURNING id, username',
    [username, passwordHash]
  )
}

async function authUserFindByUsername(username) {
  const result = await pool.query(
    'SELECT * FROM wj_auth_users WHERE username = $1',
    [username]
  )

  return result.rows[0] || null
}

async function authUserFindById(id) {
  const result = await pool.query(
    'SELECT * FROM wj_auth_users WHERE id = $1',
    [id]
  )

  return result.rows[0] || null
}

async function authUserUpdatePassword(id, passwordHash) {
  return pool.query(
    `UPDATE wj_auth_users
     SET password_hash = $1,
         updated_at = NOW()
     WHERE id = $2`,
    [passwordHash, id]
  )
}

module.exports = {
  authUserCreate,
  authUserFindByUsername,
  authUserFindById,
  authUserUpdatePassword
}
