# Product Requirements Document (PRD) — PulseDeck

## Product Vision

PulseDeck is a multi-tenant AI-powered social media management SaaS for small businesses, content creators, marketing teams, and agencies. From one workspace dashboard, users can connect official Facebook Pages and Instagram Professional accounts, configure brand voice, generate multilingual AI content, manage reusable media, approve drafts, schedule posts in their workspace timezone, publish reliably via a persistent worker, inspect real publishing outcomes, and track verified analytics.

## Target Personas

- **Small Business Owner**: Wants fast AI-assisted posts in English, Hindi, or Bengali and reliable scheduling.
- **Content Creator**: Manages multiple profiles, hashtag sets, media assets, and publishing cadence.
- **Marketing Team / Approver**: Needs drafts, internal approval workflows, audit logs, and role permissions.
- **Agency (Phase 7–8)**: Manages multiple isolated client workspaces from one login.

## MVP Scope & Acceptance Criteria

- [x] Account registration, login, logout, password recovery flow, and multi-workspace creation/switching.
- [x] RBAC (`owner`, `admin`, `editor`, `approver`, `viewer`) enforced on server API routes.
- [x] Official Meta OAuth initiation/callback, encrypted token storage, account discovery, capability matrix, health check, and disconnect. (Honest `INTEGRATION_NOT_CONFIGURED` state when Meta credentials are unset.)
- [x] Brand profile & 7 structured AI workflows (Strategy, Content Plan, Caption, Hashtags, Creative/Image, Analytics Insights, Engagement Reply) with multilingual support (`en`, `hi`, `bn`), prompt versions, generation history, and usage tracking.
- [x] Media library with upload validation, folders, tags, search, signed download URLs, and active-job deletion protection.
- [x] Post composer with multi-account selection, platform-specific caption/media overrides, live previews, validation, drafts, autosave, duplication, publish now, and scheduling.
- [x] Monthly and weekly Content Calendar with explicit workspace timezone and drag-and-drop rescheduling.
- [x] Publishing Queue with independent per-account status, normalized errors, safe retry, cancel, reschedule, and reconciliation state.
- [x] Persistent background worker (`apps/worker`) polling the durable MongoDB job queue and recovery sweeper.
- [x] Analytics dashboard displaying real `analytics_snapshots` with explicit `null` ("Not available") vs `0` semantics.
- [x] Approvals, team invitations, audit logs, notifications, webhook verification/deduplication, privacy & data-deletion routes.
- [ ] Live end-to-end Meta posting (requires configured Meta App credentials, test Page/IG Professional account, and granted scopes).
- [ ] Phase 8: Live Stripe/Razorpay subscription billing, Unified Social Inbox DM/comment sync, agency-wide rollup reports.

## Non-Goals

- Never automate posting via browser scraping or unofficial private APIs.
- Never fabricate engagement, reach, or follower metrics.
- Never publish AI-generated content automatically without explicit user scheduling/approval.
