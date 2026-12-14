const fs = require('fs');
const path = require('path');
const multer = require('multer');

const MB = 1024 * 1024;
const ASSET_POLICIES = {
  video: { extensions: ['.mp4', '.mkv', '.mov', '.avi', '.webm', '.flv'], mimePrefix: 'video/', maxSize: 1024 * MB },
  image: { extensions: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'], mimePrefix: 'image/', maxSize: 10 * MB },
  audio: { extensions: ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac'], mimePrefix: 'audio/', maxSize: 100 * MB }
};

function matchesMagic(buffer, extension) {
  const ascii = (start, length) => buffer.subarray(start, start + length).toString('ascii');
  const hex = buffer.toString('hex');
  switch (extension) {
    case '.mp4': case '.mov': case '.m4a': return ascii(4, 4) === 'ftyp';
    case '.mkv': case '.webm': return hex.startsWith('1a45dfa3');
    case '.avi': return ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'AVI ';
    case '.flv': return ascii(0, 3) === 'FLV';
    case '.png': return hex.startsWith('89504e470d0a1a0a');
    case '.jpg': case '.jpeg': return hex.startsWith('ffd8ff');
    case '.webp': return ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP';
    case '.gif': return ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a';
    case '.bmp': return ascii(0, 2) === 'BM';
    case '.mp3': return ascii(0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
    case '.wav': return ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE';
    case '.ogg': return ascii(0, 4) === 'OggS';
    case '.aac': return buffer[0] === 0xff && (buffer[1] & 0xf6) === 0xf0;
    case '.flac': return ascii(0, 4) === 'fLaC';
    default: return false;
  }
}

function assetUpload(storage, kind) {
  const policy = ASSET_POLICIES[kind];
  return multer({
    storage,
    limits: { fileSize: policy.maxSize, files: 1 },
    fileFilter: (req, file, cb) => {
      const extension = path.extname(file.originalname).toLowerCase();
      const valid = Boolean(file.mimetype?.toLowerCase().startsWith(policy.mimePrefix)) && policy.extensions.includes(extension);
      cb(valid ? null : new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname), valid);
    }
  }).single('file');
}

async function validateUploadedAsset(req, res, next) {
  if (!req.file) return res.status(400).json({ success: false, error: { code: 'FILE_REQUIRED', message: 'File wajib diunggah' } });
  try {
    const handle = await fs.promises.open(req.file.path, 'r');
    const header = Buffer.alloc(16);
    try { await handle.read(header, 0, header.length, 0); } finally { await handle.close(); }
    if (!matchesMagic(header, path.extname(req.file.originalname).toLowerCase())) {
      await fs.promises.unlink(req.file.path).catch(() => {});
      return res.status(415).json({ success: false, error: { code: 'INVALID_FILE_CONTENT', message: 'Isi file tidak sesuai dengan tipe file' } });
    }
    next();
  } catch (error) {
    await fs.promises.unlink(req.file.path).catch(() => {});
    next(error);
  }
}

function parseOAuthCredential(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length > 64 * 1024) throw new Error('File kredensial terlalu besar');
  let parsed;
  try { parsed = JSON.parse(buffer.toString('utf8')); } catch { throw new Error('File kredensial harus berupa JSON valid'); }
  const config = parsed.web || parsed.installed;
  if (!config || typeof config.client_id !== 'string' || typeof config.client_secret !== 'string') {
    throw new Error('JSON OAuth tidak memiliki client_id dan client_secret');
  }
  return parsed;
}

module.exports = { ASSET_POLICIES, assetUpload, validateUploadedAsset, parseOAuthCredential, matchesMagic };
