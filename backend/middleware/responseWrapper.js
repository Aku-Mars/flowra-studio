function wrapSuccess(data, meta = {}) {
  return {
    success: true,
    data,
    meta: { timestamp: new Date().toISOString(), version: '1.0', ...meta }
  };
}

function wrapError(code, message, meta = {}) {
  return {
    success: false,
    error: { code, message },
    meta: { timestamp: new Date().toISOString(), version: '1.0', ...meta }
  };
}

module.exports = { wrapSuccess, wrapError };