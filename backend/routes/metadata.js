// Routes: Metadata (generate AI, template apply, batch apply, categories)
const express = require('express');
const router = express.Router();
const db = require('../db/database');
const path = require('path');
const metadataAI = require('../services/metadata-ai');
const { effectiveUserId } = require('../middleware/ownership');

// Kategori YouTube (32 kategori resmi)
const YOUTUBE_CATEGORIES = [
  { id: '1', name: 'Film & Animation' },
  { id: '2', name: 'Autos & Vehicles' },
  { id: '10', name: 'Music' },
  { id: '15', name: 'Pets & Animals' },
  { id: '17', name: 'Sports' },
  { id: '19', name: 'Travel & Events' },
  { id: '20', name: 'Gaming' },
  { id: '22', name: 'People & Blogs' },
  { id: '23', name: 'Comedy' },
  { id: '24', name: 'Entertainment' },
  { id: '25', name: 'News & Politics' },
  { id: '26', name: 'Howto & Style' },
  { id: '27', name: 'Education' },
  { id: '28', name: 'Science & Tech' },
  { id: '29', name: 'Nonprofits & Activism' }
];

router.use((req, res, next) => {
  if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
    const originalJson = res.json;
    res.json = function(body) {
      res.json = originalJson;
      const ret = res.json(body);
      // /regenerate tidak lagi mengubah DB (hasil hanya dikembalikan ke UI),
      // jadi tidak perlu memicu re-render daftar task.
      const skipEmit = req.path === '/generate-template' || req.path.startsWith('/regenerate/');
      if (!skipEmit && res.statusCode >= 200 && res.statusCode < 300) {
        const io = req.app.get('io');
        const taskId = req.params.taskId;
        const task = taskId ? db.prepare('SELECT user_id FROM tasks WHERE id=?').get(taskId) : null;
        const requestOwnerId = effectiveUserId(req);
        const batchTask = req.params.batchId
          ? (requestOwnerId
              ? db.prepare('SELECT user_id FROM tasks WHERE batch_id=? AND user_id=? LIMIT 1').get(req.params.batchId, requestOwnerId)
              : db.prepare('SELECT user_id FROM tasks WHERE batch_id=? LIMIT 1').get(req.params.batchId))
          : null;
        const ownerId = task?.user_id ?? batchTask?.user_id ?? req.user?.id ?? req.apiKey?.user_id;
        if (io && ownerId != null) io.to(`user:${ownerId}`).emit('tasks:updated');
      }
      return ret;
    };
  }
  next();
});

// Daftar kategori YouTube
router.get('/categories', (req, res) => {
  res.json(YOUTUBE_CATEGORIES);
});

// Derive konteks placeholder dari task
// nomorStart: offset awal untuk {NUMBER} (default 1)
function deriveTaskContext(task, nomorStart = 1) {
  const fileName = path.basename(task.source_path);
  const channel = task.channel_id ? db.prepare('SELECT title FROM channels WHERE id=?').get(task.channel_id) : null;
  const channelName = channel?.title || '';

  let number = nomorStart;
  if (task.batch_id) {
    const batchTasks = db.prepare('SELECT id FROM tasks WHERE batch_id=? AND user_id=? ORDER BY sort_order ASC, id ASC').all(task.batch_id, task.user_id);
    const idx = batchTasks.findIndex(t => t.id === task.id);
    if (idx >= 0) number = nomorStart + idx;
  }

  const cat = YOUTUBE_CATEGORIES.find(c => c.id === (task.category_id || '22'));
  const category = cat ? cat.name : '';

  return { fileName, channelName, number, category, duration: '' };
}

const { checkAiLimit, getLimitForUser } = require('../middleware/planCheck');
const { getUsage } = require('./billing');

// Ringkasan kuota AI setelah increment, untuk ditampilkan sebagai toast di UI.
// Admin / API key tanpa user → unlimited (-1).
function aiUsageInfo(userId) {
  if (!userId) return { ai_used: 0, ai_limit: -1 };
  try {
    return {
      ai_used: getUsage(userId).ai_generates || 0,
      ai_limit: getLimitForUser(userId, 'ai')
    };
  } catch (e) {
    return { ai_used: 0, ai_limit: -1 };
  }
}

// Generate metadata AI (standalone, tanpa task)
router.post('/generate', checkAiLimit, async (req, res) => {
  try {
    const { fileName, channelName, category, language, niche } = req.body;
    const userId = req.user?.id || req.apiKey?.user_id;
    const result = await metadataAI.generateMetadata({
      fileName: fileName || 'Video',
      channelName: channelName || '',
      category: category || 'General',
      language: language || 'id',
      niche: niche || '',
      userId: userId
    });
    res.json({ ...result, usage: aiUsageInfo(userId) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Generate metadata AI untuk task
router.post('/generate/:taskId', checkAiLimit, async (req, res) => {
  try {
    const userId = effectiveUserId(req);
    const task = userId
      ? db.prepare('SELECT * FROM tasks WHERE id=? AND user_id=?').get(req.params.taskId, userId)
      : db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.taskId);
    if (!task) return res.status(404).json({ error: 'Task tidak ditemukan' });

    const { currentTitle, currentDesc, currentTags, language: reqLang } = req.body || {};
    const ctx = deriveTaskContext(task);

    const lang = reqLang
      || task.metadata_language
      || db.prepare('SELECT value FROM settings WHERE key=?').get('default_language')?.value
      || 'id';
    
    let presetIdx = null;
    try {
      const opts = JSON.parse(task.render_options || '{}');
      presetIdx = opts.footer_preset_index;
    } catch (err) {}
    // Tidak ada preset dipilih → disclaimer general saja (bukan social global)
    if (presetIdx === null || presetIdx === undefined || presetIdx === '') presetIdx = 'none';

    const result = await metadataAI.generateMetadata({
      fileName: ctx.fileName,
      channelName: ctx.channelName,
      category: ctx.category,
      language: lang,
      currentTitle, currentDesc, currentTags,
      userId: task.user_id,
      presetIdx
    });

    if (userId) {
      db.prepare(`UPDATE tasks SET metadata_title=?, metadata_description=?, metadata_tags=?,
                  category_id=COALESCE(?,category_id), metadata_mode='ai' WHERE id=? AND user_id=?`)
        .run(result.title, result.description, result.tags, task.category_id || null, task.id, userId);
    } else {
      db.prepare(`UPDATE tasks SET metadata_title=?, metadata_description=?, metadata_tags=?,
                  category_id=COALESCE(?,category_id), metadata_mode='ai' WHERE id=?`)
        .run(result.title, result.description, result.tags, task.category_id || null, task.id);
    }
    
    const clientUserId = req.user?.id || req.apiKey?.user_id;
    res.json({ ...result, usage: aiUsageInfo(clientUserId) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Generate ulang satu field. Menggunakan checkAiLimit karena tetap memanggil AI
// (Gemini) sehingga wajib menghormati & mencatat kuota ai_generates.
router.post('/regenerate/:taskId/:field', checkAiLimit, async (req, res) => {
  try {
    const userId = effectiveUserId(req);
    const task = userId
      ? db.prepare('SELECT * FROM tasks WHERE id=? AND user_id=?').get(req.params.taskId, userId)
      : db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.taskId);
    if (!task) return res.status(404).json({ error: 'Task tidak ditemukan' });
    const field = req.params.field;
    if (!['title', 'description', 'tags'].includes(field)) {
      return res.status(400).json({ error: 'Field tidak valid' });
    }
    const { currentTitle, currentDesc, currentTags, language: reqLang, footer_preset_index: reqFooterPreset } = req.body || {};
    const ctx = deriveTaskContext(task);

    const lang = reqLang
      || task.metadata_language
      || db.prepare('SELECT value FROM settings WHERE key=?').get('default_language')?.value
      || 'id';

    // Prioritaskan preset yang dipilih user di modal (body) agar hasil regenerate
    // langsung mengikuti pilihan terbaru, bukan nilai lama yang tersimpan di DB.
    let footerPresetIndex = null;
    if (reqFooterPreset !== undefined && reqFooterPreset !== null) {
      footerPresetIndex = reqFooterPreset;
    } else if (task.render_options) {
      try {
        const ro = JSON.parse(task.render_options);
        footerPresetIndex = ro.footer_preset_index;
      } catch (e) {}
    }
    // Tidak ada preset dipilih → disclaimer general saja (bukan social global)
    if (footerPresetIndex === null || footerPresetIndex === undefined || footerPresetIndex === '') footerPresetIndex = 'none';

    const value = await metadataAI.regenerateField(field, {
      fileName: ctx.fileName,
      channelName: ctx.channelName,
      category: ctx.category,
      language: lang,
      currentTitle, currentDesc, currentTags,
      userId: task.user_id,
      footer_preset_index: footerPresetIndex
    });

    // Regenerate TIDAK menyimpan ke DB. Nilai baru hanya dikembalikan ke UI;
    // perubahan baru persist saat user menekan tombol "Simpan" (PUT /tasks/:id),
    // konsisten dengan field lain seperti Channel & Privacy.
    const clientUserId = req.user?.id || req.apiKey?.user_id;
    res.json({ field, value, usage: aiUsageInfo(clientUserId) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Apply template ke seluruh batch — HARUS sebelum /template/:taskId
router.post('/template/batch/:batchId', async (req, res) => {
  try {
    const { templateId, vars, nomorStart } = req.body;
    const userId = effectiveUserId(req);
    const template = userId
      ? db.prepare('SELECT * FROM templates WHERE id=? AND (user_id=? OR user_id IS NULL)').get(templateId, userId)
      : db.prepare('SELECT * FROM templates WHERE id=?').get(templateId);
    if (!template) return res.status(404).json({ error: 'Template tidak ditemukan' });
    const tasks = userId
      ? db.prepare('SELECT * FROM tasks WHERE batch_id=? AND user_id=? ORDER BY sort_order ASC, id ASC').all(req.params.batchId, userId)
      : db.prepare('SELECT * FROM tasks WHERE batch_id=? ORDER BY sort_order ASC, id ASC').all(req.params.batchId);
    if (tasks.length === 0) return res.status(404).json({ error: 'Batch tidak ditemukan atau kosong' });

    const start = nomorStart || 1;
    const results = [];
    const defaultLang = db.prepare('SELECT value FROM settings WHERE key=?').get('default_language')?.value || 'id';

    const updatesList = [];
    for (const task of tasks) {
      const ctx = deriveTaskContext(task, start);
      const allVars = { ...vars, custom1: template.custom1, custom2: template.custom2, ...ctx };
      
      let titleTpl = template.title || '';
      let descTpl = template.description || '';
      let tagsTpl = template.tags || '';

      if (titleTpl.includes('{AI_GEN}') || descTpl.includes('{AI_GEN}') || tagsTpl.includes('{AI_GEN}')) {
        if (metadataAI.hasApiKey(task.user_id)) {
          try {
            const lang = task.metadata_language || defaultLang;
            const aiMeta = await metadataAI.generateMetadata({
              fileName: ctx.fileName,
              channelName: ctx.channelName,
              category: ctx.category,
              language: lang,
               userId: task.user_id
            });
            titleTpl = titleTpl.replace(/{AI_GEN}/g, aiMeta.title || '');
            descTpl = descTpl.replace(/{AI_GEN}/g, aiMeta.description || '');
            tagsTpl = tagsTpl.replace(/{AI_GEN}/g, aiMeta.tags || '');
           } catch (err) {
             throw new Error(`AI template gagal untuk task ${task.id}: ${err.message}`);
          }
        } else {
          titleTpl = titleTpl.replace(/{AI_GEN}/g, '');
          descTpl = descTpl.replace(/{AI_GEN}/g, '');
          tagsTpl = tagsTpl.replace(/{AI_GEN}/g, '');
        }
      }

      const filled = {
        title: metadataAI.fillTemplate(titleTpl, allVars),
        description: metadataAI.fillTemplate(descTpl, allVars),
        tags: metadataAI.fillTemplate(tagsTpl, allVars)
      };
      updatesList.push({ taskId: task.id, filled });
    }

    const update = userId
      ? db.prepare(`UPDATE tasks SET metadata_title=?, metadata_description=?, metadata_tags=?, category_id=?, metadata_mode='template'
                    WHERE id=? AND user_id=?`)
      : db.prepare(`UPDATE tasks SET metadata_title=?, metadata_description=?, metadata_tags=?, category_id=?, metadata_mode='template'
                    WHERE id=?`);
    const tx = db.transaction(() => {
      for (const item of updatesList) {
        if (userId) update.run(item.filled.title, item.filled.description, item.filled.tags, template.category_id, item.taskId, userId);
        else update.run(item.filled.title, item.filled.description, item.filled.tags, template.category_id, item.taskId);
        results.push({ taskId: item.taskId, ...item.filled });
      }
    });
    tx();
    res.json({ success: true, applied: results.length, results });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Apply template ke task tunggal
router.post('/template/:taskId', async (req, res) => {
  try {
    const { templateId, vars, nomorStart } = req.body;
    const userId = effectiveUserId(req);
    const template = userId
      ? db.prepare('SELECT * FROM templates WHERE id=? AND (user_id=? OR user_id IS NULL)').get(templateId, userId)
      : db.prepare('SELECT * FROM templates WHERE id=?').get(templateId);
    if (!template) return res.status(404).json({ error: 'Template tidak ditemukan' });
    const task = userId
      ? db.prepare('SELECT * FROM tasks WHERE id=? AND user_id=?').get(req.params.taskId, userId)
      : db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.taskId);
    if (!task) return res.status(404).json({ error: 'Task tidak ditemukan' });

    const ctx = deriveTaskContext(task, nomorStart || 1);
    const allVars = { ...vars, custom1: template.custom1, custom2: template.custom2, ...ctx };

    let titleTpl = template.title || '';
    let descTpl = template.description || '';
    let tagsTpl = template.tags || '';
    const defaultLang = db.prepare('SELECT value FROM settings WHERE key=?').get('default_language')?.value || 'id';

    if (titleTpl.includes('{AI_GEN}') || descTpl.includes('{AI_GEN}') || tagsTpl.includes('{AI_GEN}')) {
      if (metadataAI.hasApiKey(task.user_id)) {
        try {
          const lang = task.metadata_language || defaultLang;
          const aiMeta = await metadataAI.generateMetadata({
            fileName: ctx.fileName,
            channelName: ctx.channelName,
            category: ctx.category,
            language: lang,
            userId: task.user_id
          });
          titleTpl = titleTpl.replace(/{AI_GEN}/g, aiMeta.title || '');
          descTpl = descTpl.replace(/{AI_GEN}/g, aiMeta.description || '');
          tagsTpl = tagsTpl.replace(/{AI_GEN}/g, aiMeta.tags || '');
         } catch (err) {
           throw new Error(`AI template gagal untuk task ${task.id}: ${err.message}`);
        }
      } else {
        titleTpl = titleTpl.replace(/{AI_GEN}/g, '');
        descTpl = descTpl.replace(/{AI_GEN}/g, '');
        tagsTpl = tagsTpl.replace(/{AI_GEN}/g, '');
      }
    }

    const filled = {
      title: metadataAI.fillTemplate(titleTpl, allVars),
      description: metadataAI.fillTemplate(descTpl, allVars),
      tags: metadataAI.fillTemplate(tagsTpl, allVars)
    };

    if (userId) {
      db.prepare(`UPDATE tasks SET metadata_title=?, metadata_description=?, metadata_tags=?, category_id=?, metadata_mode='template'
                  WHERE id=? AND user_id=?`).run(filled.title, filled.description, filled.tags, template.category_id, task.id, userId);
    } else {
      db.prepare(`UPDATE tasks SET metadata_title=?, metadata_description=?, metadata_tags=?, category_id=?, metadata_mode='template'
                  WHERE id=?`).run(filled.title, filled.description, filled.tags, template.category_id, task.id);
    }
    res.json(filled);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
// Generate template metadata via AI
router.post('/generate-template', checkAiLimit, async (req, res) => {
  try {
    const { niche } = req.body;
    if (!niche) return res.status(400).json({ error: 'Topik/niche diperlukan' });
    const userId = req.user?.id || req.apiKey?.user_id;
    const result = await metadataAI.generateTemplateMetadata({ niche, userId });
    res.json({ success: true, ...result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
