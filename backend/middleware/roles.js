const db = require('../db/database');

function isAdminRole(role) {
  return role === 'admin' || role === 'super_admin';
}

function isSuperAdminRole(role) {
  return role === 'super_admin';
}

function isAdmin(req) {
  if (req.apiKey) {
    const owner = db.prepare('SELECT role FROM users WHERE id=?').get(req.apiKey.user_id);
    return isAdminRole(owner?.role);
  }
  return isAdminRole(req.user?.role);
}

function isSuperAdmin(req) {
  if (req.apiKey) {
    const owner = db.prepare('SELECT role FROM users WHERE id=?').get(req.apiKey.user_id);
    return isSuperAdminRole(owner?.role);
  }
  return isSuperAdminRole(req.user?.role);
}

module.exports = { isAdminRole, isSuperAdminRole, isAdmin, isSuperAdmin };
