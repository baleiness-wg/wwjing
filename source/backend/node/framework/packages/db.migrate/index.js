const fs = require('fs/promises')
const path = require('path')

const defaultTableName = 'schema_migrations'

async function migrate({ pool, directory, tableName = defaultTableName } = {}) {
  if (!pool || typeof pool.connect !== 'function') {
    throw new TypeError('migrate requires a PostgreSQL pool')
  }

  if (!directory) {
    throw new TypeError('migrate requires a migrations directory')
  }

  const migrationFiles = (await fs.readdir(directory))
    .filter(fileName => fileName.endsWith('.sql'))
    .sort()

  const client = await pool.connect()
  const quotedTableName = quoteIdentifier(tableName)

  try {
    await client.query('BEGIN')
    await client.query(`
      CREATE TABLE IF NOT EXISTS ${quotedTableName} (
        version VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)

    for (const fileName of migrationFiles) {
      const applied = await client.query(
        `SELECT 1 FROM ${quotedTableName} WHERE version = $1`,
        [fileName]
      )

      if (applied.rowCount > 0) {
        continue
      }

      const sql = await fs.readFile(path.join(directory, fileName), 'utf8')
      if (!sql.trim()) {
        continue
      }

      await client.query(sql)
      await client.query(
        `INSERT INTO ${quotedTableName} (version) VALUES ($1)`,
        [fileName]
      )
      console.log(`migration executed: ${fileName}`)
    }

    await client.query('COMMIT')
    console.log('database migration completed')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

function quoteIdentifier(identifier) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new TypeError('migration tableName must be a valid SQL identifier')
  }

  return `"${identifier}"`
}

module.exports = {
  migrate
}
