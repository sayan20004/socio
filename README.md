# PulseDeck — AI-Powered Social Media Management SaaS

Multi-tenant AI-powered social media management platform built with **Next.js App Router**, **TypeScript**, **MongoDB/Mongoose**, and official **Meta Graph API** (Facebook Pages & Instagram Professional accounts).

## Monorepo Layout

```text
social-ai/
├── apps/
│   ├── web/         # Next.js App Router dashboard, auth, API route handlers
│   └── worker/      # Persistent Node.js worker (durable MongoDB job queue & recovery)
├── packages/
│   ├── config/      # Env validation, AES-256-GCM crypto, structured logger with redaction
│   ├── types/       # Shared domain types, enums, capability & error contracts
│   ├── validation/  # Shared Zod schemas across API, UI, AI, and worker
│   ├── database/    # Mongoose connection, all 18+ collections, indexes, tenant-scoped services
│   ├── auth/        # Auth.js session config, scrypt password hashing, RBAC guards
│   ├── storage/     # S3/R2 adapter & HMAC-signed local dev disk adapter
│   ├── integrations/# PlatformAdapter interface, Facebook Page & Instagram Professional adapters
│   └── ai/          # Gemini REST provider + 7 structured multilingual workflows
├── tests/           # Vitest unit & MongoDB integration test suite
├── docs/            # ARCHITECTURE, PRD, DATABASE_SCHEMA, API_SPEC, ROADMAP
└── .env
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/PRD.md](docs/PRD.md)
- [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md)
- [docs/API_SPEC.md](docs/API_SPEC.md)
- [docs/ROADMAP.md](docs/ROADMAP.md)
- [AGENTS.md](AGENTS.md)

## Local Setup

1. **Prerequisites**: Node.js `>=20`, npm `>=10`, and MongoDB `>=7` (local `mongod` or MongoDB Atlas).
2. **Start MongoDB**:
   Start your local `mongod` service, or set your MongoDB Atlas connection string in `.env` (`MONGODB_URI`).
3. **Configure environment**:
   Edit the single root `.env` file (automatically loaded by `apps/web`, `apps/worker`, and scripts).
   Set at least `MONGODB_URI`, `AUTH_SECRET`, and `TOKEN_ENCRYPTION_KEY` (64 hex chars).
   - For **Meta OAuth & live publishing**: configure `META_APP_ID`, `META_APP_SECRET`, `META_OAUTH_REDIRECT_URI`, and `META_WEBHOOK_VERIFY_TOKEN`.
   - For **Instagram Unified Login**: set `META_IG_CONFIG_ID` to your Meta configuration ID and register the exact `META_OAUTH_REDIRECT_URI` in Meta.
   - For **live AI generation**: configure `GEMINI_API_KEY`.
   - For **cloud media storage**: set `STORAGE_PROVIDER=s3` and S3/R2 credentials.
4. **Install dependencies**:
   ```bash
   npm install
   ```
5. **Run web app and worker**:
   ```bash
   npm run dev          # http://localhost:3000
   npm run dev:worker   # separate terminal — persistent publishing worker
   ```

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Start Next.js dev server (`apps/web`) |
| `npm run dev:worker` | Start persistent worker with watch mode (`apps/worker`) |
| `npm run build` | Build Next.js production app + worker bundle |
| `npm run typecheck` | Run TypeScript strict check across all workspaces |
| `npm run lint` | Run ESLint on `apps/web` |
| `npm test` | Run Vitest unit & integration tests |
| `npm run db:indexes` | Sync Mongoose indexes explicitly |

## Security & Honesty Notes

- Live Meta publishing and insights require a configured Meta Developer App, granted permissions, eligible Facebook Pages / Instagram Professional accounts, and (for external users) Meta App Review / Advanced Access.
- Unavailable analytics metrics are stored and rendered as `null` ("Not available"), never coerced to fake numbers or zero.
- Access tokens are encrypted at rest with AES-256-GCM and redacted from all structured logs.
- No browser automation or scraping is ever used.

## Deployment

- **Web App (`apps/web`)**: Deploy on Vercel (or any Node 20+ host) with root directory `apps/web` and all environment variables configured.
- **Background Worker (`apps/worker`)**: Deploy as a persistent service on Railway / Render / Fly.io / ECS running `npm run start:worker` against the same `MONGODB_URI`, `TOKEN_ENCRYPTION_KEY`, `META_*`, and storage variables.
