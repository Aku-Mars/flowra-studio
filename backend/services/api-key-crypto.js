const crypto = require('crypto');

function digestApiKey(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function apiKeyPrefix(value) {
  return typeof value === 'string' ? value.slice(0, 16) : '';
}

function matchesApiKey(storedDigest, suppliedKey) {
  if (!storedDigest || typeof suppliedKey !== 'string') return false;
  const expected = Buffer.from(storedDigest, 'hex');
  const actual = Buffer.from(digestApiKey(suppliedKey), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

module.exports = { digestApiKey, apiKeyPrefix, matchesApiKey };
