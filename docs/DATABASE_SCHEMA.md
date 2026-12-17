# Database Schema — MongoDB / Mongoose

All workspace-owned collections include `workspaceId: ObjectId` (indexed, required), `createdAt`, and `updatedAt`.

## Collections

| Collection | Purpose | Key Indexes / Constraints |
|---|---|---|
| `users` | Account identity, hashed password (`scrypt`), profile, `activeWorkspaceId` | Unique `{ email: 1 }` |
| `workspaces` | Tenant workspace, slug, owner, IANA `timezone`, settings | Unique `{ slug: 1 }`, `{ ownerId: 1 }` |
| `memberships` | User-to-workspace membership, `role`, `status` (`active`/`invited`/`removed`) | Unique `{ workspaceId: 1, userId: 1 }` |
| `brand_profiles` | Description, audience, tone, products, goals, prohibited claims, style, languages | Unique `{ workspaceId: 1 }` |
| `social_accounts` | Provider (`facebook`/`instagram`), `providerAccountId`, AES-GCM `encryptedCredentials`, scopes, `capabilities`, `tokenExpiresAt`, `status` | Unique `{ workspaceId: 1, provider: 1, providerAccountId: 1 }` |
| `oauth_states` | Hashed CSRF state, workspace, user, provider, redirect, TTL expiration | Unique `{ stateHash: 1 }`, TTL `{ expiresAt: 1 }` |
| `posts` | Author, base caption, hashtags, media asset IDs, campaign, `approvalStatus`, computed `overallStatus`, `revision` | `{ workspaceId: 1, overallStatus: 1, updatedAt: -1 }` |
| `post_targets` | Per-account publishing record: `postId`, `socialAccountId`, platform overrides, `scheduledAt` (UTC), `timezone`, `status`, `providerPostId`, `normalizedError`, `revision` | `{ workspaceId: 1, scheduledAt: 1, status: 1 }`, `{ postId: 1 }` |
| `media_assets` | Storage key, provider (`local`/`s3`), MIME type, size, dimensions, duration, folder, tags, `source` (`upload`/`ai`) | `{ workspaceId: 1, folder: 1, createdAt: -1 }` |
| `publish_jobs` | Durable worker job intent: `postTargetId`, `idempotencyKey`, `revision`, `plannedAt`, `status`, `attemptCount`, `maxAttempts`, `leaseOwner`, `leaseExpiresAt`, `errorClass`, `queueJobId` | Unique `{ idempotencyKey: 1 }`, `{ status: 1, plannedAt: 1 }` |
| `analytics_snapshots` | Account/post metrics where unavailable metrics are strictly `null`, `periodStart`, `periodEnd`, `collectedAt`, `source` | `{ workspaceId: 1, socialAccountId: 1, postId: 1, collectedAt: -1 }` |
| `approvals` | Post revision, requester, reviewer, `decision` (`pending`/`approved`/`revision_requested`/`rejected`), notes | `{ workspaceId: 1, postId: 1, createdAt: -1 }` |
| `conversations` | Phase 8 unified inbox schema (comments/DMs, status, assignee, sentiment) | `{ workspaceId: 1, socialAccountId: 1, updatedAt: -1 }` |
| `ai_generations` | Workflow, provider, model, `promptVersion`, input metadata, structured output, token/cost usage | `{ workspaceId: 1, workflow: 1, createdAt: -1 }` |
| `hashtag_sets` | Reusable named hashtag collections per workspace | `{ workspaceId: 1, name: 1 }` |
| `subscriptions` | Phase 8 plan, billing provider, external IDs, state, limits | Unique `{ workspaceId: 1 }` |
| `usage_records` | Metered usage by `period` (`YYYY-MM`) and `metric` | Unique `{ workspaceId: 1, period: 1, metric: 1 }` |
| `webhook_events` | Provider event deduplication key, type, verified signature flag, redacted payload, processing state | Unique `{ provider: 1, eventKey: 1 }` |
| `notifications` | Recipient user, workspace, type, title, message, link, `readAt` | `{ workspaceId: 1, recipientId: 1, readAt: 1, createdAt: -1 }` |
| `audit_logs` | Actor, workspace, action, resourceType, resourceId, redacted metadata | `{ workspaceId: 1, createdAt: -1 }` |

## Data Safety Rules

- `encryptedCredentials` uses `select: false` in Mongoose so accidental queries never leak credentials.
- All timestamps are persisted in UTC; presentation converts to `workspace.timezone` (or target-specific `timezone`).
- Deleting a `media_asset` is blocked if any `post_target` referencing it is in `scheduled`, `publishing`, or `pending_approval` status.
