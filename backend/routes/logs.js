// Routes: Admin System & Activity Audit Logs
const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAdmin, isSuperAdmin } = require('../middleware/roles');
const { logInfo, logWarn } = require('../services/logger');
const { hashSessionToken } = require('../services/token-hash');

// Middleware: Admin & Super Admin Only
function adminOnly(req, res, next) {
  // Support session token from query string (useful for direct file export downloads in browser)
  if (!req.user && req.query.token) {
    try {
      const session = db.prepare('SELECT user_id FROM sessions WHERE (token_hash=? OR id=?) AND expires_at > ?').get(hashSessionToken(req.query.token), hashSessionToken(req.query.token), Math.floor(Date.now() / 1000));
      if (session) {
        req.user = db.prepare('SELECT id, username, email, role FROM users WHERE id=?').get(session.user_id);
      }
    } catch (_) {}
  }

  if (isAdmin(req)) {
    return next();
  }
  return res.status(403).json({
    success: false,
    error: { code: 'FORBIDDEN', message: 'Akses ditolak. Khusus Admin / Super Admin.' }
  });
}

router.use(adminOnly);

// GET /api/logs - List and filter system & activity logs (Admin only)
router.get('/', (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(10, parseInt(req.query.limit, 10) || 50));
    const offset = (page - 1) * limit;

    const { category, level, user_id, search, date_from, date_to } = req.query;

    const whereClauses = [];
    const params = [];

    if (category && category !== 'all') {
      const cat = String(category).toLowerCase().trim();
      if (cat === 'metadata_ai' || cat === 'ai' || cat === 'metadata') {
        whereClauses.push("(a.category IN ('ai', 'metadata_ai', 'metadata') OR a.action LIKE 'ai.%' OR a.event LIKE 'ai.%')");
      } else if (cat === 'auto_comment' || cat === 'comments' || cat === 'comment') {
        whereClauses.push("(a.category IN ('comments', 'comment', 'auto_comment') OR a.action LIKE 'comments.%' OR a.event LIKE 'comments.%')");
      } else if (cat === 'tiktok' || cat === 'shorts') {
        whereClauses.push("(a.category IN ('tiktok', 'shorts') OR a.action LIKE 'shorts.%' OR a.event LIKE 'shorts.%')");
      } else if (cat === 'upload') {
        whereClauses.push("(a.category = 'upload' OR a.action LIKE 'upload.%' OR a.event LIKE 'upload.%')");
      } else if (cat === 'render') {
        whereClauses.push("(a.category = 'render' OR a.action LIKE 'render.%' OR a.event LIKE 'render.%')");
      } else if (cat === 'user' || cat === 'users') {
        whereClauses.push("(a.category IN ('user', 'users') OR a.action LIKE 'user.%' OR a.event LIKE 'user.%')");
      } else if (cat === 'auth') {
        whereClauses.push("(a.category = 'auth' OR a.action LIKE 'auth.%' OR a.event LIKE 'auth.%')");
      } else {
        whereClauses.push('a.category = ?');
        params.push(category);
      }
    }

    if (level && level !== 'all') {
      whereClauses.push('a.level = ?');
      params.push(level);
    }

    if (user_id && user_id !== 'all') {
      const uId = parseInt(user_id, 10);
      if (!isNaN(uId)) {
        whereClauses.push('a.user_id = ?');
        params.push(uId);
      }
    }

    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      whereClauses.push('(a.message LIKE ? OR a.action LIKE ? OR a.details LIKE ? OR a.event LIKE ? OR u.username LIKE ?)');
      params.push(q, q, q, q, q);
    }

    if (date_from) {
      const fromSec = typeof date_from === 'string' && date_from.includes('-')
        ? Math.floor(new Date(date_from).getTime() / 1000)
        : parseInt(date_from, 10);
      if (!isNaN(fromSec)) {
        whereClauses.push('a.created_at >= ?');
        params.push(fromSec);
      }
    }

    if (date_to) {
      const toSec = typeof date_to === 'string' && date_to.includes('-')
        ? Math.floor(new Date(date_to).getTime() / 1000) + 86399
        : parseInt(date_to, 10);
      if (!isNaN(toSec)) {
        whereClauses.push('a.created_at <= ?');
        params.push(toSec);
      }
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    // Total records matching current filter
    const totalRow = db.prepare(`
      SELECT COUNT(*) as count
      FROM activity_log a
      LEFT JOIN users u ON a.user_id = u.id
      ${whereSql}
    `).get(...params);
    const total = totalRow ? totalRow.count : 0;

    // Fetch paginated log records
    const logs = db.prepare(`
      SELECT 
        a.id,
        a.task_id,
        a.event,
        a.action,
        a.category,
        a.level,
        a.message,
        a.details,
        a.ip_address,
        a.created_at,
        u.id as user_id,
        u.username,
        u.role as user_role,
        t.source_path,
        t.metadata_title
      FROM activity_log a
      LEFT JOIN users u ON a.user_id = u.id
      LEFT JOIN tasks t ON a.task_id = t.id
      ${whereSql}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset);

    // Format details JSON safely
    const formattedLogs = logs.map(row => {
      let parsedDetails = null;
      if (row.details) {
        try {
          parsedDetails = JSON.parse(row.details);
        } catch (_) {
          parsedDetails = row.details;
        }
      }
      return {
        ...row,
        details: parsedDetails
      };
    });

    // Overview counters for badges
    const stats = db.prepare(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN level='error' THEN 1 ELSE 0 END) as errors,
        SUM(CASE WHEN level='warn' THEN 1 ELSE 0 END) as warnings,
        SUM(CASE WHEN level='success' THEN 1 ELSE 0 END) as success,
        SUM(CASE WHEN level='info' THEN 1 ELSE 0 END) as info
      FROM activity_log
    `).get();

    // Distinct users for dropdown filter
    const usersList = db.prepare(`
      SELECT id, username, role FROM users ORDER BY username ASC
    `).all();

    res.json({
      success: true,
      logs: formattedLogs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1
      },
      stats: {
        total: stats.total || 0,
        errors: stats.errors || 0,
        warnings: stats.warnings || 0,
        success: stats.success || 0,
        info: stats.info || 0
      },
      users: usersList
    });
  } catch (err) {
    console.error('[routes/logs] Error listing logs:', err.message);
    res.status(500).json({ success: false, error: 'Gagal memuat log sistem: ' + err.message });
  }
});

// GET /api/logs/export - Export logs as JSON or CSV (Admin only)
router.get('/export', (req, res) => {
  try {
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const limit = Math.min(5000, parseInt(req.query.limit, 10) || 1000);

    const logs = db.prepare(`
      SELECT 
        a.id,
        datetime(a.created_at, 'unixepoch', '+7 hours') as timestamp_wib,
        a.level,
        a.category,
        a.action,
        a.message,
        COALESCE(u.username, 'System') as user,
        a.ip_address,
        a.task_id,
        a.details
      FROM activity_log a
      LEFT JOIN users u ON a.user_id = u.id
      ORDER BY a.created_at DESC
      LIMIT ?
    `).all(limit);

    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="flowra-audit-logs-${Date.now()}.csv"`);
      
      const escapeCsv = (str) => {
        if (str === null || str === undefined) return '""';
        return `"${String(str).replace(/"/g, '""')}"`;
      };

      const headers = ['ID', 'Waktu (WIB)', 'Level', 'Kategori', 'Aksi', 'Pesan', 'User', 'IP Address', 'Task ID', 'Detail'];
      let csvContent = headers.join(',') + '\n';

      for (const row of logs) {
        csvContent += [
          row.id,
          escapeCsv(row.timestamp_wib),
          escapeCsv(row.level),
          escapeCsv(row.category),
          escapeCsv(row.action),
          escapeCsv(row.message),
          escapeCsv(row.user),
          escapeCsv(row.ip_address),
          row.task_id || '',
          escapeCsv(row.details)
        ].join(',') + '\n';
      }

      return res.send(csvContent);
    }

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="flowra-audit-logs-${Date.now()}.json"`);
    res.json(logs);
  } catch (err) {
    res.status(500).json({ success: false, error: 'Gagal ekspor log: ' + err.message });
  }
});

// DELETE /api/logs/clear - Clear older logs (Super Admin only)
router.delete('/clear', (req, res) => {
  if (!isSuperAdmin(req)) {
    return res.status(403).json({ success: false, error: 'Hanya super_admin yang dapat membersihkan log sistem' });
  }

  try {
    const days = parseInt(req.query.days, 10);
    const clearAll = req.query.all === 'true';

    let deleted = 0;
    if (clearAll) {
      const stmt = db.prepare('DELETE FROM activity_log');
      const info = stmt.run();
      deleted = info.changes;
      logWarn('system', 'logs.clear_all', `Super admin ${req.user.username} purged all system logs (${deleted} logs deleted)`, { req });
    } else if (!isNaN(days) && days > 0) {
      const cutoff = Math.floor(Date.now() / 1000) - (days * 86400);
      const stmt = db.prepare('DELETE FROM activity_log WHERE created_at < ?');
      const info = stmt.run(cutoff);
      deleted = info.changes;
      logInfo('system', 'logs.clear_old', `Super admin ${req.user.username} purged logs older than ${days} days (${deleted} logs deleted)`, { req });
    } else {
      return res.status(400).json({ success: false, error: 'Parameter days atau all=true diperlukan' });
    }

    res.json({ success: true, deleted });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Gagal menghapus log: ' + err.message });
  }
});

module.exports = router;
