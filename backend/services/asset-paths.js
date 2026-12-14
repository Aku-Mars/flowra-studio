// Helper terpusat untuk resolusi direktori aset per-user.
// Semua penyimpanan (import video, hasil shorts, dsb.) dan browser aset WAJIB
// memakai helper ini agar path konsisten: file yang disimpan pasti terbaca di
// halaman Aset. Non-admin selalu punya subfolder user_<id>; admin (tanpa userId
// spesifik) memakai folder root type.

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.resolve(process.env.FLOWRA_DATA_DIR || path.join(__dirname, '..', '..', 'data'));
const CONFIG_DIR = path.join(DATA_DIR, 'config');
const FONTS_DIR = path.join(DATA_DIR, 'fonts');

function dataPath(...parts) { return path.join(DATA_DIR, ...parts); }
function ensureDataDir(...parts) {
  const target = dataPath(...parts);
  fs.mkdirSync(target, { recursive: true });
  return target;
}

// Direktori aset untuk userId tertentu. userId null/0 → folder root type
// (dipakai admin / konteks tanpa user).
function assetDirForUser(type, userId) {
  const folder = userId
    ? path.join(DATA_DIR, type, 'user_' + userId)
    : path.join(DATA_DIR, type);
  if (!fs.existsSync(folder)) {
    fs.mkdirSync(folder, { recursive: true });
  }
  return folder;
}

function resolveOwnedAssetPath(type, inputPath, userId, options = {}) {
  if (typeof inputPath !== 'string' || !inputPath.trim()) return null;

  let isSuper = options.isSuperAdmin !== undefined ? Boolean(options.isSuperAdmin) : null;
  if (isSuper === null && options.req) {
    try {
      const { isSuperAdmin } = require('../middleware/roles');
      if (isSuperAdmin(options.req)) isSuper = true;
    } catch (_) {}
  }
  if (isSuper === null && userId) {
    try {
      const db = require('../db/database');
      const u = db.prepare('SELECT role FROM users WHERE id=?').get(userId);
      if (u && (u.role === 'super_admin' || u.role === 'superadmin')) {
        isSuper = true;
      }
    } catch (_) {}
  }
  isSuper = Boolean(isSuper);

  if (!userId && !isSuper) return null;

  const typeRoot = path.resolve(DATA_DIR, type);
  const userRoot = userId ? path.resolve(assetDirForUser(type, userId)) : null;

  let candidate = null;
  const trimmed = inputPath.trim();

  if (path.isAbsolute(trimmed)) {
    candidate = path.resolve(trimmed);
  } else {
    const candidates = [];
    if (userRoot) {
      candidates.push(path.resolve(userRoot, trimmed));
      candidates.push(path.resolve(userRoot, path.basename(trimmed)));
    }
    candidates.push(path.resolve(typeRoot, trimmed));
    candidates.push(path.resolve(typeRoot, path.basename(trimmed)));
    candidates.push(path.resolve(DATA_DIR, trimmed));

    const found = candidates.find(p => fs.existsSync(p));
    candidate = found || (userRoot ? path.resolve(userRoot, trimmed) : path.resolve(typeRoot, trimmed));
  }

  // Security: candidate must be within typeRoot or equal to typeRoot
  if (candidate !== typeRoot && !candidate.startsWith(typeRoot + path.sep)) {
    return null;
  }

  // Ownership verification for non-superadmin
  if (!isSuper) {
    const rel = path.relative(typeRoot, candidate);
    const topSegment = rel.split(path.sep)[0];
    if (topSegment.startsWith('user_')) {
      const expectedSegment = userRoot ? path.basename(userRoot) : '';
      if (topSegment !== expectedSegment) return null;
    }
  }

  if (options.mustExist) {
    if (!fs.existsSync(candidate)) return null;
    if (!fs.existsSync(typeRoot)) fs.mkdirSync(typeRoot, { recursive: true });
    const canonicalTypeRoot = fs.realpathSync(typeRoot);
    const canonical = fs.realpathSync(candidate);
    if (canonical !== canonicalTypeRoot && !canonical.startsWith(canonicalTypeRoot + path.sep)) {
      return null;
    }
    if (!isSuper) {
      const canonicalRel = path.relative(canonicalTypeRoot, canonical);
      const canonicalTop = canonicalRel.split(path.sep)[0];
      if (canonicalTop.startsWith('user_')) {
        const expectedSegment = userRoot ? path.basename(userRoot) : '';
        if (canonicalTop !== expectedSegment) return null;
      }
    }
    return canonical;
  }

  return candidate;
}

module.exports = { DATA_DIR, CONFIG_DIR, FONTS_DIR, dataPath, ensureDataDir, assetDirForUser, resolveOwnedAssetPath };
