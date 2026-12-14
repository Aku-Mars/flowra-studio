const test = require('node:test');
const assert = require('node:assert/strict');
const { scoreComment, rankComments, buildAutoReplyPrompt } = require('../services/comment-priority');
const { getCommentCycleDate, getCommentNextReset } = require('../middleware/planCheck');

test('comment priority scoring correctly classifies comments', () => {
  // 1. Question comments (Priority 1 -> 100 pts)
  const q1 = scoreComment('Bang cara setting bitrate video gimana ya?');
  assert.equal(q1.score, 100);
  assert.equal(q1.category, 'question');

  const q2 = scoreComment('kak rekomen laptop editing yang bagus apa?');
  assert.equal(q2.score, 100);
  assert.equal(q2.category, 'question');

  // 2. Appreciation comments (Priority 2 -> 70 pts)
  const a1 = scoreComment('Keren banget videonya, sangat bermanfaat dan jelas!');
  assert.equal(a1.score, 70);
  assert.equal(a1.category, 'appreciation');

  const a2 = scoreComment('Mantap bro, makasih banyak ilmunya 👍');
  assert.equal(a2.score, 70);
  assert.equal(a2.category, 'appreciation');

  // 3. Spam & Negative comments (Auto-Skip -> -999 pts)
  const s1 = scoreComment('Cek saldo gratis di https://t.me/free_crypto_bot klik sekarang');
  assert.equal(s1.score, -999);
  assert.equal(s1.category, 'spam');

  const n1 = scoreComment('Dasar konten sampah clickbait penipu lo');
  assert.equal(n1.score, -999);
  assert.equal(n1.category, 'negative');

  // 4. Owner & Already Replied (Auto-Skip)
  const o1 = scoreComment('Halo semua, selamat menonton', { isOwner: true });
  assert.equal(o1.score, -999);
  assert.equal(o1.category, 'owner');

  const r1 = scoreComment('Bagus bang', { alreadyReplied: true });
  assert.equal(r1.score, -999);
  assert.equal(r1.category, 'replied');
});

test('cycle date calculation correctly resets at 14:00 WIB (07:00 UTC)', () => {
  // 13:59:59 WIB is 06:59:59 UTC -> belongs to yesterday's cycle
  const dBefore = new Date('2026-10-03T06:59:59Z');
  assert.equal(getCommentCycleDate(dBefore), '2026-10-02');

  // 14:00:00 WIB is 07:00:00 UTC -> belongs to today's cycle
  const dAt = new Date('2026-10-03T07:00:00Z');
  assert.equal(getCommentCycleDate(dAt), '2026-10-03');

  // 20:00:00 WIB is 13:00:00 UTC -> belongs to today's cycle
  const dAfter = new Date('2026-10-03T13:00:00Z');
  assert.equal(getCommentCycleDate(dAfter), '2026-10-03');

  // 08:00:00 WIB next day is 01:00:00 UTC -> still in cycle 2026-10-03 until 14:00 WIB!
  const dNextMorning = new Date('2026-10-04T01:00:00Z');
  assert.equal(getCommentCycleDate(dNextMorning), '2026-10-03');
});

test('buildAutoReplyPrompt includes creator persona and video title', () => {
  const prompt = buildAutoReplyPrompt({
    commentText: 'Bang cara pakai Flowra gimana?',
    authorName: 'Budi',
    videoTitle: 'Tutorial YouTube Otomasi',
    videoDescription: 'BGM: Midnight Acoustic Loop',
    channelTitle: 'AKU MARS',
    styleSample: 'Wih mantap bro, makasih udah nonton! Next mau bahas apa lagi nih? 🔥',
    tone: 'friendly'
  });

  assert.match(prompt, /AKU MARS/);
  assert.match(prompt, /Tutorial YouTube Otomasi/);
  assert.match(prompt, /BGM: Midnight Acoustic Loop/);
  assert.match(prompt, /Budi/);
  assert.match(prompt, /Wih mantap bro, makasih udah nonton/);
  assert.match(prompt, /Pertanyaan Judul Lagu \/ BGM \/ Sound \/ Film/);
  assert.match(prompt, /DILARANG KERAS menyebut platform lain seperti "reels"/);
});

test('sanitizeHumanReply strips stray HTML tags, entities, prefixes, and emoji spam', () => {
  const { sanitizeHumanReply } = require('../services/auto-reply');
  assert.equal(sanitizeHumanReply('Tag aja langsung, kali aja insaf 😭</q>'), 'Tag aja langsung, kali aja insaf 😭');
  assert.equal(sanitizeHumanReply('Balasan: "Mantap &amp; keren 🔥🔥🔥🔥"'), 'Mantap & keren 🔥🔥');
});
