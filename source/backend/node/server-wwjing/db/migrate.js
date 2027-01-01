require('dotenv').config()

const fs = require('fs')
const path = require('path')
const pool = require('./index')
const { migrate } = require('@wwj/db.migrate')

const MIGRATION_TABLE = 'wj_wwjing_schema_migration'
const AUTH_USER_TABLE = 'wj_auth_user'
// server-node 旧数据表：书签 + office。任意一张存在时尝试执行 db/alter 里的一次性数据迁移，
// 由各 alter 脚本自行判断所需旧表是否存在（缺失则跳过）。
const LEGACY_DATA_TABLES = [
    'bookmark_folders',
    'bookmark_items',
    'bookmark_item_folders',
    'bookmark_folder_shares',
    'office_rooms',
    'office_room_contents',
    'office_room_members',
    'office_guests',
    'office_sessions'
]

function hasSqlFiles(dir) {
    try {
        return fs.readdirSync(dir).some(name => name.endsWith('.sql'))
    } catch (err) {
        if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
            return false
        }
        throw err
    }
}

async function getMissingLegacyTables(dbPool) {
    const result = await dbPool.query(
        'SELECT t AS name FROM unnest($1::text[]) AS t WHERE to_regclass(t) IS NULL',
        [LEGACY_DATA_TABLES]
    )
    return result.rows.map(row => row.name)
}

async function ensureAuthUserTable(dbPool) {
    const result = await dbPool.query(
        'SELECT to_regclass($1) AS name',
        [`public.${AUTH_USER_TABLE}`]
    )
    if (!result.rows[0].name) {
        throw new Error(
            `缺少表 ${AUTH_USER_TABLE}，请先执行 server-auth 的数据库迁移（cd ../server-auth && node db/migrate.js）`
        )
    }
}

async function runMigration(dbPool = pool) {
    // 0. 前置检查：office 与书签表都有外键指向 wj_auth_user，必须先有 auth 的表
    await ensureAuthUserTable(dbPool)

    // 1. 先执行 migrations 目录（建表与结构变更）
    await migrate({
        pool: dbPool,
        directory: path.join(__dirname, 'migrations'),
        tableName: MIGRATION_TABLE
    })

    // 2. 再执行 alter 目录：一次性数据迁移，仅迁移 admin、a 两个用户的旧书签与 office 数据
    //    部署包里可能没有 db/alter 目录（或目录为空），此时直接跳过，不算失败；
    //    全部旧表都不存在时（全新部署）跳过，不记为已执行；部分存在时照常执行，
    //    由各 alter 脚本校验所需旧表并决定迁移或跳过。
    const alterDir = path.join(__dirname, 'alter')
    if (!hasSqlFiles(alterDir)) {
        console.log('未找到 db/alter 目录或目录中没有 SQL 文件，跳过数据迁移')
        return
    }

    const missing = await getMissingLegacyTables(dbPool)
    if (missing.length === LEGACY_DATA_TABLES.length) {
        console.log('未发现 server-node 旧数据表，跳过 db/alter 数据迁移')
        return
    }
    if (missing.length > 0) {
        console.log(`旧数据表存在但不完整，缺少：${missing.join(', ')}（由 db/alter 脚本校验）`)
    }

    await migrate({
        pool: dbPool,
        directory: alterDir,
        tableName: MIGRATION_TABLE
    })
}

if (require.main === module) {
    runMigration().catch(err => {
        console.error('database migration failed', err)
        process.exitCode = 1
    }).finally(() => pool.end())
}

module.exports = { runMigration, MIGRATION_TABLE, LEGACY_DATA_TABLES }
