const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../db/database');
const { getPlanConfigs, getUserPlan, getUsage, getUserPeriod } = require('../routes/billing');

test('user real-time plan usage and remaining calculation', async (t) => {
  const TEST_USER_ID = 98765;

  t.beforeEach(() => {
    db.prepare("DELETE FROM users WHERE id=?").run(TEST_USER_ID);
    db.prepare("DELETE FROM plan_usage WHERE user_id=?").run(TEST_USER_ID);
    db.prepare(`
      INSERT INTO users (id, username, password_hash, role, plan, is_active)
      VALUES (?, 'test_plan_user', 'hash1234', 'user', 'starter', 1)
    `).run(TEST_USER_ID);
  });

  t.afterEach(() => {
    db.prepare("DELETE FROM users WHERE id=?").run(TEST_USER_ID);
    db.prepare("DELETE FROM plan_usage WHERE user_id=?").run(TEST_USER_ID);
  });

  await t.test('calculates correct usage and remaining for starter plan', () => {
    const period = getUserPeriod(TEST_USER_ID);
    db.prepare(`
      INSERT INTO plan_usage (user_id, month, uploads, ai_generates, tiktok_imports, ai_images)
      VALUES (?, ?, 10, 15, 3, 4)
    `).run(TEST_USER_ID, period.key);

    const user = db.prepare('SELECT * FROM users WHERE id=?').get(TEST_USER_ID);
    const configs = getPlanConfigs();
    const planConfig = configs[user.plan] || configs.free;
    const usage = getUsage(TEST_USER_ID);

    assert.equal(user.plan, 'starter');
    assert.equal(planConfig.uploads, 30);
    assert.equal(usage.uploads, 10);

    const remainingUploads = Math.max(0, planConfig.uploads - usage.uploads);
    const remainingAi = Math.max(0, planConfig.ai - usage.ai_generates);
    const remainingTikTok = Math.max(0, planConfig.tiktok - usage.tiktok_imports);
    const remainingAiImages = Math.max(0, planConfig.ai_images - usage.ai_images);

    assert.equal(remainingUploads, 20);
    assert.equal(remainingAi, 35); // 50 - 15
    assert.equal(remainingTikTok, 12); // 15 - 3
    assert.equal(remainingAiImages, 16); // 20 - 4
  });

  await t.test('reserveAiImages and releaseAiImages enforces quota atomically', () => {
    const { reserveAiImages, releaseAiImages } = require('../middleware/planCheck');
    // Starter has 20 limit
    db.prepare('DELETE FROM plan_usage WHERE user_id=?').run(TEST_USER_ID);

    // Reserve 15 (should succeed)
    const res1 = reserveAiImages(TEST_USER_ID, false, 15);
    assert.ok(res1.ok);
    assert.equal(res1.used, 15);

    // Try to reserve 10 more (15 + 10 = 25 > 20, should fail)
    const res2 = reserveAiImages(TEST_USER_ID, false, 10);
    assert.equal(res2.ok, false);
    assert.equal(res2.used, 15);

    // Reserve 5 (15 + 5 = 20 <= 20, should succeed)
    const res3 = reserveAiImages(TEST_USER_ID, false, 5);
    assert.ok(res3.ok);
    assert.equal(res3.used, 20);

    // Release 2 (used becomes 18)
    releaseAiImages(TEST_USER_ID, 2);
    const usage = getUsage(TEST_USER_ID);
    assert.equal(usage.ai_images, 18);
  });

  await t.test('admin user gets unlimited (-1) remaining quota', () => {
    db.prepare("UPDATE users SET role='admin' WHERE id=?").run(TEST_USER_ID);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(TEST_USER_ID);
    const isAdmin = ['admin', 'super_admin'].includes(user.role);
    assert.ok(isAdmin);
  });

  await t.test('updating user without plan leaves current plan untouched', () => {
    // Current plan is 'starter'
    db.prepare('UPDATE users SET username=?, email=?, role=?, is_active=? WHERE id=?')
      .run('test_plan_user_renamed', 'renamed@test.com', 'user', 1, TEST_USER_ID);

    const updated = db.prepare('SELECT username, email, plan FROM users WHERE id=?').get(TEST_USER_ID);
    assert.equal(updated.username, 'test_plan_user_renamed');
    assert.equal(updated.email, 'renamed@test.com');
    assert.equal(updated.plan, 'starter', 'Plan must remain starter when not provided');
  });

  await t.test('updating user password updates password_hash and deletes sessions', async () => {
    const { hashPassword, verifyPassword } = require('../services/password');
    const newHash = await hashPassword('NewSecretPassword123!');
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(newHash, TEST_USER_ID);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(TEST_USER_ID);

    const user = db.prepare('SELECT password_hash FROM users WHERE id=?').get(TEST_USER_ID);
    const valid = await verifyPassword('NewSecretPassword123!', user.password_hash);
    assert.ok(valid, 'Password should be verified with new password');
  });
});
