# Architecture — PulseDeck

## 1. Pattern

Modular monolith (Next.js App Router + Route Handlers + shared domain packages) paired with an independently deployed persistent Node.js background worker (`apps/worker`).

```mermaid
graph TD
    U[User / Team / Agency] --> W[Next.js Dashboard]
    W --> A[Route Handlers /api/*]
    A --> R[Auth.js + RBAC Guard]
    A --> M[(MongoDB / Mongoose)]
    A --> S[AI Service]
    A --> O[Object Storage]
    M -. Durable Job Queue & Polling .-> J[Persistent Node.js Worker]
    J --> P[Social Platform Adapters]
    P --> F[Facebook Graph API]
    P --> I[Instagram Graph API]
    F --> H[Verified Webhook Handler]
    I --> H
    H --> M
    J --> M
    S --> AI[Gemini API]
```

## 2. Package Boundaries

- `@social-ai/config`: Zod-validated environment loader, AES-256-GCM credential encryption, HMAC media URL signer, structured JSON logger with deep token redaction, normalized `AppError` hierarchy.
- `@social-ai/types`: Canonical TypeScript types for roles, statuses, platform capabilities, normalized errors, AI workflow contracts, and analytics metrics.
- `@social-ai/validation`: Zod schemas shared between Next.js API routes, client forms, AI JSON parsing, and worker dispatch checks.
- `@social-ai/database`: Cached Mongoose connection manager, all 18 blueprint collections plus `hashtag_sets` and `oauth_states`, strict indexes/constraints, and tenant-safe helper functions.
- `@social-ai/auth`: Password hashing (`crypto.scrypt` with per-user random salt + timing-safe compare), signed HTTP-only session cookie helper (compatible with Auth.js/JWT patterns and Next.js Edge/Node runtimes), workspace resolution, and RBAC permission matrix.
- `@social-ai/storage`: `StorageProvider` interface supporting AWS S3 / Cloudflare R2 (`@aws-sdk/client-s3`) and HMAC-signed private local dev disk storage.
- `@social-ai/integrations`: `SocialPlatformAdapter` interface, `FacebookPageAdapter` (Graph API v21.0), `InstagramProfessionalAdapter` (linked IG Business/Creator container publish + insights), capability discovery, error normalization, and Meta webhook signature verification.
- `@social-ai/ai`: Gemini REST provider, strict `AbortController` timeouts, Zod output validation, prompt versioning (`v1.0.0`), multilingual prompts (`en`, `hi`, `bn`), and 7 structured workflows.

## 3. Publishing Reliability Guarantees

1. **DB-first intent**: Scheduling creates/updates `post_targets` (`status: "scheduled"`) and inserts a durable `publish_jobs` record (`idempotencyKey = "${targetId}:rev${revision}"`, `status: "queued"`) in MongoDB for the persistent worker.
2. **Atomic lease claim**: Worker claims a job via `findOneAndUpdate` matching allowed statuses and expired/missing lease, transitioning to `publishing` with `leaseExpiresAt`.
3. **Pre-dispatch verification**: Re-reads `post_target` and `social_account`, verifying target is not cancelled, `revision` matches, account is active, token decrypts, and media format satisfies platform capabilities.
4. **Independent per-account outcome**: Each `post_target` succeeds, retries, fails, or moves to `needs_reconciliation` independently. Post summary status is recomputed across targets (`partial_success` when mixed).
5. **Ambiguous timeout protection**: If a network timeout occurs *after* dispatching a mutating Graph API publish request, the job enters `needs_reconciliation` rather than retrying blindly, preventing duplicate posts.
6. **Recovery sweeper**: Periodically scans MongoDB for un-queued due jobs (`pending_enqueue`, `queued`, `retry_scheduled`) and expired `publishing` leases.

## 4. Security Architecture

- **Tenant isolation**: All workspace data scoped by `workspaceId`, enforced server-side from verified `Membership` documents.
- **RBAC**: `owner`, `admin`, `editor`, `approver`, `viewer` enforced per API route via `hasPermission(role, action)`.
- **OAuth CSRF protection**: Cryptographically random `state` stored hashed in MongoDB (`oauth_states`) with 10-minute TTL and single-use consumption.
- **Webhook integrity**: `GET` hub challenge timing-safe compare; `POST` `X-Hub-Signature-256` HMAC-SHA256 verification against raw request body; deduplication via unique `(provider, eventKey)`.
- **Credential encryption**: AES-256-GCM at rest with per-encryption random 12-byte IV and auth tag.
- **Media safety**: MIME allowlist, size limit enforcement, path traversal prevention, workspace ownership checks, and active-job deletion locks.
