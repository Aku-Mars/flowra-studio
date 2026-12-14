# TikTok Sandbox Test

This is an isolated Login Kit test endpoint. It does not use or modify the
existing `/api/shorts` downloader, task queue, TikTok processing, or Flowra
production user/channel data. It also does not persist TikTok access tokens.

## Runtime configuration

Store these only in the protected VPS environment, never in Git:

```env
FLOWRA_TIKTOK_SANDBOX_CLIENT_KEY=...
FLOWRA_TIKTOK_SANDBOX_CLIENT_SECRET=...
FLOWRA_TIKTOK_SANDBOX_REDIRECT_URI=https://app.example.com/api/tiktok-sandbox/callback
```

Register this exact callback URL in the TikTok Developer sandbox app:

`https://app.example.com/api/tiktok-sandbox/callback`

## Test flow

1. Authenticate to Flowra with a normal session.
2. Request `GET /api/tiktok-sandbox/status`.
3. Request `GET /api/tiktok-sandbox/auth/start`.
4. Open the returned `authorizationUrl` and complete TikTok sandbox consent.
5. TikTok redirects to the callback, which calls `user.info.basic`.

The callback only displays the account result and explicitly discards the
access token. Production integration requires a separate design for encrypted
token storage, disconnect/revocation, product approval, and publishing scopes.
