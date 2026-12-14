# Flowra Production Architecture

## Current deployment contract

Flowra is intentionally a **single-instance application** today. Run exactly one Node.js process (`instances: 1`, PM2 fork mode) against one SQLite database on host-local persistent storage. The process owns the in-memory work queue, scheduler, retention timer, Socket.IO connections, and SQLite writer. Do not use PM2 cluster mode, multiple containers, Kubernetes replicas, or a shared/NFS SQLite file.

The reverse proxy may be redundant, but it must route application traffic to only that one Flowra process. Running multiple application processes can duplicate scheduled work, split Socket.IO clients, race queue state, and exceed SQLite's intended write-concurrency model.

```mermaid
flowchart LR
    U[Browser / API client] -->|HTTPS + WebSocket| P[Reverse proxy<br/>TLS termination]
    P -->|HTTP + Upgrade<br/>127.0.0.1:3100| A[Flowra Node.js<br/>one PM2 fork]
    A --> Q[In-process queue<br/>and scheduler]
    A --> S[Socket.IO]
    A --> D[(SQLite WAL<br/>local persistent disk)]
    A --> F[(Media/data files<br/>local persistent disk)]
    B[Verified backup job] -->|SQLite online backup API| D
    B --> R[(Off-host backup store)]
```

## Data model

The ERD represents the foreign keys created by `backend/db/database.js`. Some logical relationships, such as `activity_log.task_id` and `quota_usage.channel_id`, are not enforced by foreign keys and are shown as dotted logical links.

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : owns
    USERS ||--o{ TASKS : owns
    USERS ||--o{ CHANNELS : owns
    USERS ||--o{ TEMPLATES : owns
    USERS ||--o{ API_KEYS : owns
    USERS ||--o{ WEBHOOKS : owns
    USERS ||--o{ RENDER_PRESETS : owns
    USERS ||--o{ USER_SETTINGS : owns
    USERS ||--o{ INVOICES : receives
    USERS ||--o{ PLAN_USAGE : consumes
    USERS o|--o{ INVOICES : approves
    CHANNELS o|--o{ TASKS : receives
    WEBHOOKS ||--o{ WEBHOOK_LOGS : records
    TASKS ||..o{ ACTIVITY_LOG : describes
    CHANNELS ||..o{ QUOTA_USAGE : measures

    USERS {
      int id PK
      string username UK
      string role
      string plan
    }
    TASKS {
      int id PK
      int user_id FK
      int channel_id FK
      string status
      string source_path
      int scheduled_at
    }
    CHANNELS {
      int id PK
      int user_id FK
      string channel_id UK
    }
    SESSIONS {
      string id PK
      int user_id FK
      int expires_at
    }
    API_KEYS {
      int id PK
      int user_id FK
      string key UK
    }
    WEBHOOKS {
      int id PK
      int user_id FK
      string url
    }
    WEBHOOK_LOGS {
      int id PK
      int webhook_id FK
    }
    TEMPLATES {
      int id PK
      int user_id FK
    }
    RENDER_PRESETS {
      int id PK
      int user_id FK
    }
    USER_SETTINGS {
      int user_id PK,FK
      string key PK
    }
    INVOICES {
      string id PK
      int user_id FK
      int approved_by FK
      string status
    }
    PLAN_USAGE {
      int user_id PK,FK
      string month PK
    }
    ACTIVITY_LOG {
      int id PK
      int task_id
    }
    QUOTA_USAGE {
      int id PK
      int channel_id
    }
```

## Task lifecycle

Transitions vary by direct upload, render, scheduling, retry, and TikTok paths. This diagram captures the persisted states used by the queue and routes; `failed` and `render_failed` can be retried.

```mermaid
stateDiagram-v2
    [*] --> pending: import
    [*] --> queued: direct/TikTok import
    pending --> queued: enqueue
    pending --> rendering: processing requested
    pending --> scheduled: schedule
    scheduled --> queued: due
    queued --> rendering: render pipeline
    queued --> uploading: direct upload
    rendering --> rendered: render succeeds
    rendering --> render_failed: render fails
    rendered --> queued: channel upload requested
    rendered --> completed: render-only task
    queued --> completed: pipeline succeeds
    uploading --> completed: upload succeeds
    queued --> failed: processing fails
    uploading --> failed: upload fails
    failed --> queued: retry
    render_failed --> rendering: retry
    completed --> [*]
```

## Horizontal-scaling path

Horizontal scaling is a future architecture change, not a deployment switch. Complete these changes before increasing application replicas:

1. Replace SQLite with a network database such as PostgreSQL, including tested migrations, transactions, connection pooling, backups, and point-in-time recovery.
2. Move the in-memory queue to a durable broker/worker system. Use idempotency keys, leases, retry limits, dead-letter handling, and atomic task claiming.
3. Elect one scheduler or implement distributed locks so each due task is emitted once.
4. Move media to shared object storage; do not share a local filesystem between replicas.
5. Add a Socket.IO cluster adapter such as Redis and configure proxy affinity only if the selected transport still requires it.
6. Move sessions, rate limits, OAuth state, and other process/database-local coordination to shared stores.
7. Separate API, scheduler, and worker roles; define graceful drain behavior and readiness checks.
8. Prove duplicate-delivery safety, failover, rolling deployment, and load behavior before setting replicas above one.

Until that program is complete, scaling means increasing CPU/RAM/disk performance for the single Flowra host and moving static proxy/TLS duties outward, not adding Flowra processes.
