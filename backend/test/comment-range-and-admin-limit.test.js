const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../db/database');
const { getCommentLimitForUser, getCommentUsageToday } = require('../middleware/planCheck');
const { buildAutoReplyPrompt } = require('../services/comment-priority');

test('comment time range & admin limit verification', async (t) => {
  await t.test('channels table has auto_reply_time_range column default 24h', () => {
    const cols = db.prepare('PRAGMA table_info(channels)').all();
    const trCol = cols.find(c => c.name === 'auto_reply_time_range');
    assert.ok(trCol, 'auto_reply_time_range column should exist');
    assert.match(String(trCol.dflt_value), /24h/);
  });

  await t.test('admin user gets limit from admin_comment_daily_limit setting', () => {
    // Create temporary test admin
    db.prepare("INSERT OR REPLACE INTO users (id, username, password_hash, role) VALUES (99999, 'test_admin_limit', 'hash', 'admin')").run();
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_comment_daily_limit', '75')").run();

    const limit = getCommentLimitForUser(99999);
    assert.equal(limit, 75, 'Admin comment limit should match setting');

    // Clean up
    db.prepare("DELETE FROM users WHERE id=99999").run();
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_comment_daily_limit', '100')").run();
  });

  await t.test('buildAutoReplyPrompt contains context grounding and tone descriptions', () => {
    const promptFriendly = buildAutoReplyPrompt({
      commentText: 'Bang item apa yang dipake di menit 02:15?',
      authorName: 'Rizky',
      videoTitle: 'Tutorial Build Fanny Terkuat',
      channelTitle: 'Mars Gaming',
      tone: 'friendly'
    });

    assert.ok(promptFriendly.includes('Mars Gaming'), 'Should include channel title');
    assert.ok(promptFriendly.includes('Tutorial Build Fanny Terkuat'), 'Should include video title');
    assert.ok(promptFriendly.includes('Rizky'), 'Should include author name');
    assert.ok(promptFriendly.includes('Pedoman Kualitas Balasan'), 'Should include quality guidelines');
    assert.ok(promptFriendly.includes('Santai, ramah, hangat'), 'Should include friendly tone description');

    const promptWitty = buildAutoReplyPrompt({
      commentText: 'Retrinya indomaret banget bang wkwk',
      authorName: 'Budi',
      videoTitle: 'Push Rank Mythic',
      channelTitle: 'Mars Gaming',
      tone: 'witty'
    });
    assert.ok(promptWitty.includes('Cerdas, jenaka'), 'Should include witty tone description');
  });

  await t.test('channels table has auto_reply_length and auto_reply_language columns', () => {
    const cols = db.prepare('PRAGMA table_info(channels)').all();
    const lenCol = cols.find(c => c.name === 'auto_reply_length');
    assert.ok(lenCol, 'auto_reply_length column should exist');

    const langCol = cols.find(c => c.name === 'auto_reply_language');
    assert.ok(langCol, 'auto_reply_language column should exist');
    assert.match(String(langCol.dflt_value), /auto/);
  });

  await t.test('buildAutoReplyPrompt supports language selection and flexible length', () => {
    const promptId = buildAutoReplyPrompt({
      commentText: 'Hero ini susah banget dipake bang',
      authorName: 'Alex',
      videoTitle: 'Cara Main Ling Solo Rank',
      channelTitle: 'Mars Gaming',
      tone: 'friendly',
      replyLength: 'adaptive',
      replyLanguage: 'id'
    });

    assert.ok(promptId.includes('Bahasa Balasan'), 'Should include language instruction');
    assert.ok(promptId.includes('Bahasa Indonesia'), 'Should specify Indonesian language');
    assert.ok(promptId.includes('FLEKSIBEL & ADAPTIF'), 'Should include adaptive length description');
    assert.ok(promptId.includes('Variasi Spontanitas'), 'Should include spontaneity guidelines');

    const promptEn = buildAutoReplyPrompt({
      commentText: 'Nice gameplay bro',
      authorName: 'John',
      videoTitle: 'Pro Ling Gameplay',
      channelTitle: 'Mars Gaming',
      tone: 'friendly',
      replyLength: 'short',
      replyLanguage: 'en'
    });
    assert.ok(promptEn.includes('English'), 'Should specify English language');

    const promptJa = buildAutoReplyPrompt({
      commentText: 'すごいですね！',
      authorName: 'Tanaka',
      videoTitle: 'Japanese Title',
      channelTitle: 'Mars Gaming',
      tone: 'friendly',
      replyLength: 'short',
      replyLanguage: 'ja'
    });
    assert.ok(promptJa.includes('Bahasa Jepang'), 'Should specify Japanese language');

    const promptAr = buildAutoReplyPrompt({
      commentText: 'فيديو رائع',
      authorName: 'Ahmed',
      videoTitle: 'Arabic Title',
      channelTitle: 'Mars Gaming',
      tone: 'friendly',
      replyLength: 'medium',
      replyLanguage: 'ar'
    });
    assert.ok(promptAr.includes('Bahasa Arab'), 'Should specify Arabic language');
  });
});
