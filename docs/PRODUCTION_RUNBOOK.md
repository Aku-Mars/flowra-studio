# Flowra Production Runbook

## Internal Secrets

- `FLOWRA_ENC_KEY` adalah key AES-256-GCM untuk mengenkripsi access token dan refresh token YouTube di database. Jangan menggantinya sebelum seluruh channel lama direconnect atau token lama dimigrasikan, karena ciphertext lama tidak dapat didekripsi dengan key baru.
- `FLOWRA_MEDIA_SECRET` adalah HMAC secret untuk signed media token berumur pendek pada URL `/data`. Rotasi hanya membatalkan link media sementara yang masih aktif; file dan session login tidak terhapus.
- Webhook secret berbeda untuk setiap webhook. Flowra memakai secret ini untuk membuat header signature HMAC agar penerima dapat memastikan payload benar berasal dari Flowra dan tidak diubah dalam perjalanan.

## Clean Application Data Reset

Gunakan hanya setelah backup terverifikasi. Command mempertahankan seluruh row `users` dan `api_keys`, tetapi menghapus session sehingga semua akun harus login ulang.

```bash
node scripts/reset-application-data.cjs
node scripts/reset-application-data.cjs --apply --preserve-users-and-api-keys
node scripts/reset-application-data.cjs --apply --preserve-users-and-api-keys --preserve-sessions
```

Command pertama adalah dry-run. Command kedua menghapus channel/OAuth token, task, batch, template, jadwal, quota/usage, billing, webhook, log, preset, user settings, global settings, dan session, kemudian menginisialisasi default settings kembali. Tambahkan `--preserve-sessions` untuk deployment yang harus mempertahankan session login yang ada.

## Deployment baseline

- Supported runtime: Node.js 22 LTS, PM2, FFmpeg, and a reverse proxy on a maintained Linux host.
- Run one Flowra process only. `backend/ecosystem.config.cjs` pins PM2 to fork mode and one instance.
- Keep `FLOWRA_DB_PATH` and `FLOWRA_DATA_DIR` on host-local persistent storage with owner-only write access. Do not place SQLite on NFS, SMB, or an ephemeral container layer.
- Store secrets outside Git in a root/service-account-readable environment file or secret manager. `.env.example` contains paths only.
- Back up the database and media independently; a DB backup does not include source/rendered media or credential files.

## First deployment

1. Create an unprivileged `flowra` service account and directories such as `/opt/flowra`, `/var/lib/flowra`, `/var/lib/flowra/data`, and `/var/backups/flowra`.
2. Set directory ownership to the service account and permissions to `0700` for state/backup locations. Keep the code directory non-writable at runtime where practical.
3. Install from a reviewed commit with `PUPPETEER_SKIP_DOWNLOAD=true npm ci --ignore-scripts` in the project root and `npm ci --prefix backend`. Review package lifecycle needs before relaxing `--ignore-scripts` at the root.
4. Provide `NODE_ENV`, `PORT`, `FLOWRA_DB_PATH`, and `FLOWRA_DATA_DIR` through PM2 or a protected environment file. Never commit OAuth clients, service accounts, API keys, session tokens, or webhook secrets.
5. Start from `flowra/backend` with `pm2 start ecosystem.config.cjs` and persist the PM2 process list with the host's supported startup mechanism.
6. Confirm `pm2 describe flowra-studio` shows `exec mode: fork` and exactly one process.
7. Verify the local listener with `curl --fail --silent --show-error --max-time 5 http://127.0.0.1:3100/ > /dev/null`.
8. Configure TLS and proxying, then verify public HTTPS, login, an authenticated API operation, and a live Socket.IO update.

## Public URL, Apache, TLS, and WebSocket

Production canonical URL: `https://app.example.com/`.

- DNS: Cloudflare `A` record `app.example.com` points to the VPS. Keep it DNS-only for HTTP-01 certificate issuance; enable Cloudflare proxy only after validating WebSocket and origin TLS behavior.
- TLS: certificate paths are `/etc/letsencrypt/live/app.example.com/` and renewal is scheduled by Certbot.
- Apache templates tracked in `deploy/`:
  - `apache-flowra-subdomain.conf` for HTTP/ACME and proxy;
  - `apache-flowra-subdomain-ssl.conf` for HTTPS proxy;
  - `apache-flowra-legacy-redirect.conf` for permanent legacy redirects.
- Legacy `https://example.com/flowra/*` redirects `301` to the same path on `app.example.com`. Keep it for at least 12 months.

After DNS, TLS, or proxy updates, run:

```bash
apache2ctl configtest && systemctl reload apache2
curl --fail --silent --show-error https://app.example.com/api/ready
```

The following Nginx example is an equivalent reference for other hosts.

Use a current Nginx release. Replace `flowra.example.com` and certificate paths. The backend trusts one proxy hop, so do not expose port 3100 publicly or add untrusted intermediate proxies without reviewing that setting.

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

limit_req_zone $binary_remote_addr zone=flowra_api:10m rate=10r/s;

server {
    listen 80;
    listen [::]:80;
    server_name flowra.example.com;
    location /.well-known/acme-challenge/ { root /var/www/acme; }
    location / { return 301 https://$host$request_uri; }
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name flowra.example.com;

    ssl_certificate /etc/letsencrypt/live/flowra.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/flowra.example.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    client_max_body_size 2g;
    proxy_connect_timeout 5s;
    proxy_read_timeout 300s;
    proxy_send_timeout 300s;

    location /api/ {
        limit_req zone=flowra_api burst=30 nodelay;
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /socket.io/ {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_buffering off;
    }

    location / {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Run `nginx -t` before reload. Automate certificate renewal and alert when certificate lifetime is below 21 days. The application currently allowlists WebSocket origins in backend code; the public origin must match that allowlist exactly before deployment.

## Database backup

The backup utility uses `better-sqlite3`'s online backup API, so committed WAL pages are included in a consistent snapshot while Flowra runs. Never copy only the main `.sqlite` file while the application is live.

```bash
cd /opt/flowra
FLOWRA_DB_PATH=/var/lib/flowra/database.sqlite \
  node scripts/backup-sqlite.cjs --output-dir /var/backups/flowra
```

Each run refuses overwrite, runs `PRAGMA integrity_check` and `PRAGMA foreign_key_check`, and writes a SHA-256 JSON manifest. Schedule daily backups, encrypt before off-host transfer, restrict access, and monitor both job exit status and backup age. A practical starting retention is 7 daily, 5 weekly, and 12 monthly copies, adjusted for recovery objectives and regulation. Regularly restore a sampled backup on an isolated host.

## Restore

Restore is validation-only unless `--apply` is supplied. Always test the selected backup first:

```bash
node scripts/restore-sqlite.cjs \
  --backup /var/backups/flowra/flowra-TIMESTAMP.sqlite \
  --target /var/lib/flowra/database.sqlite
```

For a production replacement:

1. Announce downtime and stop ingress or enable a proxy maintenance response.
2. Run `pm2 stop flowra-studio`; verify no Flowra Node process remains and no job/FFmpeg child is writing state.
3. Run the validation-only command and compare its SHA-256 to the separately stored manifest.
4. Run `node scripts/restore-sqlite.cjs --backup /var/backups/flowra/flowra-TIMESTAMP.sqlite --target /var/lib/flowra/database.sqlite --apply --replace --confirm-stopped`.
5. The script archives the existing DB, WAL, and SHM with `.pre-restore-TIMESTAMP` suffixes. Do not remove these until the restored service has passed validation and retention policy permits deletion.
6. Start Flowra, inspect logs, authenticate, inspect queue/task counts, and run a controlled low-risk operation.
7. Restore ingress only after checks pass.

To rehearse without touching production state, use `--apply` with a new target path in an isolated directory and start a separate test process against that path on a non-public port.

## Secret rotation

See `SECRET_ROTATION.md` for the Flowra-specific, provider-by-provider rotation procedure and the Telegram incident response steps.

Inventory includes OAuth client/service-account files, channel OAuth tokens, API keys, webhook signing secrets, external AI/TTS keys, session IDs, and TLS private keys. Some values are stored in SQLite; a database backup is therefore sensitive and must be encrypted/access-controlled like a credential.

1. Create the replacement secret at its provider with least privilege and record owner/expiry in the secret manager.
2. Deploy the replacement to the protected runtime store or update it through the authenticated Flowra administration path. Do not place values in shell history, tickets, chat, Git, PM2 config, or command output.
3. Restart only if the specific integration does not load values dynamically.
4. Validate with a low-risk request and inspect redacted logs.
5. Revoke the old credential only after validation. For webhook secrets, coordinate an overlap window or scheduled cutover with consumers.
6. Invalidate active sessions/API keys when compromise is suspected, rotate dependent secrets, and review audit/provider logs.
7. Trigger an immediate encrypted backup after a successful planned rotation if recovery policy requires the new configuration; expire older backups according to incident policy if compromise occurred.

Rotate TLS automatically, provider credentials at least on provider guidance, and immediately on personnel change, exposure, or anomalous use. Application-managed API keys should be replaced rather than edited in place where possible.

## Monitoring and alerting

Monitor externally every minute and alert after multiple consecutive failures:

- HTTPS reachability and expected page marker on `/` with a five-second timeout.
- Authenticated `/api/health` response and latency. The route is currently behind API/session authentication; use a least-privilege monitor identity and never put its token in a URL.
- Socket.IO connect/authenticate/heartbeat through the public proxy.
- PM2 process count exactly one, restart count, event-loop responsiveness, RSS, CPU, and unhandled-error logs.
- Disk free space/inodes for database, backup, temporary, and media volumes; alert before 80% and page before 90%.
- SQLite backup success, verified manifest, off-host replication, and age of newest successful backup.
- Queue depth and age by status, tasks stuck in `queued`, `rendering`, `uploading`, or `scheduled`, failure ratio, scheduler lag, and webhook failure ratio.
- TLS expiry, Nginx 4xx/5xx rates, upstream latency, upload failures, FFmpeg failures, and provider quota exhaustion.

Logs must be centralized with retention and access control. Redact authorization headers, cookies/session IDs, API keys, OAuth tokens, webhook secrets, request bodies containing credentials, and signed media URLs. Do not log environment dumps or database rows from credential-bearing tables.

## Release and rollback

1. Require green CI, review dependency audit artifacts, tag the exact release commit, and record schema/data compatibility.
2. Take and verify an online DB backup immediately before deployment. Record its checksum and commit SHA.
3. Drain/stop the single process, deploy immutable code, run both `npm ci` commands, and restart with PM2.
4. Validate process count, HTTPS, authentication, API boundaries, Socket.IO, queue state, and logs before declaring success.
5. If code-only rollback is schema-compatible, stop Flowra, deploy the previous commit and lockfiles, reinstall, restart, and validate.
6. If the release changed data/schema incompatibly, stop Flowra and use the verified restore procedure. This discards post-backup writes from the active database, so obtain incident-owner approval and preserve the failed DB/sidecars for recovery and forensics.
7. Never run two versions simultaneously against SQLite. Never roll back by copying a live main DB file or deleting WAL/SHM files.

Rollback triggers include sustained 5xx errors, failed authentication, queue duplication/corruption, inability to process tasks, failed schema startup, or unacceptable latency. Record timeline, selected backup/checksum, archived DB paths, release commits, validation evidence, and any known lost-write window.
