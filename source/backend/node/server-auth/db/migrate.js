require('dotenv').config()

const path = require('path')
const pool = require('./index')
const { migrate } = require('@wwj/db.migrate')

migrate({
  pool,
  directory: path.join(__dirname, 'migrations'),
  tableName: 'wj_auth_schema_migration'
})
  .catch(err => {
    console.error('database migration failed', err)
    process.exitCode = 1
  })
  .finally(() => pool.end())
