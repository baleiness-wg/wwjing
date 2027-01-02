const path = require('node:path')
const { Writable } = require('node:stream')
const pino = require('pino')
const pinoRoll = require('pino-roll')

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'password',
  '*.password',
  '*.*.password',
  'token',
  '*.token',
  '*.*.token',
  'authorization',
  '*.authorization',
  '*.*.authorization',
  'cookie',
  '*.cookie',
  '*.*.cookie',
  'secret',
  '*.secret',
  '*.*.secret'
]

// pino-roll 返回 Promise<SonicBoom>，先缓冲日志，等文件流就绪后再写出。
function createDeferredStream(promise) {
  const pending = []
  let target = null
  let failure = null

  function flush() {
    while (target && pending.length) {
      target.write(pending.shift())
    }
  }

  const stream = new Writable({
    write(chunk, _encoding, callback) {
      if (failure) {
        return callback(failure)
      }
      if (target) {
        target.write(chunk)
      } else {
        pending.push(chunk)
      }
      callback()
    },
    final(callback) {
      if (failure) {
        return callback(failure)
      }
      if (target) {
        if (typeof target.flush === 'function') {
          target.flush()
        }
        return callback()
      }
      promise.then((resolved) => {
        target = resolved
        flush()
        if (typeof target.flush === 'function') {
          target.flush()
        }
        callback()
      }, callback)
    }
  })

  promise.then((resolved) => {
    target = resolved
    flush()
  }, (err) => {
    failure = err
  })

  return stream
}

// 输出带本地时区偏移的 ISO 时间（如 2027-01-02T03:55:12.345+08:00），
// 避免 pino 默认 UTC Z 时间与本地时间看起来差 8 小时。
function localIsoTimestamp() {
  const now = new Date()
  const offsetMinutes = -now.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMinutes)
  const local = new Date(now.getTime() + offsetMinutes * 60000)
  const pad = (value, length = 2) => String(value).padStart(length, '0')
  const text = `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}` +
    `T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}` +
    `.${pad(local.getUTCMilliseconds(), 3)}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  return `,"time":"${text}"`
}

function resolvePretty(pretty) {
  if (pretty !== undefined) {
    return Boolean(pretty)
  }
  if (process.env.LOG_PRETTY !== undefined) {
    return process.env.LOG_PRETTY !== 'false'
  }
  return process.env.NODE_ENV !== 'production'
}

function resolveFilePretty(filePretty) {
  if (filePretty !== undefined) {
    return Boolean(filePretty)
  }
  if (process.env.LOG_FILE_PRETTY !== undefined) {
    return process.env.LOG_FILE_PRETTY !== 'false'
  }
  return true
}

function resolvePrettyIgnore(value) {
  const raw = value !== undefined ? value : process.env.LOG_PRETTY_IGNORE
  if (raw === undefined) {
    return 'pid,hostname'
  }
  return raw.trim() === '' ? [] : raw
}

function createLogger({
  level = process.env.LOG_LEVEL || 'info',
  logDir = process.env.LOG_DIR,
  service = process.env.LOG_SERVICE,
  pretty,
  filePretty,
  prettyIgnore
} = {}) {
  const streams = []
  const ignore = resolvePrettyIgnore(prettyIgnore)
  const base = service ? { service } : null

  if (logDir) {
    const rollStream = createDeferredStream(pinoRoll({
      file: path.join(logDir, 'app'),
      frequency: 'daily',
      dateFormat: 'yyyy-MM-dd',
      mkdir: true,
      limit: { count: 14 }
    }))

    if (resolveFilePretty(filePretty)) {
      streams.push({
        level,
        stream: require('pino-pretty')({
          colorize: false,
          translateTime: 'SYS:standard',
          ignore,
          destination: rollStream
        })
      })
    } else {
      streams.push({ level, stream: rollStream })
    }
  }

  if (resolvePretty(pretty)) {
    const pinoPretty = require('pino-pretty')
    streams.push({
      level,
      stream: pinoPretty({
        colorize: true,
        translateTime: 'SYS:standard',
        ignore
      })
    })
  } else {
    streams.push({
      level,
      stream: pino.destination({ dest: 1, sync: false })
    })
  }

  return pino(
    {
      base,
      level,
      timestamp: localIsoTimestamp,
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
      formatters: {
        level(label) {
          return { level: label }
        }
      }
    },
    pino.multistream(streams)
  )
}

const logger = createLogger()

module.exports = { logger, createLogger }
