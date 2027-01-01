const pool = require('../../../db/index.js')
const { BusinessError } = require('@wwj/errcode')

async function authSessionCreate({
  id,
  userId,
  refreshTokenHash,
  deviceName,
  userAgent,
  ipAddress,
  expiresAt
}) {
  return pool.query(
    `INSERT INTO wj_auth_session
      (id, user_id, refresh_token_hash, device_name, user_agent, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, userId, refreshTokenHash, deviceName, userAgent, ipAddress, expiresAt]
  )
}

async function authSessionFindActiveById(id) {
  const result = await pool.query(
    `SELECT *
     FROM wj_auth_session
     WHERE id = $1
       AND revoked_at IS NULL
       AND expires_at > CURRENT_TIMESTAMP`,
    [id]
  )

  return result.rows[0] || null
}

async function authSessionFindActiveByRefreshTokenHash(refreshTokenHash) {
  const result = await pool.query(
    `SELECT s.*, u.username
     FROM wj_auth_session s
     JOIN wj_auth_user u ON u.id = s.user_id
     WHERE s.refresh_token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > CURRENT_TIMESTAMP`,
    [refreshTokenHash]
  )

  return result.rows[0] || null
}

async function authSessionRotate(oldSessionId, session) {
  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    const revoked = await client.query(
      `UPDATE wj_auth_session
       SET revoked_at = CURRENT_TIMESTAMP,
           last_used_at = CURRENT_TIMESTAMP
       WHERE id = $1
         AND revoked_at IS NULL
       RETURNING user_id`,
      [oldSessionId]
    )

    if (revoked.rowCount === 0) {
      throw new BusinessError({
        errorCode: 'AUTH_REFRESH_TOKEN_INVALID',
        msg: 'Refresh Token 已失效'
      })
    }

    await client.query(
      `INSERT INTO wj_auth_session
        (id, user_id, refresh_token_hash, device_name, user_agent, ip_address, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        session.id,
        session.userId,
        session.refreshTokenHash,
        session.deviceName,
        session.userAgent,
        session.ipAddress,
        session.expiresAt
      ]
    )

    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

async function authSessionRevokeById(id, userId) {
  return pool.query(
    `UPDATE wj_auth_session
     SET revoked_at = CURRENT_TIMESTAMP,
         last_used_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
    [id, userId]
  )
}

async function authSessionRevokeAllByUserId(userId) {
  return pool.query(
    `UPDATE wj_auth_session
     SET revoked_at = CURRENT_TIMESTAMP,
         last_used_at = CURRENT_TIMESTAMP
     WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId]
  )
}

module.exports = {
  authSessionCreate,
  authSessionFindActiveById,
  authSessionFindActiveByRefreshTokenHash,
  authSessionRotate,
  authSessionRevokeById,
  authSessionRevokeAllByUserId
}
