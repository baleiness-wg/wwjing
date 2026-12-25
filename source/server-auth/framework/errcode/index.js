const fs = require('fs');
const path = require('path');

const errcodeDirectory = path.join(process.cwd(), 'errcode');
const registry = {};
const messages = {};

for (const fileName of fs.readdirSync(errcodeDirectory)) {
  if (!fileName.endsWith('.json')) {
    continue;
  }

  const definitions = JSON.parse(
    fs.readFileSync(path.join(errcodeDirectory, fileName), 'utf8')
  );

  for (const [name, definition] of Object.entries(definitions)) {
    if (registry[name]) {
      throw new Error(`Duplicate error code name: ${name}`);
    }

    if (messages[definition.code]) {
      throw new Error(`Duplicate error code: ${definition.code}`);
    }

    registry[name] = definition.code;
    messages[definition.code] = definition.msg;
  }
}

function resolveCode(code) {
  return Object.prototype.hasOwnProperty.call(registry, code)
    ? registry[code]
    : registry.SYSTEM_UNKNOWN_ERROR;
}

function interpolate(message, msgdata = {}) {
  return message.replace(/\$\{([^}]+)\}/g, (_, key) => {
    return msgdata[key] === undefined ? `\${${key}}` : String(msgdata[key]);
  });
}

function response(code, msg, msgdata = {}, data = {}) {
  const resolvedCode = resolveCode(code);

  return {
    code: resolvedCode,
    msg: interpolate(msg || messages[resolvedCode] || '请求处理失败', msgdata),
    ...data
  };
}

module.exports = {
  ...registry,
  messages,
  resolveCode,
  getMessage(code, msg, msgdata = {}) {
    const resolvedCode = resolveCode(code);
    return interpolate(msg || messages[resolvedCode] || '请求处理失败', msgdata);
  },
  response
};
