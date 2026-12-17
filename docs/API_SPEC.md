# API Specification — PulseDeck

All protected endpoints return JSON with consistent error envelopes:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable message",
    "details": {}
  }
}
```

## Authentication & Workspaces

| Method | Route | Role | Description |
|---|---|---|---|
| POST | `/api/auth/register` | Public | Register user, create default workspace + owner membership + brand profile |
| POST | `/api/auth/login` | Public | Sign in with email/password, issue signed HTTP-only session cookie |
| POST | `/api/auth/logout` | Any | Clear session cookie |
| GET | `/api/auth/me` | Auth | Return current user, workspaces, active workspace, role, provider status |
| POST | `/api/auth/forgot-password` | Public | Request password reset token (logs dev notice when SMTP not configured) |
| GET / POST | `/api/workspaces` | Auth | List user's workspaces / create new workspace |
| GET / PATCH / DELETE | `/api/workspaces/:id` | Member / Admin / Owner | Read, update workspace settings/timezone, or delete workspace |
| POST | `/api/workspaces/switch` | Member | Switch active workspace in session |

## Brand, Team, Approvals, Notifications, Audit

| Method | Route | Role | Description |
|---|---|---|---|
| GET / PUT | `/api/brand-profile` | Member / Editor+ | Get or update workspace brand profile |
| GET / POST | `/api/team` | Member / Admin+ | List memberships / invite team member |
| PATCH / DELETE | `/api/team/:memberId` | Admin+ | Update role or remove member |
| GET / POST | `/api/approvals` | Member / Approver+ | List approvals / request or decide approval |
| GET / PATCH | `/api/notifications` | Auth | List user notifications / mark read |
| GET | `/api/audit-logs` | Admin+ | List workspace audit trail |
| GET | `/api/system/status` | Auth | Non-secret status of MongoDB, job queue, Meta, AI, and storage |

## Social Accounts & Webhooks

| Method | Route | Role | Description |
|---|---|---|---|
| GET / POST | `/api/social/accounts` | Member / Admin+ | List accounts / initiate Meta OAuth flow |
| POST | `/api/social/accounts/:id/health` | Admin+ | Verify live connection health & token expiration |
| DELETE | `/api/social/accounts/:id` | Admin+ | Disconnect account & revoke stored encrypted credentials |
| GET | `/api/social/:provider/callback` | Public (state-verified) | OAuth callback, token exchange, Page & IG discovery |
| GET / POST | `/api/webhooks/meta` | Public (HMAC-verified) | Hub verification & deduplicated Meta webhook ingestion |

## Posts, Scheduling, Queue & Calendar

| Method | Route | Role | Description |
|---|---|---|---|
| GET / POST | `/api/posts` | Member / Editor+ | List/filter posts & targets / create draft |
| GET / PATCH / DELETE | `/api/posts/:id` | Member / Editor+ | Read, update (autosave/edit), or delete draft |
| POST | `/api/posts/:id/duplicate` | Editor+ | Duplicate post as new draft |
| POST | `/api/posts/:id/schedule` | Editor+ | Validate targets, persist durable jobs, enqueue |
| POST | `/api/posts/:id/publish` | Editor+ | Validate and queue immediate publish via worker |
| POST | `/api/posts/:id/cancel` | Editor+ | Cancel eligible scheduled/queued targets |
| POST | `/api/posts/:id/retry` | Editor+ | Retry eligible failed targets (new idempotency revision) |
| POST | `/api/posts/:id/request-approval` | Editor+ | Submit post for approver review |
| GET | `/api/queue` | Member | List `post_targets` joined with `publish_jobs` and account metadata |
| GET | `/api/calendar` | Member | Range query of `post_targets` for calendar views |
| PATCH | `/api/targets/:id/reschedule` | Editor+ | Atomic reschedule of a single target (drag-and-drop) |

## Media Library

| Method | Route | Role | Description |
|---|---|---|---|
| GET / POST | `/api/media` | Member / Editor+ | List/search media assets / upload multipart image or video |
| GET / PATCH / DELETE | `/api/media/:id` | Member / Editor+ | Read, tag/folder update, or guarded delete |
| GET | `/api/media/:id/file` | Signed URL / Auth | Serve authorized private local media with HMAC exp+sig |

## AI Content Studio

| Method | Route | Role | Description |
|---|---|---|---|
| POST | `/api/ai/generate` | Editor+ | Run validated AI workflow (`strategy`, `content_plan`, `caption`, `hashtags`, `creative`, `analytics_insights`, `engagement_reply`) |
| GET | `/api/ai/generations` | Member | List generation history & usage summary |
| GET / POST / DELETE | `/api/ai/hashtag-sets` | Member / Editor+ | Manage reusable hashtag sets |

## Analytics & Billing

| Method | Route | Role | Description |
|---|---|---|---|
| GET | `/api/analytics` | Member | Real snapshots, KPIs (null vs 0), account comparison, top posts |
| POST | `/api/analytics/sync` | Editor+ | Trigger official Meta insights sync for connected accounts |
| GET | `/api/billing/usage` | Member | Current period `usage_records` and subscription status |
