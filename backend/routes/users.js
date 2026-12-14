// Routes: Users management (Admin only)
const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { sessionAuth } = require('../middleware/sessionAuth');
const { isAdminRole, isAdmin, isSuperAdmin } = require('../middleware/roles');

const { hashPassword } = require('../services/password');
const { logInfo, logSuccess, logWarn } = require('../services/logger');

// Middleware: Admin & Super Admin Only
function adminOnly(req, res, next) {
  if (isAdmin(req)) {
    return next();
  }
  return res.status(403).json({
    success: false,
    error: { code: 'FORBIDDEN', message: 'Akses ditolak. Khusus Admin / Super Admin.' }
  });
}

// Gunakan sessionAuth dan adminOnly untuk semua route di file ini
router.use(sessionAuth());
router.use(adminOnly);

// Sinkronisasi otomatis seluruh langganan berbayar yang telah melewati masa kedaluwarsa
function syncAllExpiredPlans() {
  const now = Math.floor(Date.now() / 1000);
  try {
    db.prepare("UPDATE users SET plan='free', plan_expires_at=NULL, plan_activated_at=? WHERE plan != 'free' AND plan_expires_at IS NOT NULL AND plan_expires_at < ?").run(now, now);
  } catch (err) {
    console.error('[users] Error syncing expired plans:', err.message);
  }
}

// 1. List semua user
router.post('/list-all', (req, res) => {
  try {
    syncAllExpiredPlans();
    const rows = db.prepare('SELECT id, username, email, role, is_active, daily_limit, plan, plan_expires_at, plan_activated_at, created_at, last_login FROM users ORDER BY username ASC').all();
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, error: { message: e.message } });
  }
});

// Alias GET untuk list user
router.get('/', (req, res) => {
  try {
    syncAllExpiredPlans();
    const rows = db.prepare('SELECT id, username, email, role, is_active, daily_limit, plan, plan_expires_at, plan_activated_at, created_at, last_login FROM users ORDER BY username ASC').all();
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, error: { message: e.message } });
  }
});

// 7. Global stats untuk admin dashboard — HARUS didefinisikan sebelum '/:id'
// agar path statis '/admin/stats' tidak berisiko tertangkap route parametrik.
router.get('/admin/stats', (req, res) => {
  try {
    syncAllExpiredPlans();
    const todayStart = Math.floor(new Date().setHours(0,0,0,0) / 1000);

    const userStats = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END) as suspended
      FROM users
    `).get();

    const planBreakdown = db.prepare(`
      SELECT COALESCE(plan, 'free') as plan, COUNT(*) as count
      FROM users GROUP BY plan
    `).all();

    const taskStatsToday = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as success,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
        SUM(CASE WHEN status IN ('pending','queued','rendering','uploading','scheduled') THEN 1 ELSE 0 END) as pending
      FROM tasks
      WHERE created_at >= ?
    `).get(todayStart);

    const allTimeCompleted = db.prepare(
      "SELECT COUNT(*) as count FROM tasks WHERE status='completed'"
    ).get();

    const allTimeTotal = db.prepare('SELECT COUNT(*) as count FROM tasks').get();

    const topUsers = db.prepare(`
      SELECT u.username, COUNT(t.id) as task_count
      FROM tasks t
      JOIN users u ON t.user_id = u.id
      WHERE t.status = 'completed'
      GROUP BY t.user_id
      ORDER BY task_count DESC
      LIMIT 5
    `).all();

    const topUsersToday = db.prepare(`
      SELECT u.username, COUNT(t.id) as task_count
      FROM tasks t
      JOIN users u ON t.user_id = u.id
      WHERE t.status = 'completed' AND t.created_at >= ?
      GROUP BY t.user_id
      ORDER BY task_count DESC
      LIMIT 3
    `).all(todayStart);

    const channelStats = db.prepare('SELECT COUNT(*) as count FROM channels').get();

    res.json({
      success: true,
      data: {
        users: {
          total: userStats.total || 0,
          active: userStats.active || 0,
          suspended: userStats.suspended || 0,
          byPlan: planBreakdown
        },
        tasksToday: {
          total: taskStatsToday.total || 0,
          success: taskStatsToday.success || 0,
          failed: taskStatsToday.failed || 0,
          pending: taskStatsToday.pending || 0
        },
        allTime: {
          total: allTimeTotal.count || 0,
          completed: allTimeCompleted.count || 0
        },
        channels: {
          total: channelStats.count || 0
        },
        topUsers,
        topUsersToday
      }
    });
  } catch (e) {
    res.status(500).json({ success: false, error: { message: e.message } });
  }
});

// 2. Detail user
router.get('/:id', (req, res) => {
  try {
    syncAllExpiredPlans();
    const user = db.prepare('SELECT id, username, email, role, is_active, daily_limit, plan, plan_expires_at, plan_activated_at, created_at, last_login FROM users WHERE id=?').get(req.params.id);
    if (!user) return res.status(404).json({ success: false, error: { message: 'User tidak ditemukan' } });
    res.json({ success: true, data: user });
  } catch (e) {
    res.status(500).json({ success: false, error: { message: e.message } });
  }
});

// 3. Tambah user baru
router.post('/', async (req, res) => {
  const { username, email, password, role, plan } = req.body;
  if (role === 'super_admin' && !isSuperAdmin(req)) return res.status(403).json({ success: false, error: { message: 'Hanya super admin dapat membuat super admin' } });
  if (!['user', 'admin', 'super_admin'].includes(role || 'user')) return res.status(400).json({ success: false, error: { message: 'Role tidak valid' } });
  if (!username || !password) {
    return res.status(400).json({ success: false, error: { message: 'Username dan Password wajib diisi' } });
  }
  if (username.trim().length < 3) {
    return res.status(400).json({ success: false, error: { message: 'Username minimal 3 karakter' } });
  }
  if (password.length < 8) {
    return res.status(400).json({ success: false, error: { message: 'Password minimal 8 karakter' } });
  }

  const validPlans = ['free', 'starter', 'pro', 'agency'];
  const userPlan = validPlans.includes(plan) ? plan : 'free';
  const dailyLimit = isAdminRole(role) ? 999999 : 5;
  const now = Math.floor(Date.now() / 1000);
  const planExpiresAt = userPlan === 'free' ? null : now + 30 * 86400;

  try {
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(username)=LOWER(?)').get(username);
    if (existing) return res.status(400).json({ success: false, error: { message: 'Username sudah digunakan' } });

    const password_hash = await hashPassword(password);
    const info = db.prepare('INSERT INTO users (username, email, password_hash, role, daily_limit, plan, plan_expires_at, plan_activated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(username, email || null, password_hash, role || 'user', dailyLimit, userPlan, planExpiresAt, now);

    logSuccess('user', 'user.create', `Admin "${req.user.username}" created user "${username}" (${role || 'user'})`, {
      req,
      newUserId: info.lastInsertRowid,
      username,
      role: role || 'user',
      plan: userPlan
    });

    res.json({
      success: true,
      data: { id: info.lastInsertRowid, username, email: email || null, role: role || 'user', plan: userPlan }
    });
  } catch (e) {
    res.status(500).json({ success: false, error: { message: e.message } });
  }
});

// 4. Update user
router.put('/:id', async (req, res) => {
  const { username, email, role, is_active, plan, password } = req.body;
  const validPlans = ['free', 'starter', 'pro', 'agency'];
  try {
    const user = db.prepare('SELECT id, username, role, is_active FROM users WHERE id=?').get(req.params.id);
    if ((user?.role === 'super_admin' || role === 'super_admin') && !isSuperAdmin(req)) return res.status(403).json({ success: false, error: { message: 'Hanya super admin dapat mengubah super admin' } });
    if (role !== undefined && !['user', 'admin', 'super_admin'].includes(role)) return res.status(400).json({ success: false, error: { message: 'Role tidak valid' } });
    if (!user) return res.status(404).json({ success: false, error: { message: 'User tidak ditemukan' } });

    const removesSuperAdmin = user.role === 'super_admin' && (role !== undefined && role !== 'super_admin' || is_active === 0);
    if (removesSuperAdmin) {
      const remaining = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role='super_admin' AND id<>?").get(user.id).count;
      if (remaining === 0) return res.status(400).json({ success: false, error: { message: 'Super admin terakhir tidak dapat didemote atau dinonaktifkan' } });
    }

    if (parseInt(req.params.id, 10) === req.user.id && is_active === 0) {
      return res.status(400).json({ success: false, error: { message: 'Anda tidak dapat menonaktifkan akun admin aktif Anda sendiri' } });
    }

    if (username && username.toLowerCase() !== user.username.toLowerCase()) {
      const existing = db.prepare('SELECT id FROM users WHERE LOWER(username)=LOWER(?)').get(username);
      if (existing) return res.status(400).json({ success: false, error: { message: 'Username sudah digunakan oleh user lain' } });
    }

    let passwordHashToUpdate = null;
    if (password !== undefined && password !== null && String(password).trim() !== '') {
      const cleanPass = String(password).trim();
      if (cleanPass.length < 8) {
        return res.status(400).json({ success: false, error: { message: 'Password minimal 8 karakter' } });
      }
      if (user.role === 'super_admin' && !isSuperAdmin(req)) {
        return res.status(403).json({ success: false, error: { message: 'Hanya super admin dapat mengubah password super admin' } });
      }
      passwordHashToUpdate = await hashPassword(cleanPass);
    }

    const userPlan = validPlans.includes(plan) ? plan : undefined;
    const now = Math.floor(Date.now() / 1000);

    db.transaction(() => {
      if (userPlan !== undefined) {
        const expiresAt = userPlan === 'free' ? null : now + 30 * 86400;
        db.prepare('UPDATE users SET username=?, email=?, role=?, is_active=?, plan=?, plan_expires_at=?, plan_activated_at=? WHERE id=?')
          .run(username || user.username, email || null, role ?? user.role, is_active !== undefined ? is_active : user.is_active, userPlan, expiresAt, now, req.params.id);
      } else {
        db.prepare('UPDATE users SET username=?, email=?, role=?, is_active=? WHERE id=?')
          .run(username || user.username, email || null, role ?? user.role, is_active !== undefined ? is_active : user.is_active, req.params.id);
      }

      if (passwordHashToUpdate) {
        db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(passwordHashToUpdate, req.params.id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.params.id);
      }
    })();

    logInfo('user', 'user.update', `Admin "${req.user.username}" updated user "${username || user.username}"${passwordHashToUpdate ? ' (password updated)' : ''}`, {
      req,
      targetUserId: req.params.id,
      username: username || user.username,
      role: role ?? user.role,
      isActive: is_active !== undefined ? is_active : user.is_active,
      plan: userPlan,
      passwordUpdated: !!passwordHashToUpdate
    });

    res.json({ success: true, message: 'User berhasil diperbarui' });
  } catch (e) {
    res.status(500).json({ success: false, error: { message: e.message } });
  }
});


// 5. Reset password user lain
router.put('/:id/password', async (req, res) => {
  const { password } = req.body;
  if (!password) return res.status(400).json({ success: false, error: { message: 'Password baru wajib diisi' } });
  if (password.length < 8) return res.status(400).json({ success: false, error: { message: 'Password minimal 8 karakter' } });

  try {
    const user = db.prepare('SELECT id, role FROM users WHERE id=?').get(req.params.id);
    if (!user) return res.status(404).json({ success: false, error: { message: 'User tidak ditemukan' } });
    if (user.role === 'super_admin' && !isSuperAdmin(req)) {
      return res.status(403).json({ success: false, error: { message: 'Hanya super admin dapat mereset password super admin' } });
    }

    const password_hash = await hashPassword(password);
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(password_hash, user.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
    })();

    logInfo('user', 'user.reset_password', `Admin "${req.user.username}" reset password for user "${user.username}"`, {
      req,
      targetUserId: user.id,
      username: user.username
    });

    res.json({ success: true, message: 'Password user berhasil direset' });
  } catch (e) {
    res.status(500).json({ success: false, error: { message: e.message } });
  }
});

// 6a-0. Dapatkan informasi plan dan sisa limit real-time user
router.get('/:id/plan-usage', (req, res) => {
  try {
    syncAllExpiredPlans();
    const user = db.prepare('SELECT id, username, role, plan, plan_expires_at, plan_activated_at, created_at FROM users WHERE id=?').get(req.params.id);
    if (!user) return res.status(404).json({ success: false, error: { message: 'User tidak ditemukan' } });

    const { getPlanConfigs, getUserPlan, getUsage, getUserPeriod } = require('./billing');
    const { getCommentUsageToday } = require('../middleware/planCheck');
    const userPlan = getUserPlan(user.id);
    const configs = getPlanConfigs();
    const planConfig = configs[userPlan] || configs.free || {};
    const usage = getUsage(user.id);
    const period = getUserPeriod(user.id);
    const commentCount = getCommentUsageToday(user.id);
    const channelCount = db.prepare('SELECT COUNT(*) as c FROM channels WHERE user_id=?').get(user.id)?.c || 0;

    const isAdminUser = isAdminRole(user.role);

    const calcRemaining = (limit, used) => {
      if (isAdminUser || limit === -1) return -1;
      return Math.max(0, limit - (used || 0));
    };

    const limits = {
      uploads: planConfig.uploads ?? 5,
      ai: planConfig.ai ?? 5,
      ai_images: planConfig.ai_images ?? 3,
      tiktok: planConfig.tiktok ?? 1,
      lyrics_videos: planConfig.lyrics_videos ?? 1,
      channels: planConfig.channels ?? 1,
      comments_per_day: planConfig.comments_per_day ?? 0
    };

    const commentUsed = (typeof commentCount === 'object' && commentCount !== null) ? (commentCount.used || 0) : (commentCount || 0);
    const commentRemaining = isAdminUser ? -1 : ((typeof commentCount === 'object' && commentCount !== null && commentCount.remaining !== undefined) ? commentCount.remaining : calcRemaining(limits.comments_per_day, commentUsed));

    const currentUsage = {
      uploads: usage.uploads || 0,
      ai: usage.ai_generates || 0,
      ai_images: usage.ai_images || 0,
      tiktok: usage.tiktok_imports || 0,
      lyrics_videos: usage.lyrics_videos || 0,
      channels: channelCount,
      comments_today: commentUsed
    };

    const remaining = {
      uploads: calcRemaining(limits.uploads, currentUsage.uploads),
      ai: calcRemaining(limits.ai, currentUsage.ai),
      ai_images: calcRemaining(limits.ai_images, currentUsage.ai_images),
      tiktok: calcRemaining(limits.tiktok, currentUsage.tiktok),
      lyrics_videos: calcRemaining(limits.lyrics_videos, currentUsage.lyrics_videos),
      channels: calcRemaining(limits.channels, currentUsage.channels),
      comments_today: commentRemaining
    };

    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
          plan: userPlan,
          plan_name: planConfig.name || userPlan,
          plan_expires_at: userPlan === 'free' ? null : user.plan_expires_at,
          days_until_reset: period.daysUntilReset,
          period_reset_at: period.periodEnd
        },
        limits,
        usage: currentUsage,
        remaining,
        is_unlimited: isAdminUser
      }
    });
  } catch (e) {
    res.status(500).json({ success: false, error: { message: e.message } });
  }
});

// 6a. Ganti plan user
router.put('/:id/plan', (req, res) => {
  const { plan } = req.body;
  const validPlans = ['free', 'starter', 'pro', 'agency'];
  if (!validPlans.includes(plan)) {
    return res.status(400).json({ success: false, error: { message: 'Plan tidak valid. Pilih: free, starter, pro, atau agency' } });
  }
  try {
    const user = db.prepare('SELECT id, username FROM users WHERE id=?').get(req.params.id);
    if (!user) return res.status(404).json({ success: false, error: { message: 'User tidak ditemukan' } });
    const now = Math.floor(Date.now() / 1000);
    const expiresAt = plan === 'free' ? null : now + 30 * 86400;
    const hasPlanExpires = db.prepare("PRAGMA table_info(users)").all().some(col => col.name === 'plan_expires_at');
    if (hasPlanExpires) {
      db.prepare('UPDATE users SET plan=?, plan_expires_at=?, plan_activated_at=? WHERE id=?')
        .run(plan, expiresAt, plan === 'free' ? now : now, req.params.id);
    } else {
      db.prepare('UPDATE users SET plan=? WHERE id=?').run(plan, req.params.id);
    }

    logInfo('user', 'user.change_plan', `Admin "${req.user.username}" updated plan for user "${user.username}" to "${plan}"`, {
      req,
      targetUserId: user.id,
      username: user.username,
      newPlan: plan
    });

    res.json({ success: true, message: `Plan berhasil diubah ke ${plan}` });
  } catch (e) {
    res.status(500).json({ success: false, error: { message: e.message } });
  }
});

// 6. Hapus user
router.delete('/:id', (req, res) => {
  try {
    if (parseInt(req.params.id, 10) === req.user.id) {
      return res.status(400).json({ success: false, error: { message: 'Anda tidak dapat menghapus akun Anda sendiri' } });
    }
    const user = db.prepare('SELECT id, username, role FROM users WHERE id=?').get(req.params.id);
    if (!user) return res.status(404).json({ success: false, error: { message: 'User tidak ditemukan' } });
    if (user.role === 'super_admin' && !isSuperAdmin(req)) {
      return res.status(403).json({ success: false, error: { message: 'Hanya super admin dapat menghapus super admin' } });
    }
    if (user.role === 'super_admin') {
      const remaining = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role='super_admin' AND id<>?").get(user.id).count;
      if (remaining === 0) return res.status(400).json({ success: false, error: { message: 'Super admin terakhir tidak dapat dihapus' } });
    }
    db.prepare('DELETE FROM users WHERE id=?').run(user.id);

    logWarn('user', 'user.delete', `Admin "${req.user.username}" deleted user "${user.username}" (ID: ${user.id})`, {
      req,
      targetUserId: user.id,
      username: user.username
    });

    res.json({ success: true, message: 'User berhasil dihapus' });
  } catch (e) {
    res.status(500).json({ success: false, error: { message: e.message } });
  }
});

module.exports = router;
