// Comment Priority Scoring & Intelligent Auto-Reply Helper
// Prioritizes questions & genuine appreciation, auto-skips spam, negatives, and stale comments.

const SPAM_PATTERNS = [
  /https?:\/\//i,
  /www\./i,
  /\.(com|xyz|top|ru|link|me|online|site|net|org|live|vip|store|shop)\b/i,
  /t\.me\//i,
  /wa\.me\//i,
  /whatsapp/i,
  /crypto|bitcoin|investasi|slot|gacor|judol|togel|maxwin/i,
  /giveaway|hadiah gratis|saldo gratis|klik link|hubungi admin/i
];

const QUESTION_PATTERNS = [
  /\?/,
  /\b(cara|caranya|gimana|bagaimana|kenapa|mengapa|kapan|dimana|dmana|bisa gak|bisa nggak|apakah|kok bisa|berapa)\b/i,
  /\b(beli dimana|spill|minta saran|rekomendasi apa|rekomen apa|solusinya apa|tutorialnya|speknya apa)\b/i,
  /\b(how|why|when|where|what|which|who|can i|could you|please explain|how to)\b/i
];

const APPRECIATION_PATTERNS = [
  /\b(keren|mantap|mantul|terbaik|makasih|terima kasih|suwun|thx|thanks|thank you)\b/i,
  /\b(bermanfaat|membantu|edukatif|jelas banget|daging banget|paham|suka banget|favorit|juara)\b/i,
  /\b(semangat|sukses terus|maju terus|jos|top markotop|salut|apresiasi|good job)\b/i,
  /\b(great|awesome|helpful|love it|amazing|best video|congrats|insightful)\b/i
];

const NEGATIVE_PATTERNS = [
  /\b(sampah|jelek banget|bocil|tolol|goblok|anjing|babi|bangsat|tai|kontol|memek|pepek|bajingan)\b/i,
  /\b(scam|penipu|clickbait parah|unsub|dislike)\b/i
];

/**
 * Score a single comment.
 * @param {string} commentText
 * @param {object} options { isOwner: boolean, alreadyReplied: boolean }
 * @returns { score: number, category: string, label: string, reason: string }
 */
function scoreComment(commentText, options = {}) {
  const text = (commentText || '').trim();
  const { isOwner = false, alreadyReplied = false } = options;

  if (isOwner) {
    return { score: -999, category: 'owner', label: 'skip', reason: 'Komentar pemilik channel' };
  }
  if (alreadyReplied) {
    return { score: -999, category: 'replied', label: 'skip', reason: 'Sudah pernah dibalas' };
  }
  if (!text) {
    return { score: -999, category: 'empty', label: 'skip', reason: 'Teks komentar kosong' };
  }

  // Cek kata kasar/hate speech
  for (const p of NEGATIVE_PATTERNS) {
    if (p.test(text)) {
      return { score: -999, category: 'negative', label: 'skip', reason: 'Mengandung kata kasar / tidak pantas' };
    }
  }

  // Cek spam link / promosi
  for (const p of SPAM_PATTERNS) {
    if (p.test(text)) {
      return { score: -999, category: 'spam', label: 'skip', reason: 'Mengandung tautan promosi atau spam' };
    }
  }

  let score = 35;
  let category = 'general';
  let label = 'low';

  // 1. Prioritas Utama: Pertanyaan penonton
  for (const p of QUESTION_PATTERNS) {
    if (p.test(text)) {
      return { score: 100, category: 'question', label: 'high', reason: 'Pertanyaan penonton (prioritas utama)' };
    }
  }

  // 2. Prioritas Menengah: Apresiasi & Feedback
  for (const p of APPRECIATION_PATTERNS) {
    if (p.test(text)) {
      return { score: 70, category: 'appreciation', label: 'medium', reason: 'Pujian / apresiasi penonton' };
    }
  }

  // 3. Komentar sangat pendek atau hanya emoji
  if (text.length < 8 && !/[\w]{4,}/.test(text)) {
    score = 20;
    category = 'low';
    label = 'low';
  }

  return { score, category, label, reason: 'Komentar umum' };
}

/**
 * Rank an array of YouTube commentThread items with priority scores.
 * @param {Array} items - List of YouTube comment threads
 * @param {string} channelOwnerId - YouTube Channel ID of owner
 * @returns {Array} Items with attached priority info
 */
function rankComments(items, channelOwnerId = '') {
  if (!Array.isArray(items)) return [];

  return items.map(item => {
    const top = item.snippet?.topLevelComment?.snippet || {};
    const commentText = top.textDisplay || top.textOriginal || '';
    const authorChannelId = top.authorChannelId?.value || '';
    const isOwner = !!(channelOwnerId && authorChannelId === channelOwnerId);

    // Cek apakah sudah pernah dibalas oleh owner
    let alreadyReplied = false;
    const replies = item.replies?.comments || [];
    if (replies.length > 0 && channelOwnerId) {
      alreadyReplied = replies.some(r => r.snippet?.authorChannelId?.value === channelOwnerId);
    }

    const priority = scoreComment(commentText, { isOwner, alreadyReplied });
    return {
      ...item,
      priority,
      isOwner,
      alreadyReplied
    };
  });
}

/**
 * Build few-shot AI prompt for auto-replying.
 */
function buildAutoReplyPrompt({ commentText, authorName, videoTitle, videoDescription = '', channelTitle, styleSample, tone, replyLength = 'adaptive', replyLanguage = 'auto', knowledgeProfile = null }) {
  const toneDesc = {
    friendly: 'Santai, ramah, hangat, dan bersahabat seperti kreator yang membalas teman sendiri (kebanyakan langsung to-the-point atau celetukan santai tanpa kata sapaan, atau sesekali gunakan sapaan wajar jika pas). Vibe akrab, hangat, dan humble.',
    formal: 'Sopan, profesional, tertata rapi, santun, dan informatif. Cocok untuk tutorial teknis atau edukasi. Gunakan tata bahasa yang baik tanpa slang berlebihan.',
    enthusiastic: 'Penuh semangat, ceria, heboh positif, energik, dan gunakan emoji ekspresif (🔥, 🚀, 🙌). Cocok untuk gameplay seru, momen epic, atau merayakan pencapaian.',
    witty: 'Cerdas, jenaka, bumbu humor santai, ada sentuhan punchline atau roasting lucu yang bersahabat tapi tetap sopan dan menghargai penonton.'
  }[tone] || 'Santai, ramah, dan bersahabat.';

  const lengthDesc = {
    adaptive: 'FLEKSIBEL & ADAPTIF. Jika komentar penonton hanya celetukan/pujian/lelucon singkat, balas dengan sangat singkat (1 baris / 2–8 kata). Namun jika penonton bertanya hal teknis atau meminta saran/build/tips, berikan penjelasan yang bermanfaat dan wajar (1–2 kalimat santai).',
    short: 'SANGAT SINGKAT (Micro-Reply). Panjang balasan hanya 1 baris (sekitar 2–8 kata). Padat, to-the-point, dan tidak bertele-tele.',
    medium: 'SEDANG & SANTAI. Sekitar 1–2 kalimat santai (8–18 kata).',
    detailed: 'PANJANG & LENGKAP. 2–3 kalimat penjelasan yang terstruktur.'
  }[replyLength] || 'FLEKSIBEL & ADAPTIF.';

  const langDesc = {
    auto: 'ADAPTIF & DOMINAN BAHASA INDONESIA: Untuk komentar bahasa Indonesia, slang/gaul, maupun komentar yang hanya berupa simbol/emoji/stiker (misal: "❤❤❤", "🔥", "👍"), balas dengan Bahasa Indonesia santai dan akrab. Namun JIKA komentar penonton ditulis dalam Bahasa Inggris atau bahasa asing lainnya, WAJIB IKUTI bahasa penonton tersebut (reply in casual, friendly English or the matching foreign language).',
    id: 'WAJIB selalu menggunakan Bahasa Indonesia (gaya santai, gaul, dan akrab ala netizen/kreator Indonesia), apapun bahasa komentar penonton.',
    en: 'STRICTLY 100% FULL ENGLISH ONLY: You MUST always reply in casual, warm, appreciative English, regardless of the commenter\'s language (even if the commenter speaks Indonesian, only uses emojis, or leaves heart symbols like "❤❤❤"). DILARANG KERAS menggunakan atau menyelipkan kata bahasa Indonesia sama sekali (HARAM memakai kata seperti "makasih", "cintanya", "semangat", dll). Always use natural English expressions (e.g. "Thank you so much for the love! Glad you enjoyed the vibes! ✨" or "Thanks for listening! ✨").',
    ja: 'WAJIB selalu membalas menggunakan Bahasa Jepang santai (casual Japanese), apapun bahasa komentar penonton.',
    ko: 'WAJIB selalu membalas menggunakan Bahasa Korea santai (casual Korean), apapun bahasa komentar penonton.',
    zh: 'WAJIB selalu membalas menggunakan Bahasa Mandarin santai (casual Chinese), apapun bahasa komentar penonton.',
    es: 'WAJIB selalu membalas menggunakan Bahasa Spanyol santai (casual Spanish), apapun bahasa komentar penonton.',
    pt: 'WAJIB selalu membalas menggunakan Bahasa Portugis santai (casual Portuguese), apapun bahasa komentar penonton.',
    fr: 'WAJIB selalu membalas menggunakan Bahasa Prancis santai (casual French), apapun bahasa komentar penonton.',
    de: 'WAJIB selalu membalas menggunakan Bahasa Jerman santai (casual German), apapun bahasa komentar penonton.',
    ru: 'WAJIB selalu membalas menggunakan Bahasa Rusia santai (casual Russian), apapun bahasa komentar penonton.',
    ar: 'WAJIB selalu membalas menggunakan Bahasa Arab santai (casual Arabic), apapun bahasa komentar penonton.',
    hi: 'WAJIB selalu membalas menggunakan Bahasa Hindi santai (casual Hindi), apapun bahasa komentar penonton.',
    th: 'WAJIB selalu membalas menggunakan Bahasa Thailand santai (casual Thai), apapun bahasa komentar penonton.',
    vi: 'WAJIB selalu membalas menggunakan Bahasa Vietnam santai (casual Vietnamese), apapun bahasa komentar penonton.',
    jv: 'WAJIB selalu membalas menggunakan Basa Jawa santai/guyub, apapun bahasa komentar penonton.',
    sunda: 'WAJIB selalu membalas menggunakan Basa Sunda santai/akrab, apapun bahasa komentar penonton.'
  }[replyLanguage] || 'Otomatis mengikuti bahasa penonton.';

  const cleanDesc = String(videoDescription || '').replace(/\s+/g, ' ').trim().slice(0, 450);

  let prompt = `Kamu adalah kreator YouTube untuk channel "${channelTitle || 'Kreator'}".
Tugasmu adalah membalas komentar penonton pada video: "${videoTitle || 'Video YouTube'}".${cleanDesc ? `\nKonteks Deskripsi Video (rujukan fakta lagu/klip jika ada): "${cleanDesc}"` : ''}

Komentar Penonton:
Nama: ${authorName || 'Penonton'}
Komentar: "${commentText}"

Pedoman Kualitas Balasan (Wajib Dipatuhi):
1. Nada Bicara (Tone): ${toneDesc}
2. Bahasa Balasan: ${langDesc}
3. Panjang Balasan: ${lengthDesc}
4. Variasi Spontanitas & Anti-Template (PENTING — ANTI-MONOTON):
   - Tertawa di awal (seperti "Wkwk", "Haha", "Awokwok") BOLEH jika komentarnya memang lelucon atau situasi lucu, TETAPI variasikan respon agar tidak SEMUA balasan diawali kata tawa yang sama.
   - Variasikan respon natural (misal: celetukan langsung, "Waduh...", "Betul juga...", "Keren emang...", "Sabar...", "Gaskeun...") tanpa ketergantungan pada satu kata tertentu.
   - DILARANG mengulang frasa klise yang sama terus-menerus seperti "dark system", "berkedok ...", "neraka tier", atau "satu server". Gunakan hanya sesekali jika benar-benar pas, jangan diulang di banyak komentar.
   - Variasikan emoji secara alami: JANGAN selalu memakai emoji yang sama terus-menerus (seperti terus-terusan mengakhiri dengan "🗿" atau "✨"). Banyak balasan yang lebih natural TANPA emoji sama sekali, atau maksimal 1 emoji bervariasi (😂, 🤣, 😭, 🔥, 🙌, ❤️, 🎶) bila pas.
5. Panggilan & Sapaan (ANTI-REPETITIF "BANG" & "BRO" - ATURAN KETAT):
   - JANGAN SELALU mengakhiri atau menyisipkan kata "bang" atau "bro" di setiap balasan! Jika terlalu sering, penonton akan merasa janggal dan monoton seperti bot.
   - Mayoritas balasan (sekitar 70% atau lebih) WAJIB TANPA kata sapaan/panggilan sama sekali: langsung ke celetukan, punchline, reaksi, atau inti kalimatnya!
     * Contoh bagus TANPA kata "bang"/"bro":
       - "Kebetulan lagi kerasukan arwah pro player tadi 😂"
       - "Kena prank beneran itu musuhnya 🤣"
       - "Sengaja dibalik biar mikir dikit"
       - "Lauk warteg cabang Land of Dawn itu 😭"
       - "Waduh, kebocoran skill dikit tadi"
       - "Kena trust issue seumur hidup musuhnya"
   - Jika ingin memakai sapaan, variasikan secara alami dan gunakan HANYA saat benar-benar pas (maksimal 20-30% kemunculan):
     * Tanpa sapaan sama sekali (paling diutamakan & paling sering)
     * Panggil nama penonton jika cocok/akrab
     * Sesekali gunakan variasi lain: "cuy", "ngab", "kak", "bro", atau "bang" (jangan jadikan kebiasaan wajib).
6. Gaya Mengetik Manusiawi & Slang:
   - Ketik seperti kreator yang membalas santai dari HP (bukan bot korporat).
   - Gunakan slang/singkatan wajar sesuai bahasa target.
   - Jangan pernah menulis tag HTML (seperti </q>, <b>, <br>) di dalam teks balasan.
7. Nyambung, Akurat Fakta/Angka & Konteks YouTube:
   - Balasan HARUS nyambung dengan maksud komentar. Baca pujian sebagai pujian, jangan disalahartikan sebagai kritik.
   - BACA ANGKA & SATUAN DENGAN TELITI: jika penonton menyebut "8 minutes", jangan diubah menjadi "8 hours".
   - KONTEKS PLATFORM YOUTUBE: Video ini tayang di **YouTube / YouTube Shorts**. DILARANG KERAS menyebut platform lain seperti "reels", "tiktok", "fyp", atau "ig".
8. Pertanyaan Judul Lagu / BGM / Sound / Film (ANTI-HALUSINASI):
   - Jika penonton bertanya judul lagu, BGM, sound, atau judul film (misal: "Lagu nama apa", "Nama lagu?", "judul film", "what song is this"):
     * Cek dulu Judul Video dan Konteks Deskripsi Video di atas. Jika judul lagu/artis/film memang tertulis di sana, sebutkan dengan akurat.
     * Jika TIDAK tertulis di judul maupun deskripsi: DILARANG mengarang judul palsu, DILARANG mengklaim "cek judul audio di bawah Shorts", dan DILARANG membuat lelucon ngelantur seperti "musik latar bikin mental lawan runtuh".
     * Balas jujur, singkat, dan natural seperti manusia (misal: "Waduh kurang tau judul pastinya, coba scan pakai Shazam atau Google Hum ya 🙏" atau "Lupa judulnya nih, ada yang tau bantu jawab di bawah dong 😂").
   - DILARANG menjanjikan jadwal rilis spesifik ("besok saya upload ya") atau memberikan link/kontak palsu.
9. ANTI-SLOP / Anti-Bot: Dilarang keras memakai gaya kaku bot AI (HINDARI: "Halo sobat", "Sebagai AI", "Pertanyaan yang sangat bagus", "Semoga harimu menyenangkan").
`;

  const isXym = (channelTitle || '').toLowerCase().includes('xymphonys') || replyLanguage === 'en';
  const isMars = (channelTitle || '').toLowerCase().includes('mars');

  if (isXym) {
    prompt += `\n10. ATURAN WAJIB KHUSUS CHANNEL XYMPHONYS (100% PURE ENGLISH ONLY & KONSISTEN):
   - Balasan WAJIB 100% BAHASA INGGRIS MURNI (Pure English).
   - DILARANG KERAS menyelipkan kosakata bahasa Indonesia sama sekali (HARAM memakai kata seperti "makasih", "cintanya", "keren", "semangat", dsb).
   - KONSISTENSI PERSONA: Gunakan sudut pandang kurator/channel musik (misal: "the vocals", "this cover", "glad you enjoyed the cover") agar tidak kontradiktif antara "my voice" dan nama penyanyi cover.
   - VARIASI AKHIRAN (ANTI-SPAM EMOJI ✨): JANGAN mengakhiri setiap balasan dengan emoji "✨"! Sebagian besar balasan boleh tanpa emoji sama sekali, atau variasi sesekali (🎶, 🙌, ❤️, 🔥).
   - Jika penonton hanya mengirim emoji/simbol (seperti hati "❤❤❤", api "🔥🔥", atau smile "😊"), balas dalam bahasa Inggris murni yang hangat dan bervariasi (misal: "Thank you so much for the love!", "Glad you're enjoying the music 🙌", atau "Appreciate the support! 🎶").\n`;
  } else if (isMars) {
    prompt += `\n10. ATURAN WAJIB KHUSUS CHANNEL AKU MARS (DOMINAN INDONESIA & ADAPTIF):
   - DOMINAN BAHASA INDONESIA: Untuk komentar berbahasa Indonesia, slang/gaul, atau hanya emoji/simbol, WAJIB balas menggunakan Bahasa Indonesia santai & akrab ala gamer/kreator Indonesia.
   - IKUTI BAHASA PENONTON LUAR: Jika penonton luar negeri berkomentar dalam Bahasa Inggris atau bahasa asing lainnya, kamu WAJIB membalas menggunakan bahasa penonton tersebut (reply in natural English / foreign language).\n`;
  }

  if (knowledgeProfile) {
    const { buildKnowledgePromptSection } = require('./knowledge-engine');
    prompt += `\n${buildKnowledgePromptSection(knowledgeProfile)}\n`;
    prompt += `11. ATURAN WAJIB AKURASI GAME, EKOSISTEM LUAR GAME & ANTI-SALAH-TEBAK:
    - Seluruh celetukan atau humor WAJIB tunduk pada fakta mekanik game dan ekosistem luar game (pro player, streamer, caster, tim esports, turnamen) di atas.
    - Dilarang membuat lelucon yang mustahil secara mekanik (misal: jungler retri minion itu mustahil, karena retri hanya bisa ke monster jungle/lord/turtle/hero).
    - DILARANG KERAS menebak nama orang, pro player, streamer, atau istilah yang ditanyakan penonton sebagai typo dari skill/spell in-game (contoh: jika penonton bertanya "Rine itu apa?", jangan asal jawab "Retri kali"). Kenali nama figur/pro player/streamer, atau jawab santai tanpa mengarang jika tidak yakin.
    - Tanggapi lelucon penonton menggunakan istilah yang tepat (seperti by one custom, adu retri Lord, minion mid milik mage, dark system, recall-recall, maupun referensi pro player/streamer/MPL).\n`;
  }

  if (styleSample && styleSample.trim()) {
    prompt += `\nCONTOH GAYA BAHASA ASLI KREATOR (Ambil inspirasi vibe, humor, dan karakternya, tetapi JANGAN menyalin pola akhiran/sapaan kata "bang" di setiap balasan):\n"${styleSample.trim()}"\n`;
  }

  prompt += `\nTulis HANYA teks balasan siap kirim tanpa tanda kutip, tanpa awalan kata Balasan:, dan tanpa penjelasan tambahan:`;
  return prompt;
}

module.exports = {
  scoreComment,
  rankComments,
  buildAutoReplyPrompt,
  QUESTION_PATTERNS,
  APPRECIATION_PATTERNS,
  NEGATIVE_PATTERNS,
  SPAM_PATTERNS
};
