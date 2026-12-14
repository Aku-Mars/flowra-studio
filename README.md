# Flowra Studio

**Autonomous YouTube Video Production, Quota-Aware Scheduling, and Context-Grounded Comment Automation.**

Flowra Studio is a self-hosted, single-instance studio platform built with Node.js, Express, SQLite, FFmpeg, and a Python procedural artwork renderer. It streamlines local/URL video ingestion, automated short/long video rendering, quota-safe YouTube publishing, and grounded AI comment moderation.

## Key Features

- **Quota-Aware Publishing Scheduler:** Separates daily upload hits from YouTube Data API read/comment query units using `node-cron` and `better-queue`.
- **Procedural & AI Background Renderer:** Includes a mathematical NumPy/FFmpeg scenic backdrop generator alongside optional AI visual hooks (`renderer/`).
- **Context-Grounded Comment Replies:** Validates replies against video descriptions and domain knowledge rules to prevent hallucinated responses.
- **Multi-Tenant Security & Role Isolation:** Granular scoped API keys (digest-hashed), super-admin/admin separation, and OAuth callback hardening.
- **Real-Time Operations UI:** Vanilla JS dashboard with Socket.IO live queue progress, readiness probes (`/health`, `/ready`), and graceful shutdown.

## Project Structure

```text
flowra-studio/
├── backend/       # Express API, SQLite persistence, cron scheduler, services & routes
├── frontend/      # Single-page studio control UI
├── renderer/      # Procedural & FFmpeg rendering workers
├── sdk/           # Client/automation integration helpers
├── docs/          # Architecture, security rotation, and runbooks
└── scripts/       # Secret scan and maintenance utilities
```

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   cd backend && npm install
   ```
2. **Configure environment:**
   ```bash
   cp .env.example .env
   cp backend/.env.example backend/.env
   ```
3. **Run tests & start:**
   ```bash
   npm test
   npm start
   ```

## License

Released under the [MIT License](LICENSE).
