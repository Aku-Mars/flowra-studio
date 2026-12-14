const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

test('resolveOwnedAssetPath handles super_admin and shared library assets', async () => {
  const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowra-test-assets-'));
  process.env.FLOWRA_DATA_DIR = testDataDir;

  // re-require asset-paths with clean DATA_DIR
  delete require.cache[require.resolve('../services/asset-paths')];
  const { resolveOwnedAssetPath } = require('../services/asset-paths');

  const introsDir = path.join(testDataDir, 'intros');
  fs.mkdirSync(introsDir, { recursive: true });
  const user1Dir = path.join(introsDir, 'user_1');
  const user2Dir = path.join(introsDir, 'user_2');
  fs.mkdirSync(user1Dir, { recursive: true });
  fs.mkdirSync(user2Dir, { recursive: true });

  // 1. File in root intros (shared library / uploaded by superadmin)
  const sharedIntroPath = path.join(introsDir, 'global_intro.mp4');
  fs.writeFileSync(sharedIntroPath, 'fake-intro-content');

  // 2. File in user_2 (regular user private file)
  const user2IntroPath = path.join(user2Dir, 'user2_intro.mp4');
  fs.writeFileSync(user2IntroPath, 'user2-content');

  // Test Case A: Super Admin accessing root intro with full path
  const resSuperFull = resolveOwnedAssetPath('intros', sharedIntroPath, 1, { mustExist: true, isSuperAdmin: true });
  assert.equal(resSuperFull, fs.realpathSync(sharedIntroPath), 'Super admin should be able to access root library intro');

  // Test Case B: Super Admin accessing root intro with just filename
  const resSuperFile = resolveOwnedAssetPath('intros', 'global_intro.mp4', 1, { mustExist: true, isSuperAdmin: true });
  assert.equal(resSuperFile, fs.realpathSync(sharedIntroPath), 'Super admin should be able to resolve root intro by basename');

  // Test Case C: Super Admin accessing user_2 intro (global management)
  const resSuperUser2 = resolveOwnedAssetPath('intros', user2IntroPath, 1, { mustExist: true, isSuperAdmin: true });
  assert.equal(resSuperUser2, fs.realpathSync(user2IntroPath), 'Super admin should be able to access any user intro');

  // Test Case D: Regular user (user 2) accessing root intro (shared template)
  const resUserShared = resolveOwnedAssetPath('intros', sharedIntroPath, 2, { mustExist: true, isSuperAdmin: false });
  assert.equal(resUserShared, fs.realpathSync(sharedIntroPath), 'Regular user should be able to access shared root library intro');

  // Test Case E: Regular user (user 2) accessing their own intro
  const resUserOwn = resolveOwnedAssetPath('intros', user2IntroPath, 2, { mustExist: true, isSuperAdmin: false });
  assert.equal(resUserOwn, fs.realpathSync(user2IntroPath), 'Regular user should be able to access own intro');

  // Test Case F: Regular user (user 1) trying to access user 2's intro (unauthorized)
  const resUserOther = resolveOwnedAssetPath('intros', user2IntroPath, 1, { mustExist: true, isSuperAdmin: false });
  assert.equal(resUserOther, null, 'Non-superadmin should be rejected when accessing another user intro');

  // Test Case G: Path traversal attack
  const traversal = resolveOwnedAssetPath('intros', '../../package.json', 1, { mustExist: true, isSuperAdmin: true });
  assert.equal(traversal, null, 'Path traversal must be strictly blocked');

  // Cleanup
  fs.rmSync(testDataDir, { recursive: true, force: true });
});
