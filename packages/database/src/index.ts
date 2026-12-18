export * from './connection';
export * from './models/core';
export * from './models/social';
export * from './models/content';
export * from './services/post-status';
export * from './services/usage';

import {
  AuditLog,
  BrandProfile,
  Membership,
  Notification,
  Subscription,
  UsageRecord,
  User,
  Workspace,
} from './models/core';
import { Conversation, OAuthState, SocialAccount, WebhookEvent } from './models/social';
import {
  AIGeneration,
  AnalyticsSnapshot,
  Approval,
  HashtagSet,
  MediaAsset,
  Post,
  PostTarget,
  PublishJob,
  WorkerHeartbeat,
} from './models/content';

export async function syncAllIndexes(): Promise<void> {
  const models = [
    User,
    Workspace,
    Membership,
    BrandProfile,
    AuditLog,
    Notification,
    UsageRecord,
    Subscription,
    SocialAccount,
    OAuthState,
    WebhookEvent,
    Conversation,
    MediaAsset,
    Post,
    PostTarget,
    PublishJob,
    Approval,
    AnalyticsSnapshot,
    AIGeneration,
    HashtagSet,
    WorkerHeartbeat,
  ];
  await Promise.all(models.map((m) => m.syncIndexes()));
}
