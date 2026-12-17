# AGENTS.md — Engineering Rules for AI Coding Agents

This repository implements **PulseDeck**, a multi-tenant AI-powered social media management SaaS using Next.js App Router, TypeScript, MongoDB/Mongoose, and official Meta Graph APIs.

## Architectural Rules

1. **Modular monolith + independent worker**: Keep domain logic in `packages/*`, HTTP/UI in `apps/web`, and scheduled/background execution in `apps/worker`. Never rely on web request handlers or in-memory timers as the sole publishing scheduler.
2. **Strict tenant isolation**: Every workspace-owned MongoDB collection must store `workspaceId`. Every API route and repository query must verify authenticated membership and RBAC server-side. Never trust client-supplied `workspaceId` without verifying an active `Membership` document.
3. **Never fake external integrations**:
   - Do not fabricate successful Facebook/Instagram publishes, OAuth connections, or analytics metrics.
   - Distinguish `null` (metric unavailable) from `0` (verified zero).
   - When Meta or AI credentials are absent, return explicit `INTEGRATION_NOT_CONFIGURED` / `AI_PROVIDER_NOT_CONFIGURED` responses (HTTP 503). Dev-only AI templates must be explicitly marked `provider: "local-template"` and gated behind `ALLOW_AI_DEV_TEMPLATES`.
4. **Secret & token safety**: Encrypt social provider credentials at rest using AES-256-GCM (`@social-ai/config`). Never return encrypted or decrypted tokens from API endpoints. Redact tokens/secrets in every structured log.
5. **Publishing reliability**:
   - Persist `post_targets` and durable `publish_jobs` (unique `idempotencyKey`, `status: "queued"`) in MongoDB for the independent worker.
   - Worker claims jobs atomically with lease expiration (`publishing` state), verifies revision/cancellation/permissions before dispatch, records `providerPostId` on success, retries only clearly transient errors with bounded backoff, stops on auth/permission errors, and moves ambiguous post-dispatch timeouts to `needs_reconciliation`.
   - Maintain independent status per social account; partial success must never mask a failure.
6. **Validation & types**: Share Zod schemas in `@social-ai/validation` and TypeScript contracts in `@social-ai/types`. Avoid `any`.

## Verification Commands

- `npm run typecheck` — strict TypeScript checks across web, worker, and tests.
- `npm run lint` — ESLint checks for Next.js web app.
- `npm test` — Vitest unit and integration tests.
- `npm run build` — production Next.js web build + worker bundle.
