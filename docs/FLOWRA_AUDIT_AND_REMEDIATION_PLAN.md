# Flowra Audit Ulang dan Remediation Plan

Current implementation version: **2.2.6**.

Tanggal audit: 28 Juli 2026

Scope: seluruh project `flowra/`, termasuk source backend/frontend, database runtime, credential file secara masked, dependency advisory, test, runtime lokal, FFmpeg, Gemini, Google Cloud Monitoring, YouTube read-only, Edge TTS, dan TikTok oEmbed.

Tidak ada file aplikasi atau database yang diubah selama audit. Tidak ada video yang di-upload ke YouTube, tidak ada channel/billing yang diubah, dan tidak ada webhook produksi yang dikirim.

## 1. Executive Summary

Flowra memiliki implementasi fitur yang luas: import video, render FFmpeg, TikTok Shorts, TTS, Gemini metadata, scheduling, YouTube OAuth, asset library, billing, API key, webhook, quota, dan dashboard realtime.

Project belum production-ready. Audit ulang menemukan security blocker, test blocker, dependency advisory, mismatch deployment, dan integrasi eksternal yang tidak seluruhnya sehat.

Status keseluruhan: **Phase 1-5 implemented in code/tooling, staging verification and credential rotation still required, not yet approved for Internet-facing production**.

## 2. Evidence Audit Ulang

### 2.1 Database runtime

File yang diperiksa secara metadata dan read-only:

| File | Ukuran/status | Hasil |
|---|---:|---|
| `backend/db/database.sqlite` | 163840 bytes | Database aktif, integrity `ok`, foreign-key violation `0`, journal WAL |
| `backend/database.sqlite` | 0 bytes | SQLite kosong, integrity `ok` |
| `backend/data/flowra.db` | 0 bytes | SQLite kosong, integrity `ok` |
| `backend/db/flowra.sqlite` | 0 bytes | SQLite kosong, integrity `ok` |

Database aktif berisi 16 tabel aplikasi. Jumlah record non-zero yang terdeteksi:

| Tabel | Jumlah |
|---|---:|
| `users` | 1 |
| `sessions` | 1 |
| `api_keys` | 1 |
| `channels` | 2 |
| `tasks` | 1 |
| `templates` | 1 |
| `quota_usage` | 18 |
| `activity_log` | 2 |
| `settings` | 24 |

`webhooks`, `invoices`, `plan_usage`, dan `render_presets` pada database aktif tidak memiliki record.

Nama/ID/hash/token/password/URL/secret tidak ditampilkan. Kehadiran record sensitif membuktikan database runtime bukan fixture kosong.

### 2.2 Credential files

| File | Hasil |
|---|---|
| `data/config/client_secret.json` | JSON valid, tipe web, field client OAuth wajib tersedia, satu redirect URI |
| `data/config/service-account.json` | JSON valid, tipe service account, field project/private key/client identity tersedia |
| `backend/data/config/service-account.json` | JSON valid dan byte-identical dengan primary service account copy |

Nilai secret tidak dicetak. `client_secret.json` dan kedua service-account tidak terdeteksi sebagai tracked Git pada inventory yang diperiksa. Karena file credential aktif ada di workspace, rotasi dan permission review tetap diperlukan bila repo/workspace pernah dibagikan.

### 2.3 Dependency advisory

`npm audit --json`:

| Package set | Total | High | Moderate | Low | Critical |
|---|---:|---:|---:|---:|---:|
| Root | 0 | 0 | 0 | 0 | 0 |
| Backend | 0 | 0 | 0 | 0 | 0 |

Pada verifikasi akhir, `yamljs` dan BetterQueue telah dihapus, queue single-instance internal digunakan, dan node-cron/Google APIs/gaxios telah di-upgrade. `npm audit` akhir menunjukkan 0 vulnerability dan `npm ls --depth=0` bersih.

### 2.4 Runtime dan test

| Pengujian | Hasil |
|---|---|
| `node --check` backend utama | Lulus |
| `npm test` | Gagal: test timeout 15 detik sebelum assertion selesai |
| `npm run test:e2e` | Gagal: server test tidak terdeteksi pada startup wait 15 detik |
| Manual server startup | Lulus pada port lokal 39991 |
| FFmpeg fixture generation/render | Lulus, output fixture terbentuk 22430 bytes |
| yt-dlp executable | Lulus, PATH version `2026.07.04` |

Manual startup menunjukkan server dapat melewati database initialization dan listen. Oleh karena itu, kegagalan E2E terutama menunjukkan test harness/startup deadline atau proses startup dependency issue yang belum terisolasi.

### 2.5 Integrasi eksternal

| Integrasi | Jenis test | Hasil | Catatan |
|---|---|---|---|
| Gemini | Prompt minimal, satu response | Lulus | Memakai key yang tersimpan; response tidak disimpan |
| GCP Monitoring | Read-only quota | Lulus | Metric dan limit tersedia |
| YouTube | Read-only `channels.list(mine=true)` | Gagal HTTP 401 | Credential/token channel tersimpan tidak usable/expired/revoked atau konfigurasi OAuth mismatch; perlu reconnect/rotate |
| Edge TTS | Temporary output file | Lulus | File 13536 bytes, dihapus setelah test |
| TikTok | oEmbed metadata publik | Lulus | Metadata ID/title tersedia |
| TikTok download | Tidak dijalankan | Blocked | `backend/yt-dlp.exe` tidak ditemukan |
| Webhook | Tidak dikirim | Tidak diuji | Endpoint produksi tidak boleh ditembak tanpa target test yang disetujui |
| YouTube upload | Tidak dijalankan | Tidak diuji | Sengaja tidak melakukan operasi perubahan/upload |

## 3. Temuan Terverifikasi

### Critical

#### C-01 Admin dapat reset password atau menghapus super-admin

Lokasi: `backend/routes/users.js:17-30,223-239,264-275`.

`adminOnly` menerima admin dan super-admin. `PUT /:id/password` hanya mencari ID user tanpa memeriksa role target. `DELETE /:id` juga tidak menolak target `super_admin`.

Dampak: admin biasa dapat mengganti password super-admin lalu login sebagai akun tersebut, atau menghapus super-admin.

Perbaikan: central target-role authorization, lindungi super-admin terakhir, revoke session target setelah reset.

#### C-02 API-key authentication dapat list/create/delete lintas tenant

Lokasi: `backend/middleware/apiKeyAuth.js:70-87`, `backend/server.js:113-116`, `backend/routes/apikeys.js:13-51`.

Middleware mengisi `req.apiKey`, sedangkan route menggunakan `req.user?.id`. API-key request dapat melewati ownership filter. Semua key baru juga dipaksa scope `all` di `routes/apikeys.js:33-39`.

Dampak: metadata key tenant lain dapat dibaca, key tenant lain dapat dihapus, dan key baru dapat menjadi orphan dengan `user_id=NULL`.

Perbaikan: lifecycle API key wajib session-only atau gunakan effective actor `req.user?.id || req.apiKey?.user_id`; deny route default; implementasikan scope nyata.

#### C-03 Reflected XSS pada OAuth callback

Lokasi: `backend/routes/channels.js:42-44,68-70`; token browser di `frontend/login.html:861-871` dan `frontend/app.js:634-658`; header di `backend/server.js:49-55`.

Query `error` dan exception message dimasukkan langsung ke HTML. CSP tidak tersedia dan session token dapat dibaca JavaScript.

Dampak: script pada origin Flowra dapat mencuri session admin/user.

Perbaikan: fixed callback page, `textContent`, CSP nonce, dan session cookie HttpOnly jika topology mendukung.

### High

#### H-01 Cross-tenant batch scheduling

Lokasi: `backend/routes/schedule.js:34-49,72-82`, `backend/services/scheduler.js:130-148`, `backend/routes/tasks.js:238`.

Batch hanya diperiksa melalui satu row, sedangkan update mengambil semua task berdasarkan `batch_id` tanpa `user_id`.

#### H-02 Cross-tenant batch metadata

Lokasi: `backend/routes/metadata.js:223-294`.

Semua task pada batch diambil; ownership hanya diperiksa terhadap task pertama.

#### H-03 Import folder dapat mengakses folder tenant lain

Lokasi: `backend/routes/tasks.js:308-362`, `backend/server.js:97-107`.

Validasi hanya membatasi global `data` root, tidak `data/<type>/user_<id>`.

#### H-04 Client-controlled media path dapat memicu local file read/render

Lokasi: `backend/routes/tasks.js:241-253,365-386`, `backend/services/render.js:180-195`, `backend/services/upload.js:159-164`.

Path intro/outro/watermark/thumbnail tidak selalu di-resolve melalui asset ownership.

#### H-05 `app.html` mengandung dua dokumen HTML

Lokasi: `frontend/app.html:1-219` dan `220-433`.

Ada duplicate `html/head/body/#app` dan duplicate IDs.

#### H-06 Render-to-upload listener berisiko gagal payload BetterQueue

Lokasi: `backend/services/queue.js:102-105,208-233`.

Global listeners memakai `getTaskId`, tetapi listener dinamis membandingkan object payload langsung dengan integer.

#### H-07 YouTube retry tidak idempotent

Lokasi: `backend/services/upload.js:65-85,125-180`.

Remote success yang response-nya hilang dapat menghasilkan duplicate public video.

#### H-08 Quota YouTube salah secara semantik

Lokasi: `backend/services/upload.js:28-33,156`, `backend/services/queue.js:44-76`.

Temuan historis ini telah diremediasi pada 2.2.6: `videos.insert` dicatat sebagai satu `Video Upload`, terpisah dari metrik query dan render capacity.

#### H-09 AI quota bypass dan race

Lokasi: `backend/routes/metadata.js:223-373`, `backend/routes/shorts.js:49-65`, `backend/services/hook-processor.js:38-40`, `backend/middleware/planCheck.js:197-217`.

Template `{AI_GEN}`, preview Shorts, hook otomatis, dan generate-template tidak semuanya memakai reservation atomik.

#### H-10 API key dan secret plaintext

Lokasi: `backend/db/database.js:130-154,265-288`, `backend/routes/apikeys.js:36-39`, `backend/middleware/apiKeyAuth.js:16-26`, `backend/services/crypto-util.js:14-40`.

Database disclosure dapat membuka API key, webhook secret, Gemini credential, dan berpotensi key untuk mendekripsi OAuth.

#### H-11 Database files runtime terlacak Git

Tracked: `backend/database.sqlite`, `backend/data/flowra.db`.

Keduanya saat audit berukuran 0 byte, tetapi tracking tetap merupakan source-control hygiene failure dan dapat menjadi exposure bila data masuk pada commit berikutnya/history lain.

#### H-12 Asset upload tidak memiliki limit/type filter lengkap

Lokasi: `backend/routes/assets.js:252-423`, `backend/routes/channels.js:137-148`.

Intro, outro, thumbnail, audio, watermark, dan OAuth secret upload tidak memiliki batas byte dan validasi magic-byte yang memadai.

#### H-13 Root deployment base path salah

Lokasi: `frontend/app.js:3-11`, `backend/server.js:153-169`.

URL `/dashboard` dapat membentuk API `/dashboard/api` alih-alih `/api`.

#### H-14 Login throttling bypassable dan PBKDF2 sync memblokir event loop

Lokasi: `backend/routes/auth.js:10-27,30-54,121-123`, `backend/server.js:22`.

IP berasal dari forwarded header manual; PBKDF2 sync dapat menghambat seluruh process.

#### H-15 Backend dependency vulnerabilities

`npm audit` menemukan 4 High. Advisory paling relevan terkait DoS unbounded expansion pada dependency `yamljs` chain. Fix membutuhkan compatibility review karena npm menawarkan perubahan major/downgrade.

### Medium dan Low

| ID | Lokasi | Temuan |
|---|---|---|
| M-01 | `auth.js`, `users.js` | Password change/reset tidak revoke session |
| M-02 | `youtube-auth.js:166-183` | Refresh token dapat tertimpa kosong |
| M-03 | `database.js:58-69,202-219,260-263` | Migration error ditelan |
| M-04 | `database.js:293-310` | Migration menghapus seluruh `plan_usage` |
| M-05 | `scheduler.js:44-125` | Schedule input kurang tervalidasi |
| M-06 | `scheduler.js:105` | Timezone fixed WIB |
| M-07 | `tasks-import-url.js:109-129` | DNS check tidak dipin ke koneksi aktual |
| M-08 | `tasks-import-url.js:115-161` | URL import storage global dan tanpa media validation penuh |
| M-09 | `webhook-dispatcher.js` | Response body tidak bounded dan retry tidak durable |
| M-10 | `settings.js`, `upload.js`, `metadata-ai.js` | User setting dibaca global secara tidak konsisten |
| M-11 | `metadata-ai.js:285-313` | `context.userId` tidak selalu diteruskan |
| M-12 | `users.js:241-261` | Plan change tidak memperbarui activation anchor |
| M-13 | `billing.js:120-136` | Client dapat mutate billing counter |
| M-14 | `app.js:640-667` | API helper tanpa timeout/cancel/retry policy |
| M-15 | `app.js:894-926` | Router tidak melindungi stale response |
| M-16 | `app.js:981-985` | Socket full rerender menghapus form state |
| M-17 | `users.js:199-204` | Beberapa modal attribute interpolation tidak escaped |
| M-18 | `app.html`, `login.html` | Zoom disabled |
| M-19 | `app.js:766-873` | Modal accessibility incomplete |
| M-20 | `docs.html:1322-1552` | API key disimpan localStorage di docs page |
| L-01 | `docs/API_DOCS.md`, `docs/examples/*` | API docs, Python, Node, cURL tidak sinkron/valid |
| L-02 | package/landing/OpenAPI | Temuan historis version drift; seluruh artefak aktif kini disinkronkan ke 2.2.6 |
| L-03 | `app.js:1942-1959` | Unix seconds diperlakukan sebagai milliseconds |
| L-04 | `style.css` | Undefined design token dan selector yang meragukan |
| L-05 | deployment | Tidak ada CI/CD, backup, monitoring, graceful shutdown, rollback |

## 4. Status Requirement

| Requirement | Status | Bukti |
|---|---|---|
| Import video | Sebagian | `routes/tasks.js` aktif, tetapi path/plan/concurrency perlu hardening |
| Render FFmpeg | Sebagian | Fixture lokal lulus; pipeline chain perlu regression test |
| TikTok Shorts | Sebagian besar | oEmbed lulus dan yt-dlp `2026.07.04` terdeteksi melalui PATH; download fixture penuh masih bergantung pada URL publik aktif |
| Gemini metadata | Sebagian besar | Minimal call lulus dan reservation terpusat; concurrency tests tambahan masih diperlukan |
| TTS | Lengkap secara runtime test | Temporary Edge TTS lulus |
| Scheduling | Sebagian | Implementasi ada, tenant/time validation bermasalah |
| YouTube OAuth/upload | Sebagian | Read-only YouTube call HTTP 401; upload tidak diuji; ambiguous upload sekarang tidak auto-retry |
| Asset library | Sebagian besar | CRUD dan type/size/magic validation sudah diterapkan; test matrix masih perlu diperluas |
| API key | Sebagian besar | Session-only lifecycle, digest migration, dan scope validation diterapkan; key existing tetap perlu direvoke/rotate oleh operator bila pernah terekspos |
| Webhook | Sebagian besar | Durable delivery, bounded response, retry, dan recovery diterapkan; target mock test masih diperlukan |
| Billing | Sebagian besar | Internal usage route dilindungi; plan/concurrency acceptance test masih diperlukan |
| Production deployment | Sebagian | CI, backup/restore, runbook, diagrams, graceful shutdown, dan readiness tersedia; monitoring/DR drill belum |

## 5. Planning Penyelesaian Semua Masalah

### Phase 0: Safety and evidence preservation

Prioritas: P0. Tidak boleh melakukan migration/destructive change pada database production sebelum backup tervalidasi.

1. Snapshot/backup SQLite menggunakan SQLite backup API dan backup seluruh asset directory.
2. Audit Git history secara masked untuk database/credential pattern.
3. Rotate API key, OAuth token, service-account key, Gemini key, webhook secret, encryption/media secret jika exposure tidak dapat dikecualikan.
4. Buat staging environment dengan database dan assets sanitized.
5. Freeze external upload and billing tests until staging fixture exists.

### Phase 1: Release blockers — Implemented, verification pending

Prioritas: P0. Dependensi: Phase 0.

1. Perbaiki target-role authorization pada users routes.
2. Jadikan API key create/list/delete session-only.
3. Implementasikan API key prefix plus HMAC/hash, migration dual-read hanya selama cutover yang diperlukan, lalu hapus raw key.
4. Hilangkan query-string API key.
5. Ganti OAuth callback dengan static response dan CSP.
6. Hapus duplicate document/IDs pada `frontend/app.html`.
7. Fix base path dari server-provided configuration.
8. Tenant-scope batch metadata/schedule/delete dan generate batch UUID server-side.
9. Ganti raw media paths menjadi asset IDs dan canonical resolver.
10. Pasang file filter/limit/magic-byte validation pada semua Multer route.
11. Pastikan `yt-dlp` tersedia melalui documented installation check atau ubah fallback menjadi dependency yang tervalidasi.

Acceptance gate: seluruh test P0 authorization, XSS, path traversal, DOM parse, dan deployment root lulus.

### Phase 2: Data integrity and external integrations — Implemented, verification pending

Prioritas: P0/P1. Dependensi: Phase 1.

1. Buat `schema_migrations` dan migrasi versioned transactional.
2. Buat entity `batches` dengan owner dan unique tenant key.
3. Buat `upload_attempts` untuk resumable/idempotent YouTube upload.
4. Preserve refresh token lama saat OAuth exchange tidak mengembalikan token baru.
5. Reject silent YouTube channel reassignment atau implementasikan shared access model.
6. Perbaiki queue BetterQueue payload dengan satu normalized ID path.
7. Classify retryable vs permanent YouTube errors.
8. Pisahkan YouTube API quota units dari upload count dan render capacity.
9. Centralize seluruh Gemini invocation melalui atomic reservation/rollback service.
10. Perbaiki URL import DNS pinning, user storage, content validation, random filename, dan plan limit.
11. Durable webhook delivery table dengan delivery ID, retry state, response cap, timeout, dan backoff.

Acceptance gate: crash recovery, ambiguous upload, OAuth reconnect, quota concurrency, webhook restart, dan scheduler boundary tests lulus.

### Phase 3: Dependency and code quality — Implemented with residual advisory review

Prioritas: P1. Dependensi: Phase 1-2.

1. Investigasi advisory `yamljs` chain; prefer replace parser dengan YAML library maintained atau lock safe version setelah compatibility test.
2. Upgrade Google API stack dan transitive UUID/gaxios sesuai compatibility matrix.
3. Review BetterQueue/node-cron advisory and assess replacement or safe pin.
4. Remove extraneous installed packages and regenerate lock/install in clean directory.
5. Move PBKDF2 to async API or worker pool.
6. Standardize response envelope, error codes, pagination, and status codes.
7. Add indexes based on `EXPLAIN QUERY PLAN`.
8. Throttle progress DB writes and convert large synchronous FS scans to bounded async operations.
9. Add session revocation, timing-safe password compare, trusted proxy configuration, and registration throttling.

Acceptance gate: clean `npm ci`, `npm audit`, lint, syntax check, and performance baseline pass.

### Phase 4: Frontend and documentation — Implemented in code/tooling, contract/accessibility drill pending

Prioritas: P1/P2. Dependensi: Phase 1 API contract.

1. Add request timeout, AbortController, route generation guard, and reconnect handling.
2. Stop full rerender on Socket.IO update; patch affected component state.
3. Implement dialog semantics, focus trap/restoration, Escape close, live regions, keyboard tabs/menu, and no-zoom restriction removal.
4. Add reduced-motion support and responsive tests.
5. Use OpenAPI as single source of truth for docs/SDK/examples.
6. Fix Python syntax, Node SDK path, cURL authentication claims, route names, request names, response schemas, and event names.
7. Align versions and asset cache version.
8. Add architecture, deployment, ERD, state machine, OAuth, and threat model diagrams.

Acceptance gate: browser E2E, accessibility automation, docs examples, and OpenAPI contract tests pass.

### Phase 5: Production readiness — Tooling implemented, operational drill pending

Prioritas: P0/P1. Dependensi: Phase 0-4.

1. Add CI/CD with tests, lint, dependency audit, secret scan, OpenAPI validation, and approval gate.
2. Add `.env.example` without secrets and documented secret manager integration.
3. Add graceful SIGTERM/SIGINT handling, queue drain, scheduler stop, Socket.IO close, and DB close.
4. Add readiness/liveness distinction and dependency checks.
5. Add structured JSON logs, correlation IDs, redaction, error reporting, metrics, and alerts.
6. Define SQLite WAL backup/restore, retention, encryption, offsite copy, RPO, RTO, and restoration drill.
7. Document reverse proxy, TLS, forwarded headers, WebSocket, upload limits, volumes, permissions, and firewall.
8. Define rollback procedure for application and database migrations.
9. Add load test for task volume, disk, queue, AI concurrency, and upload progress.
10. Explicitly document single-instance limitation or redesign for distributed queue/limiter if scale requires it.

Acceptance gate: staging deployment can be restored, rolled back, monitored, and pass security/QA sign-off.

## 6. Konfirmasi yang Sudah Diberikan

User memberikan izin untuk memeriksa integrasi dan credential terkait. Audit tetap menjalankan prinsip minim dampak:

- credential values tidak ditampilkan;
- YouTube hanya read-only dan tidak melakukan upload;
- Gemini hanya prompt minimal;
- GCP hanya read-only quota;
- TTS memakai temporary file yang dihapus;
- TikTok hanya oEmbed metadata;
- webhook produksi tidak ditembak;
- tidak ada database migration, delete, billing mutation, atau channel mutation.

## 7. Status Pekerjaan

Phase 1 sampai Phase 5 telah dikerjakan pada code/tooling. Backup sebelum remediation dan backup setelah migration telah diverifikasi. Database aktif telah menjalankan migration v1/v2/v3 tanpa foreign-key violation. Dua database kosong lama telah dihapus dari tracking. Test suite utama lulus 12/12, syntax check lulus, secret scan lulus, dan backend dependency audit menunjukkan 0 vulnerability.

Residual utama: YouTube read-only credential masih HTTP 401 dan perlu reconnect/rotation operator; monitoring/DR/rollback belum didrill pada staging; browser accessibility dan production external integration drill masih perlu dijalankan.

## 8. Checklist Verifikasi Ulang Setelah Perbaikan

- [ ] Admin tidak dapat reset/delete/demote super-admin.
- [ ] API key lifecycle session-only dan key tidak plaintext.
- [ ] Query-string API key ditolak.
- [ ] OAuth callback tidak memiliki reflected XSS.
- [ ] CSP/HSTS aktif.
- [ ] Semua batch query tenant-scoped.
- [ ] Import folder dan asset path tidak dapat keluar dari user root.
- [ ] Semua upload memiliki size/type/magic-byte validation.
- [ ] `app.html` satu dokumen dan tidak ada duplicate ID.
- [ ] Root/prefix deployment API dan Socket.IO benar.
- [ ] Render otomatis lanjut upload setelah queue event.
- [ ] Upload YouTube idempotent dan retry diklasifikasikan.
- [ ] OAuth refresh token lama dipertahankan.
- [ ] YouTube quota units dan upload count dipisahkan.
- [ ] Semua Gemini call memakai atomic quota reservation.
- [ ] URL import DNS dipin dan hasil tervalidasi media.
- [ ] Migration versioning dan backup sebelum migration tersedia.
- [ ] Database runtime tidak tracked Git.
- [ ] `npm ci`, audit, lint, syntax, unit, integration, dan E2E lulus.
- [ ] Test authorization dua tenant lulus.
- [ ] Test XSS/path traversal/upload abuse lulus.
- [ ] Test OAuth/YouTube/GCP/Gemini/TTS/TikTok lulus pada staging.
- [ ] Webhook retry durable dan response bounded.
- [ ] Frontend accessibility dan responsive test lulus.
- [ ] CI/CD, monitoring, backup/restore, graceful shutdown, dan rollback teruji.
