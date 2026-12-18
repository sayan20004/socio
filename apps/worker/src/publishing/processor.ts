import { decryptJson, getEnv, logger } from '@social-ai/config';
import {
  incrementUsage,
  MediaAsset,
  notifyWorkspaceRoles,
  Post,
  PostTarget,
  PublishJob,
  recomputePostOverallStatus,
  recordAuditLog,
  SocialAccount,
  type IPublishJob,
} from '@social-ai/database';
import { getPlatformAdapter, type PublishMediaItem } from '@social-ai/integrations';
import { getStorageProvider } from '@social-ai/storage';
import type { NormalizedProviderError, SocialCredentials } from '@social-ai/types';

export interface ProcessResult {
  outcome:
    | 'published'
    | 'retry_scheduled'
    | 'failed'
    | 'needs_reconciliation'
    | 'skipped_stale_or_cancelled'
    | 'already_claimed';
  providerPostId?: string;
  error?: NormalizedProviderError;
}

export function computeRetryDelayMs(attemptCount: number): number {
  const baseMs = 30_000; // 30s
  const maxMs = 15 * 60_000; // 15m
  const exp = Math.min(Math.max(attemptCount - 1, 0), 6);
  const jitter = Math.floor(Math.random() * 5000);
  return Math.min(baseMs * Math.pow(2, exp) + jitter, maxMs);
}

/**
 * Atomically claims a durable PublishJob using a lease expiration.
 * Guarantees two concurrent workers never dispatch the same job simultaneously.
 */
export async function claimPublishJob(
  publishJobId: string,
  workerId: string,
  now = new Date()
): Promise<IPublishJob | null> {
  const leaseMs = getEnv().WORKER_LEASE_DURATION_MS;
  const leaseExpiresAt = new Date(now.getTime() + leaseMs);

  const claimed = await PublishJob.findOneAndUpdate(
    {
      _id: publishJobId,
      $or: [
        { status: { $in: ['pending_enqueue', 'queued'] }, plannedAt: { $lte: now } },
        { status: 'retry_scheduled', nextAttemptAt: { $lte: now } },
      ],
    },
    {
      $set: {
        status: 'publishing',
        leaseOwner: workerId,
        leaseExpiresAt,
        startedAt: now,
      },
      $inc: { attemptCount: 1 },
    },
    { new: true }
  );

  return claimed;
}

async function markJobCancelled(job: IPublishJob, reason: string): Promise<void> {
  await PublishJob.updateOne(
    { _id: job._id },
    {
      $set: {
        status: 'cancelled',
        leaseOwner: null,
        leaseExpiresAt: null,
        completedAt: new Date(),
        errorClass: 'cancelled',
        lastError: {
          code: 'JOB_CANCELLED',
          classification: 'permanent_error',
          message: reason,
          retryable: false,
        },
      },
    }
  );
}

async function failTargetAndJob(
  job: IPublishJob,
  error: NormalizedProviderError,
  finalStatus: 'failed' | 'needs_reconciliation'
): Promise<void> {
  const now = new Date();
  await PublishJob.updateOne(
    { _id: job._id },
    {
      $set: {
        status: finalStatus,
        leaseOwner: null,
        leaseExpiresAt: null,
        completedAt: now,
        errorClass: error.classification,
        lastError: error,
      },
    }
  );

  await PostTarget.updateOne(
    { _id: job.postTargetId, revision: job.revision },
    {
      $set: {
        status: finalStatus,
        normalizedError: error,
        attemptCount: job.attemptCount,
        lastAttemptAt: now,
      },
    }
  );

  await recomputePostOverallStatus(job.postId);

  if (error.requiresReconnect) {
    await SocialAccount.updateOne(
      { _id: job.socialAccountId },
      {
        $set: {
          status: error.classification === 'auth_error' ? 'expired' : 'revoked',
          lastError: error.message,
          lastHealthCheckAt: now,
        },
      }
    );
  }

  await notifyWorkspaceRoles({
    workspaceId: job.workspaceId,
    roles: ['owner', 'admin', 'editor'],
    type: 'publish_failed',
    title:
      finalStatus === 'needs_reconciliation'
        ? 'Publish outcome needs review'
        : 'Scheduled post failed to publish',
    message: error.message,
    link: '/queue',
  });

  await recordAuditLog({
    workspaceId: job.workspaceId,
    action: finalStatus === 'needs_reconciliation' ? 'post.publish_ambiguous' : 'post.publish_failed',
    resourceType: 'post_target',
    resourceId: job.postTargetId.toString(),
    metadata: {
      errorCode: error.code,
      classification: error.classification,
      attemptCount: job.attemptCount,
    },
  });
}

export async function processPublishJob(
  publishJobId: string,
  workerId: string
): Promise<ProcessResult> {
  const now = new Date();
  const job = await claimPublishJob(publishJobId, workerId, now);
  if (!job) {
    return { outcome: 'already_claimed' };
  }

  const target = await PostTarget.findOne({ _id: job.postTargetId, workspaceId: job.workspaceId });
  if (!target) {
    await markJobCancelled(job, 'Post target no longer exists.');
    return { outcome: 'skipped_stale_or_cancelled' };
  }

  if (target.status === 'cancelled' || target.status === 'published') {
    await markJobCancelled(job, `Target is already in status "${target.status}".`);
    return { outcome: 'skipped_stale_or_cancelled' };
  }

  if (target.revision !== job.revision) {
    await markJobCancelled(job, 'Target was modified/rescheduled; stale job skipped.');
    return { outcome: 'skipped_stale_or_cancelled' };
  }

  if (target.scheduledAt && target.scheduledAt.getTime() > Date.now() + 5000) {
    // Re-park job for future scheduledAt rather than publishing early
    await PublishJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: 'queued',
          plannedAt: target.scheduledAt,
          leaseOwner: null,
          leaseExpiresAt: null,
        },
        $inc: { attemptCount: -1 },
      }
    );
    return { outcome: 'skipped_stale_or_cancelled' };
  }

  const post = await Post.findOne({ _id: job.postId, workspaceId: job.workspaceId });
  if (!post) {
    await markJobCancelled(job, 'Parent post no longer exists.');
    return { outcome: 'skipped_stale_or_cancelled' };
  }

  // Transition target to publishing
  await PostTarget.updateOne(
    { _id: target._id, revision: job.revision },
    { $set: { status: 'publishing', lastAttemptAt: now, attemptCount: job.attemptCount } }
  );
  await recomputePostOverallStatus(post._id);

  // Load account WITH encrypted credentials
  const account = await SocialAccount.findOne({
    _id: target.socialAccountId,
    workspaceId: job.workspaceId,
  }).select('+encryptedCredentials');

  if (!account || account.status === 'disconnected' || !account.encryptedCredentials) {
    const err: NormalizedProviderError = {
      code: 'ACCOUNT_DISCONNECTED',
      classification: 'auth_error',
      message: 'Social account is disconnected or missing credentials. Reconnect the account.',
      retryable: false,
      requiresReconnect: true,
    };
    await failTargetAndJob(job, err, 'failed');
    return { outcome: 'failed', error: err };
  }

  let credentials: SocialCredentials;
  try {
    credentials = decryptJson<SocialCredentials>(account.encryptedCredentials);
  } catch {
    const err: NormalizedProviderError = {
      code: 'CREDENTIAL_DECRYPT_ERROR',
      classification: 'auth_error',
      message: 'Stored credentials could not be decrypted. Please reconnect the account.',
      retryable: false,
      requiresReconnect: true,
    };
    await failTargetAndJob(job, err, 'failed');
    return { outcome: 'failed', error: err };
  }

  if (credentials.expiresAt && new Date(credentials.expiresAt).getTime() <= Date.now()) {
    const err: NormalizedProviderError = {
      code: 'TOKEN_EXPIRED',
      classification: 'auth_error',
      message: `Access token for "${account.accountName}" has expired. Please reconnect.`,
      retryable: false,
      requiresReconnect: true,
    };
    await failTargetAndJob(job, err, 'failed');
    return { outcome: 'failed', error: err };
  }

  // Resolve effective content (platform overrides win)
  const caption = target.captionOverride ?? post.caption;
  const hashtags = target.hashtagsOverride ?? post.hashtags;
  const assetIds = target.mediaAssetIdsOverride ?? post.mediaAssetIds;

  const assets = assetIds.length
    ? await MediaAsset.find({ _id: { $in: assetIds }, workspaceId: job.workspaceId }).lean()
    : [];

  const adapter = getPlatformAdapter(account.provider);
  const validation = adapter.validatePost({
    caption,
    hashtags,
    media: assets.map((a) => ({
      mediaType: a.mediaType,
      sizeBytes: a.sizeBytes,
      mimeType: a.mimeType,
    })),
    gifUrl: post.gifUrl ?? null,
    format: target.format ?? post.format,
  });

  if (!validation.valid) {
    const err = validation.errors[0]!;
    await failTargetAndJob(job, err, 'failed');
    return { outcome: 'failed', error: err };
  }

  // Build signed URLs (and binary buffers for local Facebook uploads since Meta cannot reach localhost)
  const mediaItems: PublishMediaItem[] = [];
  for (const asset of assets) {
    const storage = getStorageProvider(asset.storageProvider);
    const url = await storage.getSignedDownloadUrl({
      key: asset.storageKey,
      mediaId: asset._id.toString(),
      workspaceId: asset.workspaceId.toString(),
      expiresInSec: 1800,
    });

    let buffer: Buffer | undefined;
    const isLocalUrl = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url);
    if (account.provider === 'facebook' && (asset.storageProvider === 'local' || isLocalUrl)) {
      try {
        buffer = await storage.getBuffer(asset.storageKey);
      } catch {
        const err: NormalizedProviderError = {
          code: 'MEDIA_FILE_MISSING',
          classification: 'permanent_error',
          message: `Attached file "${asset.originalName}" could not be read from local storage. Re-upload it and retry.`,
          retryable: false,
        };
        await failTargetAndJob(job, err, 'failed');
        return { outcome: 'failed', error: err };
      }
    }

    mediaItems.push({
      url,
      mediaType: asset.mediaType,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      buffer,
      filename: asset.originalName,
      width: asset.width ?? null,
      height: asset.height ?? null,
      durationSec: asset.durationSec ?? null,
    });
  }

  const result = await adapter.publishPost({
    providerAccountId: account.providerAccountId,
    credentials,
    caption,
    hashtags,
    media: mediaItems,
    gifUrl: post.gifUrl ?? null,
    audience: post.audience ?? { type: 'public', countries: [] },
    format: target.format ?? post.format,
    idempotencyKey: job.idempotencyKey,
  });

  if (result.ok && result.providerPostId) {
    const finishedAt = new Date();
    await PublishJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: 'published',
          resultProviderPostId: result.providerPostId,
          leaseOwner: null,
          leaseExpiresAt: null,
          completedAt: finishedAt,
          errorClass: null,
          lastError: null,
        },
      }
    );

    await PostTarget.updateOne(
      { _id: target._id, revision: job.revision },
      {
        $set: {
          status: 'published',
          providerPostId: result.providerPostId,
          providerPermalink: result.permalink ?? null,
          publishedAt: finishedAt,
          normalizedError: null,
          attemptCount: job.attemptCount,
          lastAttemptAt: finishedAt,
        },
      }
    );

    await recomputePostOverallStatus(post._id);
    await incrementUsage(job.workspaceId, 'posts_published', 1, finishedAt);

    await notifyWorkspaceRoles({
      workspaceId: job.workspaceId,
      roles: ['owner', 'admin', 'editor'],
      type: 'publish_success',
      title: `Published to ${account.provider === 'facebook' ? 'Facebook' : 'Instagram'}`,
      message: `"${post.title || caption.slice(0, 60) || 'Post'}" published to ${account.accountName}.`,
      link: '/queue',
    });

    await recordAuditLog({
      workspaceId: job.workspaceId,
      action: 'post.published',
      resourceType: 'post_target',
      resourceId: target._id.toString(),
      metadata: { provider: account.provider, providerPostId: result.providerPostId },
    });

    logger.info('Published post target', {
      publishJobId: job._id.toString(),
      provider: account.provider,
      providerPostId: result.providerPostId,
    });

    return { outcome: 'published', providerPostId: result.providerPostId };
  }

  const error: NormalizedProviderError = result.error ?? {
    code: 'UNKNOWN_PUBLISH_ERROR',
    classification: 'permanent_error',
    message: 'Publishing failed without a structured provider error.',
    retryable: false,
  };

  if (error.ambiguous) {
    await failTargetAndJob(job, error, 'needs_reconciliation');
    return { outcome: 'needs_reconciliation', error };
  }

  if (error.retryable && job.attemptCount < job.maxAttempts) {
    const delayMs = computeRetryDelayMs(job.attemptCount);
    const nextAttemptAt = new Date(Date.now() + delayMs);
    await PublishJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: 'retry_scheduled',
          plannedAt: nextAttemptAt,
          nextAttemptAt,
          leaseOwner: null,
          leaseExpiresAt: null,
          errorClass: error.classification,
          lastError: error,
        },
      }
    );
    await PostTarget.updateOne(
      { _id: target._id, revision: job.revision },
      {
        $set: {
          status: 'scheduled',
          normalizedError: error,
          attemptCount: job.attemptCount,
          lastAttemptAt: new Date(),
        },
      }
    );
    await recomputePostOverallStatus(post._id);
    return { outcome: 'retry_scheduled', error };
  }

  await failTargetAndJob(job, error, 'failed');
  return { outcome: 'failed', error };
}
