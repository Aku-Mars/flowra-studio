const crypto = require('crypto');
const { promisify } = require('util');

const pbkdf2 = promisify(crypto.pbkdf2);
const PBKDF2_ITERATIONS = 210000;
const HASH_BYTES = 64;

async function hashPassword(password) {
  if (typeof password !== 'string') throw new TypeError('Password must be a string');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS, HASH_BYTES, 'sha512');
  return `v2:${salt}:${hash.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string' || !storedHash.includes(':')) return false;
  const isV2 = storedHash.startsWith('v2:');
  const raw = isV2 ? storedHash.slice(3) : storedHash;
  const [salt, encodedHash, ...extra] = raw.split(':');
  if (!salt || !encodedHash || extra.length || !/^[a-f0-9]+$/i.test(encodedHash)) return false;

  const expected = Buffer.from(encodedHash, 'hex');
  if (expected.length !== HASH_BYTES) return false;
  const actual = await pbkdf2(password, salt, isV2 ? PBKDF2_ITERATIONS : 1000, HASH_BYTES, 'sha512');
  return crypto.timingSafeEqual(expected, actual);
}

module.exports = { hashPassword, verifyPassword, PBKDF2_ITERATIONS };
