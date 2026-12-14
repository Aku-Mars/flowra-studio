// Routes: Templates (CRUD metadata templates)
const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isSuperAdmin } = require('../middleware/roles');

router.use((req, res, next) => {
  if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
    const originalJson = res.json;
    res.json = function(body) {
      res.json = originalJson;
      const ret = res.json(body);
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const io = req.app.get('io');
        const template = req.params.id ? db.prepare('SELECT user_id FROM templates WHERE id=?').get(req.params.id) : null;
        const ownerId = req.templateUserId ?? template?.user_id ?? req.user?.id ?? req.apiKey?.user_id;
        if (io && ownerId != null) io.to(`user:${ownerId}`).emit('templates:updated');
      }
      return ret;
    };
  }
  next();
});

// Middleware: Cek Kepemilikan Template
function checkTemplateOwnership(req, res, next) {
  const tmpl = db.prepare('SELECT user_id FROM templates WHERE id=?').get(req.params.id);
  if (!tmpl) return res.status(404).json({ error: 'Template tidak ditemukan' });
  const userId = isSuperAdmin(req) ? null : (req.user?.id || req.apiKey?.user_id);
  if (userId && tmpl.user_id !== userId) {
    return res.status(403).json({ error: 'Akses ditolak (Bukan pemilik template)' });
  }
  next();
}

// List semua template
router.get('/', (req, res) => {
  const userId = isSuperAdmin(req) ? null : (req.user?.id || req.apiKey?.user_id);
  let query = 'SELECT * FROM templates';
  const params = [];
  if (userId) {
    query += ' WHERE user_id = ?';
    params.push(userId);
  }
  query += ' ORDER BY name ASC';
  const rows = db.prepare(query).all(...params);
  res.json(rows);
});

// Detail template
router.get('/:id', checkTemplateOwnership, (req, res) => {
  const row = db.prepare('SELECT * FROM templates WHERE id=?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Template tidak ditemukan' });
  res.json(row);
});

// Buat template baru
router.post('/', (req, res) => {
  const { name, title, description, tags, category_id, custom1, custom2 } = req.body;
  if (!name) return res.status(400).json({ error: 'Nama template wajib diisi' });
  const userId = req.user?.id || req.apiKey?.user_id || null;
  const info = db.prepare('INSERT INTO templates (name, title, description, tags, category_id, custom1, custom2, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(name, title || '', description || '', tags || '', category_id || '22', custom1 || '', custom2 || '', userId);
  res.json({ success: true, id: info.lastInsertRowid });
});

// Update template
router.put('/:id', checkTemplateOwnership, (req, res) => {
  const { name, title, description, tags, category_id, custom1, custom2 } = req.body;
  db.prepare('UPDATE templates SET name=?, title=?, description=?, tags=?, category_id=?, custom1=?, custom2=? WHERE id=?')
    .run(name, title, description, tags, category_id, custom1 || '', custom2 || '', req.params.id);
  res.json({ success: true });
});

// Hapus template
router.delete('/:id', checkTemplateOwnership, (req, res) => {
  db.prepare('DELETE FROM templates WHERE id=?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
