# Contoh cURL — Flowra Studio API

## API Key
Setiap request ke rute terlindungi perlu header `X-API-Key: sk_live_xxxxxxxxxxxx` (termasuk dari localhost). Rute publik seperti `/api/health` tidak memerlukannya.

## Tasks

### List task
```bash
curl -H "X-API-Key: sk_live_xxx" http://localhost:3000/api/tasks
```

### List task by status
```bash
curl -H "X-API-Key: sk_live_xxx" http://localhost:3000/api/tasks?status=pending
```

### Detail task
```bash
curl -H "X-API-Key: sk_live_xxx" http://localhost:3000/api/tasks/42
```

### Import video dari URL
```bash
curl -X POST -H "Content-Type: application/json" -H "X-API-Key: sk_live_xxx" \
  -d '{"url":"https://example.com/video.mp4","channel_id":1,"mode":"direct","metadata":{"title":"Video Saya","tags":"vlog,travel"}}' \
  http://localhost:3000/api/tasks/import-url
```

### Statistik
```bash
curl -H "X-API-Key: sk_live_xxx" http://localhost:3000/api/tasks/stats/summary
```

### Start task
```bash
curl -X POST -H "X-API-Key: sk_live_xxx" http://localhost:3000/api/tasks/42/start
```

## Shorts

### Konversi TikTok → Shorts
```bash
curl -X POST -H "Content-Type: application/json" -H "X-API-Key: sk_live_xxx" \
  -d '{"url":"https://www.tiktok.com/@user/video/123456789","language":"id","hook_mode":"auto"}' \
  http://localhost:3000/api/shorts/create
```

### Preview metadata TikTok
```bash
curl -X POST -H "Content-Type: application/json" \
  -d '{"url":"https://www.tiktok.com/@user/video/123456789","language":"id"}' \
  http://localhost:3000/api/shorts/preview
```

## API Keys

API-key management is session-only. Use the session token returned by `/api/auth/login`; an API key cannot create, enumerate, or revoke other keys.

### List keys
```bash
curl -H "Authorization: Bearer SESSION_TOKEN" http://localhost:3000/api/apikeys
```

### Generate key
```bash
curl -X POST -H "Content-Type: application/json" -H "Authorization: Bearer SESSION_TOKEN" \
  -d '{"name":"n8n integration","scopes":"all"}' \
  http://localhost:3000/api/apikeys
```

### Revoke key
```bash
curl -X DELETE -H "Authorization: Bearer SESSION_TOKEN" http://localhost:3000/api/apikeys/1
```

## Webhooks

### List webhook
```bash
curl -H "X-API-Key: sk_live_xxx" http://localhost:3000/api/webhooks
```

### Tambah webhook
```bash
curl -X POST -H "Content-Type: application/json" -H "X-API-Key: sk_live_xxx" \
  -d '{"name":"Notify n8n","url":"https://n8n.myserver.com/webhook/yt","events":["task.completed","task.failed"]}' \
  http://localhost:3000/api/webhooks
```

### Hapus webhook
```bash
curl -X DELETE -H "X-API-Key: sk_live_xxx" http://localhost:3000/api/webhooks/1
```

### Test webhook
```bash
curl -X POST -H "X-API-Key: sk_live_xxx" http://localhost:3000/api/webhooks/1/test
```

### Logs webhook
```bash
curl -H "X-API-Key: sk_live_xxx" http://localhost:3000/api/webhooks/1/logs
```

## Assets

### Daftar audio
```bash
curl -H "X-API-Key: sk_live_xxx" http://localhost:3000/api/assets/audio
```

## Swagger UI
Buka di browser: [http://localhost:3000/api/docs](http://localhost:3000/api/docs)
