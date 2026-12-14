const express = require('express');
const tiktok = require('../services/tiktok-sandbox');
const { sessionAuth } = require('../middleware/sessionAuth');

const router = express.Router();

router.get('/status', (req, res) => {
  res.json({ success: true, configured: tiktok.isConfigured(), redirectUri: tiktok.config().redirectUri });
});

router.get('/auth/start', sessionAuth(), (req, res) => {
  try {
    res.json({ success: true, authorizationUrl: tiktok.authorizationUrl(req.user.id) });
  } catch (error) {
    res.status(503).json({ success: false, error: { code: 'TIKTOK_SANDBOX_NOT_CONFIGURED', message: error.message } });
  }
});

router.get('/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if (error) {
    const detail = String(req.query.error_description || error).replace(/[<&>"']/g, '');
    return res.status(400).send(`TikTok sandbox authorization failed: ${detail}. You can close this tab.`);
  }
  if (!code || !state) return res.status(400).send('TikTok sandbox callback is missing code or state.');
  try {
    const token = await tiktok.exchangeCode(String(code), String(state));
    const user = await tiktok.getUser(token.accessToken);
    res.type('html').send(`<!doctype html><meta charset="utf-8"><title>TikTok Sandbox Connected</title><h1>TikTok sandbox connected</h1><p>Account: ${String(user.user?.display_name || token.openId || 'Connected').replace(/[<&>]/g, '')}</p><p>This isolated test does not store the TikTok token.</p>`);
  } catch (error) {
    res.status(400).send(`TikTok sandbox test failed: ${String(error.message).replace(/[<&>]/g, '')}`);
  }
});

module.exports = router;
