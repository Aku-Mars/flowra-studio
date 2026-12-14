// Knowledge & Game Research Engine for Intelligent Auto-Reply
// Provides accurate game mechanics, meta, heroes, skills, and community humor.
// Auto-updates on the 1st of every month via scheduler or on-demand.

const fs = require('fs');
const path = require('path');
const { DATA_DIR, ensureDataDir } = require('./asset-paths');
const { logInfo, logSuccess, logWarn, logError } = require('./logger');

const KNOWLEDGE_DIR = path.join(DATA_DIR, 'knowledge');

// 1. Profil Pengetahuan Bawaan (Default Built-In Knowledge Profiles)
const BUILTIN_PROFILES = {
  mlbb: {
    nicheId: 'mlbb',
    gameName: 'Mobile Legends: Bang Bang',
    sector: 'gaming',
    lastUpdated: '2026-12-08',
    season: 'Season 34/35',
    mechanicsRules: [
      'Retribution (Retri) HANYA BISA digunakan ke Creep Jungle, Turtle, Lord, dan Hero musuh jika sudah beli sepatu jungler (Flame/Ice/Bloody Retri). Retri SAMA SEKALI TIDAK BISA menargetkan minion lane! Dilarang keras melawak atau menyebut retri minion.',
      'Minion Lane di 5 Menit Awal: Jungler yang membeli blessing jungle terkena penalti 50% gold dan exp jika membersihkan minion lane di 5 menit pertama. Minion mid lane adalah hak utama Mage/Midlaner. Jika jungler mencuri minion mid, mage akan tertinggal level dan miskin.',
      'Custom / "P Custom": Istilah menantang duel 1v1 (by-one) di room custom karena emosi, gengsi, atau membuktikan siapa yang lebih mekanik.',
      'Turtle & Lord Timings: Turtle spawn di menit 02:00 dan hilang di menit 08:00. Lord spawn mulai menit 08:00, berevolusi jadi Enhanced Lord menit 12:00, dan Luminous Lord menit 18:00 (punya skill charge/tabrak turret).',
      'Farming Buff: Blue buff memberikan reduksi cooldown dan penghematan mana/energi. Red buff memberikan slow dan true damage. Dilarang mengambil buff jungler di early game.',
      'Battle Spells: Flicker (teleport pendek untuk kabur/inisiasi), Purify (lepas dari crowd control/stun), Vengeance (pantulkan damage), Petrify (stun instan jarak dekat), Sprint (kebal slow).'
    ],
    slangAndMemes: [
      'Retri Indomaret: Ejekan ketika jungler gagal atau kalah adu retri saat berebut Lord/Turtle (retri telat atau terlalu cepat sehingga dicuri lawan).',
      'Adu Retri: Duel krusial perebutan objektif Turtle/Lord antar dua jungler.',
      'Dark System Moonton: Teori/candaan komunitas ketika mendapatkan tim beban, feeder, atau troll berturut-turut di ranked.',
      'Buta Map: Pemain yang tidak pernah melihat mini map sehingga sering terkena gank atau mati konyol.',
      'Turu: Tidur / mati konyol / AFK di base.',
      'Genset: Candaan suara dengkuran rekan satu tim di mic voice chat atau suara hero tebal seperti Baxia.',
      'Freeze Lane: Menahan minion agar musuh tidak bisa mendapat exp/gold.',
      'Taunting / Recall-Recall: Menekan tombol recall berulang kali di depan musuh untuk memancing emosi dan mental lawan.',
      'Kena Mental: Frustrasi berat atau performa hancur setelah di-roasting atau sering tereliminasi.',
      'Montage: Rekaman aksi mekanik spektakuler (misal montage Chou, Fanny, Ling).'
    ],
    metaHeroesSummary: 'Jungler Assassin: Hayabusa, Ling, Fanny, Nolan, Suyou (lincah, burst tinggi). Jungler Tank/Fighter: Hylos, Fredrinn, Baxia, Barats (tebal, tahan banting, amankan objektif). Midlaner: Vexana, Nana, Pharsa, Zhask, Novaria, Xavier (clearing cepat, burst AoE, CC menyebalkan). Roamer: Minotaur, Tigreal, Mathilda, Angela, Chip, Gatotkaca (initiator atau sustain). Goldlaner: Harith, Roger, Claude, Moskov, Natan. Explaner: Terizla, Yu Zhong, Ruby, Edith, Arlott.',
    esportsAndCreators: [
      'Pro Player MPL/MDL & Internasional: Rine (Jungler Alter Ego / pro player MLBB), Kairi, Sanz, Kiboy, CW, Lutpiii, Skylar, Sutsujin, Idok, Dyrennn, Alberttt, R7, Clayyy, Anavel, Veldora, Fluffy, Tazz, Moreno, Super Kenn, Luke, Baloyskie, Aboyy, Nino, Owen, Haizz, Emann, Kabuki, Gugun, Aran, Faviannn, Widy, AeronnShikii, Yehezkiel, Cr1te, Hijume, Kelra, KarlTzy, FlapTzy, Oheb, Wise, OhMyV33NUS.',
      'Streamer, Ex-Pro, Caster & Konten Kreator MLBB: Jonathan Liandi (Emperor / Empetalk), Oura (Ekoju), Donkey (Yurino), Marsha, Jess No Limit, Xinnn (Bang Xinn), Lemon, Antimage, Luminaire, Wannn, DeanKT, Pascol, LuanLuan, Drian, Udil, Celiboy, Ahmad, BrandonKent (BKent), Mas Ade (Ade Setiawan), Ko Lius, KB, Ranger Emas, Kornet, Pak Pulung, Mirko, Clara Mongstar, Momochan, Chincaaw, Thalia, Zxuan, Kenboo.',
      'Tim Esports, Turnamen & Skena Luar Game: MPL ID, MDL ID, MSC, M-Series (M1-M7), IESF, Fnatic ONIC, RRQ Hoshi, EVOS Glory, Bigetron Alpha (BTR), Geek Fam ID, Alter Ego (AE), Team Liquid ID (TLID), Dewa United Esports, Rebellion Esports (RBL), NAVI. Istilah luar game: farewell, roster lock, transfer window, buyout, scrim, cam, restream/watchparty, taunting stage, trophy, FMVP, recall tas-tas.'
    ],
    humorGuidance: 'Jika penonton berkomentar soal "Jungler liat minion mid lalu mage ngajak p custom", humor yang benar adalah soal mage yang miskin/dendam karena minionnya dicolong, atau ajakan duel 1v1 di custom room. JANGAN PERNAH menyangka jungler menggunakan retribution ke minion. PENTING: Jika penonton menyebut nama pro player, streamer, caster, atau nama orang yang belum kamu yakini (misal "Rine itu apa?"), DILARANG menganggapnya sebagai typo skill/spell in-game (misal mengira "Rine" itu "Retri"). Kenali sebagai figur/pro player/streamer komunitas, atau jawab jujur dan santai tanpa mengarang.'
  },

  gaming_general: {
    nicheId: 'gaming_general',
    gameName: 'Gaming & Esports',
    sector: 'gaming',
    lastUpdated: '2026-10-01',
    season: 'General Gaming',
    mechanicsRules: [
      'Ketahui istilah mekanik game: DPS (Damage Per Second), AoE (Area of Effect), CC (Crowd Control), Cooldown (waktu tunggu skill).',
      'Pahami perbedaan koneksi ping tinggi (lag/packet loss) dengan penurunan frame rate (FPS drop/patah-patah hardware).',
      'Clutch adalah kondisi menang dramatis saat tersisa 1 orang melawan banyak musuh.'
    ],
    slangAndMemes: [
      'Beban Tim: Rekan satu tim yang performanya buruk dan merugikan tim.',
      'Rage Quit: Keluar dari game secara tiba-tiba karena sangat emosi.',
      'Gendong / Carry: Membawa tim menuju kemenangan sendirian.',
      'Noob / Bot: Ejekan untuk pemain yang bermain sangat buruk seperti komputer mudah.',
      'Gaskeun / Mabar: Main bareng bersama teman.'
    ],
    metaHeroesSummary: 'Fokus pada gameplay seru, momen lucu, outplay tak terduga, dan reaksi spontan.',
    humorGuidance: 'Tanggap lelucon penonton dengan santai, relasional, dan gunakan istilah gamer Indonesia yang alami.'
  },

  music: {
    nicheId: 'music',
    gameName: 'Music & Acoustic Covers',
    sector: 'music',
    lastUpdated: '2026-10-01',
    season: 'Acoustic & Vocal Covers',
    mechanicsRules: [
      'Pahami istilah musik & pertunjukan akustik: chord, melody, rhythm, vocal range, key/pitch, tempo, fingerstyle, acoustic guitar, strumming pattern, vibrato.',
      'Apresiasi dinamika vokal emosional, transisi nada halus, penghayatan lirik, dan harmonisasi petikan gitar.',
      'Hargai lagu asli dan artis original saat penonton menyebutkan judul lagu atau artis.'
    ],
    slangAndMemes: [
      'Ear Candy / Eargasm: Suara atau aransemen lagu yang sangat enak dan memanjakan telinga.',
      'Goosebumps / Merinding: Reaksi emosional mendalam terhadap vokal atau petikan gitar yang menyentuh.',
      'Chills: Rasa kagum terhadap nada tinggi atau penghayatan lagu.',
      'On Repeat: Lagu diputar berulang-ulang tanpa rasa bosan.',
      'Vibes: Suasana syahdu, santai, atau romantis dari alunan akustik.'
    ],
    metaHeroesSummary: 'Fokus pada musik akustik, pop indie, cover lagu populer, dan apresiasi karya musisi.',
    humorGuidance: 'Beri respon hangat, ramah, mengapresiasi selera musik penonton, WAJIB menggunakan 100% bahasa Inggris santai untuk channel musik Xymphonys (zero Indonesian words), dan DILARANG KERAS menggunakan istilah gaming atau MLBB.'
  },

  general: {
    nicheId: 'general',
    gameName: 'General Content & Entertainment',
    sector: 'general',
    lastUpdated: '2026-10-01',
    season: 'General Entertainment',
    mechanicsRules: [
      'Pahami konteks topik video yang sedang dibahas secara spesifik (musik, edukasi, hiburan, teknologi, dsb.).',
      'Hindari asumsi kaku atau mencampuradukkan topik antar-niche yang tidak relevan.'
    ],
    slangAndMemes: [
      'Keren / Mantap: Apresiasi positif terhadap karya.',
      'Relate Banget: Pengalaman yang dirasakan penonton sesuai dengan isi video.',
      'Next Konten: Permintaan video berikutnya.'
    ],
    metaHeroesSummary: 'Fokus pada keterlibatan penonton yang positif dan apresiatif.',
    humorGuidance: 'Beri respon natural, santai, dan relevan dengan topik video.'
  }
};

/**
 * Pastikan direktori knowledge ada
 */
function ensureKnowledgeDirectory() {
  if (!fs.existsSync(KNOWLEDGE_DIR)) {
    fs.mkdirSync(KNOWLEDGE_DIR, { recursive: true });
  }
}

/**
 * Ambil path file profil knowledge
 */
function getProfilePath(nicheId) {
  ensureKnowledgeDirectory();
  return path.join(KNOWLEDGE_DIR, `${nicheId}.json`);
}

/**
 * Ambil profil pengetahuan untuk niche tertentu.
 * Jika berkas lokal belum ada, tulis profil bawaan.
 */
function getKnowledge(nicheId = 'mlbb') {
  ensureKnowledgeDirectory();
  const filePath = getProfilePath(nicheId);

  if (fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      const builtin = BUILTIN_PROFILES[nicheId];
      // Refresh cached disk profile when built-in profile has newer version or new fields (e.g. esportsAndCreators)
      if (builtin && ((builtin.lastUpdated && (!parsed.lastUpdated || parsed.lastUpdated < builtin.lastUpdated)) || (builtin.esportsAndCreators && !parsed.esportsAndCreators))) {
        const merged = {
          ...builtin,
          ...parsed,
          lastUpdated: builtin.lastUpdated,
          esportsAndCreators: parsed.esportsAndCreators || builtin.esportsAndCreators,
          humorGuidance: builtin.humorGuidance
        };
        try {
          fs.writeFileSync(filePath, JSON.stringify(merged, null, 2), 'utf8');
        } catch (_) {}
        return merged;
      }
      return parsed;
    } catch (e) {
      console.warn(`[knowledge-engine] Gagal membaca ${filePath}, menggunakan default:`, e.message);
    }
  }

  // Gunakan profil bawaan
  const profile = BUILTIN_PROFILES[nicheId] || BUILTIN_PROFILES.general || BUILTIN_PROFILES.mlbb;
  try {
    fs.writeFileSync(filePath, JSON.stringify(profile, null, 2), 'utf8');
  } catch (_) {}
  return profile;
}

/**
 * Deteksi niche secara otomatis dari judul video, komentar, atau preferensi channel
 */
function detectNiche({ videoTitle = '', commentText = '', channelNiche = '' }) {
  if (channelNiche && channelNiche !== 'auto' && (BUILTIN_PROFILES[channelNiche] || fs.existsSync(getProfilePath(channelNiche)))) {
    return channelNiche;
  }

  const combined = `${videoTitle} ${commentText}`.toLowerCase();

  const musicKeywords = [
    'acoustic', 'cover', 'guitar', 'gitar', 'singing', 'vocal', 'lyrics', 'lirik',
    'song', 'lagu', 'musik', 'music', 'chord', 'nada', 'suara', 'ear candy', 'nostalgia', 'sing',
    'stephanie poetri', 'iloveyou3000', 'ed sheeran', 'bruno mars', 'keshi'
  ];

  for (const kw of musicKeywords) {
    if (combined.includes(kw)) {
      return 'music';
    }
  }

  const mlbbKeywords = [
    'mlbb', 'mobile legends', 'retri', 'retribution', 'lord', 'turtle',
    'jungler', 'midlane', 'explane', 'goldlane', 'roamer', 'by one', 'p custom',
    'chou', 'fanny', 'ling', 'hylos', 'hayabusa', 'nana', 'layla', 'miya',
    'franco', 'gusion', 'alucard', 'moskov', 'suyou', 'nolan', 'fredrinn',
    'baxia', 'terizla', 'vexana', 'minion', 'buff merah', 'buff biru', 'indomaret', 'dark system',
    'mpl', 'mdl', 'msc', 'm-series', 'onic', 'rrq', 'evos', 'alter ego', 'bigetron', 'btr',
    'geek fam', 'tlid', 'liquid', 'dewa united', 'rebellion', 'pro player', 'streamer',
    'rine', 'kairi', 'sanz', 'kiboy', 'skylar', 'alberttt', 'oura', 'donkey', 'jonathan liandi',
    'xinnn', 'pascol', 'deankt', 'luminaire', 'antimage', 'brandonkent', 'empetalk', 'watchparty'
  ];

  for (const kw of mlbbKeywords) {
    if (combined.includes(kw)) {
      return 'mlbb';
    }
  }

  if (/game|gameplay|gaming|mabar|ranked|clutch|afk|noob|lag/i.test(combined)) {
    return 'gaming_general';
  }

  return channelNiche && channelNiche !== 'auto' ? channelNiche : 'general';
}

/**
 * Format prompt injection agar dimasukkan ke AI prompt pembuat balasan
 */
function buildKnowledgePromptSection(nicheProfile) {
  if (!nicheProfile) return '';

  const rules = (nicheProfile.mechanicsRules || []).map((r, i) => `${i + 1}. ${r}`).join('\n');
  const memes = (nicheProfile.slangAndMemes || []).map(m => `• ${m}`).join('\n');
  const esportsSection = Array.isArray(nicheProfile.esportsAndCreators) && nicheProfile.esportsAndCreators.length > 0
    ? `\n3. EKOSISTEM LUAR GAME (PRO PLAYER, STREAMER, CASTER & ESPORTS):\n${nicheProfile.esportsAndCreators.map(e => `• ${e}`).join('\n')}\n`
    : '';

  return `
---
PENGETAHUAN KHUSUS GAME & EKOSISTEM (${nicheProfile.gameName} — Update ${nicheProfile.lastUpdated || 'Terbaru'}):
1. ATURAN MEKANIK GAME (DILARANG SALAH SECARA LOGIKA GAME):
${rules}

2. ISTILAH SLANG & MEME RESMI KOMUNITAS:
${memes}
${esportsSection}
4. RINGKASAN META HERO & SITUASI:
${nicheProfile.metaHeroesSummary || 'Fokus pada gameplay hero lincah dan rotasi objektif.'}

5. PANDUAN LOGIKA HUMOR & JOKES:
${nicheProfile.humorGuidance || 'Buat lelucon yang akurat secara mekanik game agar terdengar seperti pemain veteran pro.'}
---
`;
}

/**
 * Riset dan update profil knowledge menggunakan AI (dijalankan tiap 5 hari atau on-demand)
 */
async function updateKnowledge(nicheId = 'mlbb', userId = null) {
  const { callGeminiWithFallback } = require('./metadata-ai');
  const current = getKnowledge(nicheId);

  console.log(`[knowledge-engine] 🔄 Memulai riset patch/meta otomatis untuk ${current.gameName} (${nicheId})...`);

  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const monthName = now.toLocaleString('id-ID', { month: 'long', year: 'numeric' });

  const prompt = `Kamu adalah analis gaming dan pro player Mobile Legends: Bang Bang (MLBB).
Lakukan riset patch, meta hero, mekanik game, dan humor komunitas gamer Indonesia untuk periode ${monthName} (${dateStr}).

WAJIB FORMAT JSON MURNI TANPA MARKDOWN BACKTICKS dengan struktur berikut:
{
  "nicheId": "${nicheId}",
  "gameName": "${current.gameName}",
  "sector": "gaming",
  "lastUpdated": "${dateStr}",
  "season": "Season Berjalan ${now.getFullYear()}",
  "mechanicsRules": [
    "Aturan retri (Retribution HANYA untuk jungle/lord/turtle/hero, TIDAK BISA ke minion)",
    "Aturan jungle penalty di minion 5 menit awal",
    "Aturan custom room / p custom (1v1 by one)",
    "Timing Turtle dan Lord (Enhanced/Luminous)",
    "Aturan spell dan item counter penting"
  ],
  "slangAndMemes": [
    "Retri Indomaret (ejekan retri gagal/kalah)",
    "Adu Retri (duel retri objektif)",
    "Dark System Moonton (dapat tim beban beruntun)",
    "Buta Map (tidak liat map)",
    "Turu (tidur/mati konyol)",
    "Genset (suara dengkuran di mic)",
    "Recall-recall (taunting musuh)"
  ],
  "metaHeroesSummary": "Daftar hero tier S / paling populer di patch saat ini per role (Jungler, Midlane, Goldlane, Roam, Explane)",
  "esportsAndCreators": [
    "Daftar pro player MPL/MDL/internasional populer saat ini (termasuk Rine, Kairi, Sanz, Kiboy, Skylar, dll)",
    "Daftar streamer, ex-pro, caster, dan konten kreator MLBB Indonesia populer (Oura, Donkey, Jonathan Liandi, Xinnn, Pascol, DeanKT, dll)",
    "Daftar tim esports dan istilah skena luar game (MPL, MSC, ONIC, RRQ, EVOS, Alter Ego, BTR, Geek Fam, TLID, farewell, scrim, watchparty, dll)"
  ],
  "humorGuidance": "Panduan membuat celetukan yang nyambung dengan fakta game dan ekosistem esports/streamer MLBB, serta larangan menganggap nama pro player/streamer sebagai typo skill in-game"
}

Pastikan aturan mekanik akurat 100% dan tidak ada kesalahan logika game!`;

  try {
    const rawResponse = await callGeminiWithFallback(prompt, userId, 1000);
    let cleaned = (rawResponse || '').trim();
    if (cleaned.startsWith('```json')) cleaned = cleaned.slice(7);
    if (cleaned.startsWith('```')) cleaned = cleaned.slice(3);
    if (cleaned.endsWith('```')) cleaned = cleaned.slice(0, -3);
    cleaned = cleaned.trim();

    const parsed = JSON.parse(cleaned);

    if (parsed && Array.isArray(parsed.mechanicsRules) && Array.isArray(parsed.slangAndMemes)) {
      const filePath = getProfilePath(nicheId);
      fs.writeFileSync(filePath, JSON.stringify(parsed, null, 2), 'utf8');
      console.log(`[knowledge-engine] ✅ Profil pengetahuan ${current.gameName} berhasil diperbarui per ${dateStr}!`);
      logSuccess('knowledge', 'knowledge.sync_success', `Knowledge profile for ${current.gameName} successfully updated (${parsed.mechanicsRules.length} rules, ${parsed.slangAndMemes.length} slang items)`, {
        nicheId,
        lastUpdated: dateStr
      });
      return { success: true, profile: parsed };
    }
    throw new Error('Format JSON tidak sesuai skema');
  } catch (err) {
    console.warn(`[knowledge-engine] Gagal memperbarui knowledge via AI (${err.message}). Menggunakan profil bawaan.`);
    logWarn('knowledge', 'knowledge.sync_fail', `Failed to update knowledge profile via AI: ${err.message}. Retaining active profile.`);
    return { success: false, error: err.message, profile: current };
  }
}

/**
 * Sinkronisasi semua profil (Dipanggil oleh scheduler setiap 5 hari)
 */
async function syncAllKnowledgeProfiles(userId = null) {
  console.log('[knowledge-engine] 🗓️ Menjalankan siklus berkala (tiap 5 hari) pembaruan pengetahuan game...');
  const results = {};
  for (const nicheId of Object.keys(BUILTIN_PROFILES)) {
    try {
      results[nicheId] = await updateKnowledge(nicheId, userId);
    } catch (e) {
      results[nicheId] = { success: false, error: e.message };
    }
  }
  return results;
}

/**
 * Daftar semua profil yang tersedia
 */
function listProfiles() {
  ensureKnowledgeDirectory();
  const profiles = [];
  for (const id of Object.keys(BUILTIN_PROFILES)) {
    const prof = getKnowledge(id);
    profiles.push({
      nicheId: prof.nicheId,
      gameName: prof.gameName,
      sector: prof.sector,
      lastUpdated: prof.lastUpdated,
      rulesCount: prof.mechanicsRules?.length || 0,
      slangCount: prof.slangAndMemes?.length || 0
    });
  }
  return profiles;
}

module.exports = {
  getKnowledge,
  detectNiche,
  buildKnowledgePromptSection,
  updateKnowledge,
  syncAllKnowledgeProfiles,
  listProfiles,
  BUILTIN_PROFILES
};
