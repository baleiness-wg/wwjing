const fs = require('fs');
const path = require('path');
const { BusinessError } = require('./error');

function loadDefinitions(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function createErrcode({ directory } = {}) {
  const builtinDefinitionFile = path.join(__dirname, 'common.json');
  const registry = {};
  const definitions = {};

  function registerDefinitions(items, source) {
    for (const [name, definition] of Object.entries(items)) {
      if (registry[name]) {
        throw new Error(`Duplicate error code name: ${name} (${source})`);
      }

      if (definitions[definition.code]) {
        throw new Error(`Duplicate error code: ${definition.code} (${source})`);
      }

      registry[name] = definition.code;
      definitions[definition.code] = definition;
    }
  }

  registerDefinitions(loadDefinitions(builtinDefinitionFile), builtinDefinitionFile);

  if (directory && fs.existsSync(directory)) {
    for (const fileName of fs.readdirSync(directory).sort()) {
      if (!fileName.endsWith('.json')) {
        continue;
      }

      const filePath = path.join(directory, fileName);
      registerDefinitions(loadDefinitions(filePath), filePath);
    }
  }

  function hasCode(name) {
    return Object.prototype.hasOwnProperty.call(registry, name);
  }

  function resolveCode(name) {
    return hasCode(name) ? registry[name] : registry.SYSTEM_UNKNOWN_ERROR;
  }

  function getDefinition(name) {
    return hasCode(name) ? definitions[registry[name]] : null;
  }

  function interpolate(message, msgData = {}) {
    return message.replace(/\$\{([^}]+)\}/g, (_, key) => {
      return msgData[key] === undefined ? `\${${key}}` : String(msgData[key]);
    });
  }

  function response(name, msg, msgData = {}) {
    const definition = getDefinition(name);
    const fallback = getDefinition('SYSTEM_UNKNOWN_ERROR');

    return {
      errorCode: definition ? definition.code : undefined,
      httpStatus: definition?.httpStatus || fallback?.httpStatus || 500,
      msg: interpolate(msg || definition?.msg || fallback?.msg || '请求处理失败', msgData)
    };
  }

  return {
    registry: { ...registry },
    definitions: { ...definitions },
    hasCode,
    resolveCode,
    getDefinition,
    getMessage(name, msg, msgData = {}) {
      return response(name, msg, msgData).msg;
    },
    response
  };
}

const defaultErrcode = createErrcode({
  directory: path.join(process.cwd(), 'errcode')
});

module.exports = {
  ...defaultErrcode,
  createErrcode,
  BusinessError
};
