// Cryptographic Token & OTP Hasher for Flowra Studio
// Protects sessions and OTPs at rest from database leaks
const crypto = require('crypto');

/**
 * Hashes a 64-hex session token before storing in or querying the database.
 * Client continues to receive and send the raw token in Bearer authorization header.
 */
function hashSessionToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return '';
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

/**
 * Hashes an email OTP code with context (email + type) before storing at rest.
 */
function hashOtpCode(email, type, code) {
  if (!email || !code) return '';
  const normalized = `${email.trim().toLowerCase()}:${(type || 'register').trim()}:${code.toString().trim()}`;
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

/**
 * Constant-time comparison between stored OTP hash and input code.
 */
function verifyOtpHash(storedHash, email, type, code) {
  if (!storedHash || typeof storedHash !== 'string' || storedHash.length !== 64) return false;
  const computedHash = hashOtpCode(email, type, code);
  try {
    return crypto.timingSafeEqual(Buffer.from(storedHash, 'hex'), Buffer.from(computedHash, 'hex'));
  } catch (_) {
    return false;
  }
}

module.exports = {
  hashSessionToken,
  hashOtpCode,
  verifyOtpHash
};
