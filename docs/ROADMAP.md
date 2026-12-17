# Development Roadmap — PulseDeck

| Phase | Deliverables | Status |
|---|---|---|
| **1** | Monorepo setup, auth, MongoDB/Mongoose, workspace isolation, RBAC, dashboard shell | Implemented (this build) |
| **2** | Official Facebook Page & Instagram Professional OAuth/account discovery, encrypted credentials, capability matrix, webhook handler | Implemented — requires live Meta App credentials for live verification |
| **3** | Media library with upload validation & delete protection, post composer with previews, drafts, autosave, publish-now | Implemented |
| **4** | MongoDB durable job queue, persistent Node.js worker, scheduling, calendar drag-and-drop, atomic leases, recovery sweeper, retries | Implemented |
| **5** | Brand profile, multilingual (`en`/`hi`/`bn`) AI Content Studio (Gemini provider + explicit local dev template option), hashtag sets, history | Implemented — requires `GEMINI_API_KEY` for live AI |
| **6** | Analytics snapshots, Recharts visualizations, null vs 0 truthfulness, Meta insights sync workflow, AI insights summary | Implemented — syncs live data when Meta insights permissions are granted |
| **7** | Team memberships, invitations, role management, internal approvals queue, audit logs, notifications | Implemented |
| **8** | Billing integration (Stripe/Razorpay), Unified Social Inbox DM/comment webhooks, agency rollup reporting, PDF/CSV exports | Architectural foundation & explicit UI shells ready |

## Next Steps Before Production Launch

1. Provision MongoDB Atlas (replica set).
2. Configure Meta Developer App, OAuth redirect URLs, Webhook callback URL, and test with an authorized app-role Facebook Page + linked Instagram Professional account.
3. Complete Meta Business Verification & App Review for Advanced Access before onboarding external customers.
4. Configure AWS S3 or Cloudflare R2 (`STORAGE_PROVIDER=s3`) so Meta servers can fetch uploaded media over public short-lived presigned URLs.
5. Deploy `apps/web` to Vercel and `apps/worker` to Railway / Render / Fly.io as a persistent process.
6. Set `ALLOW_AI_DEV_TEMPLATES=false` in production and configure `GEMINI_API_KEY`.
7. Add Sentry DSN and configure Playwright E2E CI pipeline.
