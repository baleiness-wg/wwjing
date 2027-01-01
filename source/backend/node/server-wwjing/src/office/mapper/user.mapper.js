const pool = require('../../../db')

async function findById(id) {
  const result = await pool.query(
    'SELECT id, username FROM wj_auth_user WHERE id = $1',
    [id]
  )
  return result.rows[0] || null
}

module.exports = { findById }
