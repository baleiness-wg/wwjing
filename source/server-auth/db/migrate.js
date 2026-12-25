require('dotenv').config()

const fs = require('fs/promises')
const path = require('path')
const pool = require('./index')

const migrationsDirectory = path.join(__dirname, 'migrations')

async function migrate() {
  const migrationFiles = (await fs.readdir(migrationsDirectory))
    .filter((fileName) => fileName.endsWith('.sql'))
    .sort()

  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    const trackingTable = await client.query(
      "SELECT to_regclass('public.schema_migrations') AS name"
    )

    if (!trackingTable.rows[0].name) {
      const bootstrapFile = migrationFiles[0]

      if (!bootstrapFile || bootstrapFile !== '000_create_schema_migrations.sql') {
        throw new Error('The first migration must create schema_migrations')
      }

      const bootstrapSql = await fs.readFile(
        path.join(migrationsDirectory, bootstrapFile),
        'utf8'
      )
      await client.query(bootstrapSql)
      await client.query(
        'INSERT INTO schema_migrations (version) VALUES ($1)',
        [bootstrapFile]
      )
      console.log(`migration executed: ${bootstrapFile}`)
    }

    for (const fileName of migrationFiles) {
      const applied = await client.query(
        'SELECT 1 FROM schema_migrations WHERE version = $1',
        [fileName]
      )

      if (applied.rowCount > 0) {
        continue
      }

      const filePath = path.join(migrationsDirectory, fileName)
      const sql = await fs.readFile(filePath, 'utf8')

      if (sql.trim()) {
        await client.query(sql)
        await client.query(
          'INSERT INTO schema_migrations (version) VALUES ($1)',
          [fileName]
        )
        console.log(`migration executed: ${fileName}`)
      }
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

module.exports = migrate

if (require.main === module) {
  migrate()
    .catch((err) => {
      console.error('database migration failed', err)
      process.exitCode = 1
    })
    .finally(() => pool.end())
}
