# Flowra Secret Rotation Procedure

This procedure rotates credentials without storing their values in Git, chat,
PM2 output, logs, screenshots, or application settings exports.

## Rules

1. Treat a secret printed by a terminal, CI log, browser console, or chat as compromised.
2. Create the replacement at the provider before disabling the old value.
3. Store replacements only in a root-owned VPS environment file or approved secret manager.
4. Validate one narrowly scoped operation, then revoke the old credential.
5. Record the date, owner, affected service, and validation result without recording the value.

## Telegram Operational Alerts

1. In BotFather, revoke the exposed bot token and request a replacement token.
2. On the VPS, replace only `FLOWRA_ALERT_TELEGRAM_BOT_TOKEN` in `/etc/flowra/alerts.env`.
3. Keep `/etc/flowra/alerts.env` owned by root with permission `0600`.
4. Confirm `FLOWRA_ALERT_TELEGRAM_CHAT_ID` is the intended direct-message or group ID.
5. Run `deploy.ps1 -Flowra`; deployment loads this file before creating the PM2 process.
6. Send one test alert. Verify delivery without printing `pm2 env`, `printenv`, or the file contents.
7. Check `/var/log/flowra/flowra-error.log` for errors, not the secret environment.

## Flowra Encryption And Media Secrets

1. Generate replacement values with a cryptographically secure generator.
2. Rotate `FLOWRA_MEDIA_SECRET` first. Existing signed `/data` links become invalid; files remain intact.
3. Rotate `FLOWRA_ENC_KEY` only with an OAuth channel reconnection/re-encryption plan. Existing encrypted channel tokens cannot be decrypted with only the new key.
4. Restart Flowra and validate media access plus one YouTube channel reconnect before retiring the old encryption key.

## External Integrations

- Cloudflare: create a least-privilege replacement token, update the worker deployment secret, validate DNS/worker behavior, then revoke the old token.
- Gemini/Vertex: create or rotate restricted provider keys, update the VPS secret storage, run the admin connection test, then revoke the old key.
- YouTube OAuth: revoke/reconnect the affected channel from Flowra and verify upload/read access. Do not export OAuth client JSON or refresh tokens.
- Webhooks: create a new receiver secret and coordinate an overlap or cutover with the receiver before replacing it in Flowra.
- Flowra API keys: create a replacement least-privilege key, update the integration, verify it, then revoke the old key from the API Keys page.

## Incident Closeout

1. Review provider audit logs and Flowra operational logs for unauthorized use.
2. Revoke active sessions/API keys if the scope of exposure is uncertain.
3. Update the credential inventory status without adding secret values.
4. Create a follow-up issue for any missed validation or customer-impact assessment.
