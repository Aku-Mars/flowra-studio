// Centralized System & Activity Audit Logger for Flowra Studio
// Records all user, automated, background, and AI processes with structured categories and levels.

const db = require('../db/database');

let ioInstance = null;

function setIO(io) {
  ioInstance = io;
}

function getIO() {
  return ioInstance;
}

/**
 * Record an activity or system audit log.
 * @param {Object} options
 * @param {number|null} [options.userId]
 * @param {number|null} [options.taskId]
 * @param {string} [options.action] - e.g. 'auth.login', 'upload.success', 'ai.fallback', 'comments.reply'
 * @param {string} [options.category] - 'auth', 'user', 'settings', 'channel', 'task', 'upload', 'render', 'ai', 'comments', 'studio', 'optimizer', 'billing', 'apikey', 'system'
 * @param {'info'|'success'|'warn'|'error'} [options.level]
 * @param {string} options.message - Human-readable summary
 * @param {Object|string|null} [options.details] - Structured metadata / payload
 * @param {Object|null} [options.req] - Express request object for auto-extracting user/IP
 * @param {string} [options.ipAddress]
 */
function logActivity(arg1, arg2, arg3, arg4, arg5) {
  try {
    let opts = {};
    const VALID_LEVELS = ['info', 'success', 'warn', 'error'];

    if (typeof arg1 === 'object' && arg1 !== null) {
      opts = { ...arg1 };
    } else if (typeof arg1 === 'string') {
      if (VALID_LEVELS.includes(arg1)) {
        // Form: logActivity(level, category, action, message, extra)
        const extra = (typeof arg5 === 'object' && arg5 !== null) ? arg5 : {};
        opts = {
          level: arg1,
          category: arg2 || 'system',
          action: arg3 || 'system.event',
          message: arg4 || '',
          ...extra
        };
      } else {
        // Form: logActivity(category, action, message, levelOrExtra, extra)
        let level = 'info';
        let extra = {};
        if (typeof arg4 === 'string' && VALID_LEVELS.includes(arg4)) {
          level = arg4;
          extra = (typeof arg5 === 'object' && arg5 !== null) ? arg5 : {};
        } else if (typeof arg4 === 'object' && arg4 !== null) {
          extra = arg4;
          if (extra.level) level = extra.level;
        }
        opts = {
          category: arg1 || 'system',
          action: arg2 || 'system.event',
          message: arg3 || '',
          level,
          ...extra
        };
      }
    }

    const {
      userId = null,
      user_id = null,
      taskId = null,
      task_id = null,
      action = 'task.event',
      category = 'system',
      level = 'info',
      message = '',
      details = null,
      req = null,
      ipAddress = null,
      ip_address = null
    } = opts;

    const effectiveTaskId = taskId || task_id || null;
    let effectiveUserId = userId || user_id || null;
    let effectiveIp = ipAddress || ip_address || null;

    if (req) {
      if (!effectiveUserId) {
        effectiveUserId = req.user?.id || req.apiKey?.user_id || null;
      }
      if (!effectiveIp) {
        const xForwarded = req.headers ? req.headers['x-forwarded-for'] : null;
        if (xForwarded && typeof xForwarded === 'string') {
          effectiveIp = xForwarded.split(',')[0].trim();
        } else if (req.socket?.remoteAddress) {
          effectiveIp = req.socket.remoteAddress;
        } else if (req.ip) {
          effectiveIp = req.ip;
        }
      }
    }

    let serializedDetails = null;
    if (details !== null && details !== undefined) {
      if (typeof details === 'string') {
        serializedDetails = details;
      } else if (details instanceof Error) {
        serializedDetails = JSON.stringify({
          name: details.name,
          message: details.message,
          stack: details.stack
        });
      } else {
        try {
          serializedDetails = JSON.stringify(details);
        } catch (_) {
          serializedDetails = String(details);
        }
      }
    }

    const eventName = action || 'system.event';
    const now = Math.floor(Date.now() / 1000);

    const stmt = db.prepare(`
      INSERT INTO activity_log (
        task_id, event, message, level, user_id, action, category, details, ip_address, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      effectiveTaskId,
      eventName,
      message || '',
      level || 'info',
      effectiveUserId || null,
      action,
      category,
      serializedDetails,
      effectiveIp || null,
      now
    );

    const entry = {
      id: Number(result.lastInsertRowid),
      task_id: effectiveTaskId,
      event: eventName,
      message,
      level,
      user_id: effectiveUserId || null,
      action,
      category,
      details: serializedDetails,
      ip_address: effectiveIp || null,
      created_at: now
    };

    // Emit live event ke connected admin clients via WebSocket
    if (ioInstance) {
      try {
        ioInstance.emit('system_log', entry);
        if (effectiveUserId) {
          ioInstance.to(`user:${effectiveUserId}`).emit('notification:new', entry);
        }
      } catch (_) {}
    }

    return entry;
  } catch (err) {
    console.error('[logger] Gagal logActivity:', err.message);
    return null;
  }
}

// Convenience helpers
function logInfo(category, action, message, opts = {}) {
  return logActivity({ ...opts, category, action, message, level: 'info' });
}

function logSuccess(category, action, message, opts = {}) {
  return logActivity({ ...opts, category, action, message, level: 'success' });
}

function logWarn(category, action, message, opts = {}) {
  return logActivity({ ...opts, category, action, message, level: 'warn' });
}

function logError(category, action, message, opts = {}) {
  return logActivity({ ...opts, category, action, message, level: 'error' });
}

module.exports = {
  logActivity,
  logInfo,
  logSuccess,
  logWarn,
  logError,
  setIO,
  getIO
};
