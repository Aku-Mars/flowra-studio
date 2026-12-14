const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const net = require('net');
const { isCloudflareIp, getClientIp } = require('../services/client-ip');
const { hashSessionToken, hashOtpCode, verifyOtpHash } = require('../services/token-hash');
const { generateAndSaveOTP, verifyOTP } = require('../services/email-otp');
const db = require('../db/database');

test('FINDING 1 & 2: Cloudflare IP Verification & Anti-Spoofing', async () => {
  // Test Cloudflare IP detection
  assert.equal(isCloudflareIp('172.64.0.1'), true, 'Cloudflare IPv4 should be recognized');
  assert.equal(isCloudflareIp('104.16.1.1'), true, 'Cloudflare IPv4 should be recognized');
  assert.equal(isCloudflareIp('2606:4700::1'), true, 'Cloudflare IPv6 should be recognized');
  assert.equal(isCloudflareIp('198.51.100.1'), false, 'Non-Cloudflare IP should NOT be recognized');
  assert.equal(isCloudflareIp('8.8.8.8'), false, 'Google DNS should NOT be recognized as Cloudflare');

  // Direct connection from attacker trying to spoof CF-Connecting-IP
  const attackerReq = {
    ip: '198.51.100.55',
    headers: {
      'cf-connecting-ip': '1.2.3.4',
      'x-forwarded-for': '5.6.7.8, 198.51.100.55'
    }
  };
  const resolvedAttackerIp = getClientIp(attackerReq);
  assert.equal(resolvedAttackerIp, '198.51.100.55', 'Spoofed CF-Connecting-IP must be discarded when not from Cloudflare');

  // Legitimate connection through Cloudflare proxy
  const legitCfReq = {
    ip: '172.64.32.1', // Cloudflare edge IP
    headers: {
      'cf-connecting-ip': '203.0.113.99'
    }
  };
  const resolvedLegitIp = getClientIp(legitCfReq);
  assert.equal(resolvedLegitIp, '203.0.113.99', 'Legitimate CF-Connecting-IP must be trusted when coming from Cloudflare');
});

test('FINDING 3: OTP Brute-Force Defense & Invalidation after 5 Attempts', async () => {
  const testEmail = `brute_test_${Date.now()}@example.com`;
  await generateAndSaveOTP(testEmail, 'register');

  // Attempt 1 to 4: Wrong code should return remaining attempts
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = verifyOTP(testEmail, '999999', 'register');
    assert.equal(res.success, false);
    const expectedRemaining = 5 - attempt;
    assert.match(res.error, new RegExp(`Sisa percobaan: ${expectedRemaining} kali`));
  }

  // Attempt 5: Exceeding max attempts must permanently invalidate the OTP
  const res5 = verifyOTP(testEmail, '999999', 'register');
  assert.equal(res5.success, false);
  assert.match(res5.error, /Batas percobaan habis/);

  // Subsequent attempt (even if correct) must be rejected because used=1
  const record = db.prepare('SELECT used, failed_attempts FROM email_otps WHERE email=? AND type=? ORDER BY id DESC LIMIT 1').get(testEmail, 'register');
  assert.equal(record.used, 1, 'OTP must be marked as used (invalidated) after 5 failed attempts');
  assert.equal(record.failed_attempts, 5);

  const res6 = verifyOTP(testEmail, '123456', 'register');
  assert.equal(res6.success, false);
  assert.match(res6.error, /tidak ditemukan atau telah kadaluarsa/);
});

test('FINDING 5: Secrets Hashed At Rest (Sessions and OTP)', async () => {
  // Test Session Token Hashing
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  assert.notEqual(rawToken, tokenHash, 'Session hash must differ from raw token');
  assert.equal(tokenHash.length, 64, 'SHA-256 hash must be 64 hex characters');

  // Test OTP Code Hashing
  const email = 'crypto_test@example.com';
  const type = 'register';
  const code = '789123';
  const codeHash = hashOtpCode(email, type, code);
  assert.equal(codeHash.length, 64);
  assert.equal(verifyOtpHash(codeHash, email, type, code), true, 'Correct code must verify');
  assert.equal(verifyOtpHash(codeHash, email, type, '000000'), false, 'Wrong code must fail verification');

  // Verify DB state when OTP is generated
  await generateAndSaveOTP(email, type);
  const row = db.prepare('SELECT code, code_hash FROM email_otps WHERE email=? AND type=? ORDER BY id DESC LIMIT 1').get(email, type);
  assert.equal(row.code, '******', 'Plaintext code in database must be masked with ******');
  assert.equal(typeof row.code_hash, 'string');
  assert.equal(row.code_hash.length, 64, 'code_hash must be SHA-256');
});
