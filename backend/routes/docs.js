const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const YAML = require('yaml');

// Load & cache OpenAPI spec sekali saat startup
const specPath = path.join(__dirname, '..', 'api-spec-public.yaml');
let SPEC = null;
try {
  if (fs.existsSync(specPath)) {
    SPEC = YAML.parse(fs.readFileSync(specPath, 'utf8'));
  } else {
    console.warn('[docs] api-spec-public.yaml tidak ditemukan di', specPath);
  }
} catch (e) {
  console.error('[docs] Gagal memuat OpenAPI spec:', e.message);
}

const FRONTEND_DIR = path.join(__dirname, '..', '..', 'frontend');

// Serve static assets khusus docs jika diakses relatif dari /api/docs
router.get('/docs.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.sendFile(path.join(FRONTEND_DIR, 'docs.js'));
});

// Download raw OpenAPI YAML spec
router.get('/spec.yaml', (req, res) => {
  if (fs.existsSync(specPath)) {
    res.setHeader('Content-Type', 'text/yaml; charset=utf-8');
    return res.sendFile(specPath);
  }
  res.status(404).send('Spec YAML tidak ditemukan');
});

// ===== Halaman dokumentasi custom (bilingual, modern UI) =====
// Pakai middleware tanpa path agar menangani /api/docs maupun /api/docs/
// tanpa 301 redirect.
router.use((req, res, next) => {
  // Hanya serve halaman untuk request root docs (bukan /spec.json, /health, /docs.js)
  if (req.url === '/' || req.url === '' || req.url === '/api/docs' || req.url === '/api/docs/') {
    return res.sendFile(path.join(FRONTEND_DIR, 'docs.html'));
  }
  next();
});

// ===== Endpoint JSON spec (dipakai oleh docs.html) =====
router.get('/spec.json', (req, res) => {
  if (!SPEC) return res.status(503).json({ success: false, error: { code: 'SPEC_UNAVAILABLE', message: 'Spec tidak tersedia' } });
  res.json(SPEC);
});

// ===== Health untuk docs page (cegah error saat spec bermasalah) =====
router.get('/health', (req, res) => {
  res.json({ ok: !!SPEC });
});

module.exports = router;
