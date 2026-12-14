const test = require('node:test');
const assert = require('node:assert/strict');

const knowledgeEngine = require('../services/knowledge-engine');
const { buildAutoReplyPrompt } = require('../services/comment-priority');

test('knowledge-engine loads built-in mlbb profile with mechanics and slang', () => {
  const profile = knowledgeEngine.getKnowledge('mlbb');
  assert.ok(profile);
  assert.equal(profile.nicheId, 'mlbb');
  assert.equal(profile.gameName, 'Mobile Legends: Bang Bang');
  assert.ok(Array.isArray(profile.mechanicsRules));
  assert.ok(profile.mechanicsRules.length >= 4);

  // Verifikasi aturan retri minion ada di profil
  const hasRetriRule = profile.mechanicsRules.some(r => r.includes('Retribution') && r.includes('minion'));
  assert.ok(hasRetriRule, 'Profil MLBB wajib memiliki aturan ketat bahwa retri tidak bisa ke minion');

  // Verifikasi istilah slang/meme ada
  assert.ok(Array.isArray(profile.slangAndMemes));
  const hasCustomRule = profile.slangAndMemes.some(s => s.toLowerCase().includes('custom') || s.toLowerCase().includes('retri indomaret'));
  assert.ok(hasCustomRule, 'Profil MLBB wajib memiliki istilah custom / retri indomaret');

  // Verifikasi ekosistem luar game (pro player, streamer, esports)
  assert.ok(Array.isArray(profile.esportsAndCreators));
  assert.ok(profile.esportsAndCreators.some(e => e.includes('Rine') && e.includes('Kairi')), 'Profil MLBB wajib mencakup pro player seperti Rine dan Kairi');
  assert.ok(profile.esportsAndCreators.some(e => e.includes('Jonathan Liandi') && e.includes('Oura')), 'Profil MLBB wajib mencakup streamer/ex-pro MLBB');
});

test('detectNiche correctly classifies MLBB and general gaming content', () => {
  assert.equal(knowledgeEngine.detectNiche({ videoTitle: 'Momen Kocak MLBB Hayabusa', commentText: 'Keren bang' }), 'mlbb');
  assert.equal(knowledgeEngine.detectNiche({ videoTitle: 'Shorts 1', commentText: 'Hyaper curi minion p custom' }), 'mlbb');
  assert.equal(knowledgeEngine.detectNiche({ videoTitle: 'Shorts 2', commentText: 'Rine itu apa?' }), 'mlbb');
  assert.equal(knowledgeEngine.detectNiche({ videoTitle: 'Shorts 3', commentText: 'Mirip gameplay Oura waktu di MPL' }), 'mlbb');
  assert.equal(knowledgeEngine.detectNiche({ videoTitle: 'Game Seru', commentText: 'Gameplay mantap' }), 'gaming_general');
});

test('buildAutoReplyPrompt injects knowledgeSection when knowledgeProfile is provided', () => {
  const profile = knowledgeEngine.getKnowledge('mlbb');
  const prompt = buildAutoReplyPrompt({
    commentText: 'Hyaper:gua cuman mau liat Minion doang mage:bapak kau lah p custom kita habis match ini',
    authorName: 'ParuliamSiburian',
    videoTitle: 'Momen Kocak Mobile Legends',
    channelTitle: 'AKU MARS',
    tone: 'friendly',
    knowledgeProfile: profile
  });

  assert.match(prompt, /PENGETAHUAN KHUSUS GAME & EKOSISTEM/);
  assert.match(prompt, /EKOSISTEM LUAR GAME \(PRO PLAYER, STREAMER, CASTER & ESPORTS\)/);
  assert.match(prompt, /Mobile Legends: Bang Bang/);
  assert.match(prompt, /Retribution \(Retri\) HANYA BISA digunakan ke Creep Jungle/);
  assert.match(prompt, /Dilarang membuat lelucon yang mustahil secara mekanik/);
  assert.match(prompt, /DILARANG KERAS menebak nama orang, pro player, streamer/);
});

test('listProfiles returns active knowledge metadata', () => {
  const list = knowledgeEngine.listProfiles();
  assert.ok(Array.isArray(list));
  assert.ok(list.some(p => p.nicheId === 'mlbb'));
});
