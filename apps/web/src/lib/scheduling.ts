import type { Types } from 'mongoose';
import { ConflictError, ValidationError } from '@social-ai/config';
import {
  MediaAsset,
  PostTarget,
  PublishJob,
  recomputePostOverallStatus,
  SocialAccount,
  type IPost,
} from '@social-ai/database';
import { getPlatformAdapter } from '@social-ai/integrations';

export interface TargetScheduleOutcome {
  targetId: string;
  socialAccountId: string;
  provider: string;
  status: string;
  queueMode: 'mongodb';
  queued: boolean;
  error?: string;
}

export async function validateAndScheduleTargets(params: {
  post: IPost;
  workspaceId: Types.ObjectId | string;
  plannedAt: Date;
  timezone: string;
  targetIds?: string[];
  requireApproval?: boolean;
}): Promise<TargetScheduleOutcome[]> {
  const filter: Record<string, unknown> = {
    postId: params.post._id,
    workspaceId: params.workspaceId,
  };
  if (params.targetIds?.length) {
    filter._id = { $in: params.targetIds };
  }

  const targets = await PostTarget.find(filter);
  if (targets.length === 0) {
    throw new ValidationError('Select at least one social account before scheduling or publishing.');
  }

  if (params.requireApproval && params.post.approvalStatus !== 'approved') {
    throw new ConflictError(
      'This workspace requires approval before scheduling or publishing. Request approval first.',
      'APPROVAL_REQUIRED'
    );
  }

  const accounts = await SocialAccount.find({
    _id: { $in: targets.map((t) => t.socialAccountId) },
    workspaceId: params.workspaceId,
  }).lean();
  const accountMap = new Map(accounts.map((a) => [a._id.toString(), a]));

  const outcomes: TargetScheduleOutcome[] = [];

  for (const target of targets) {
    if (target.status === 'published') {
      outcomes.push({
        targetId: target._id.toString(),
        socialAccountId: target.socialAccountId.toString(),
        provider: target.provider,
        status: 'published',
        queueMode: 'mongodb',
        queued: false,
        error: 'Target is already published.',
      });
      continue;
    }

    if (target.status === 'publishing') {
      outcomes.push({
        targetId: target._id.toString(),
        socialAccountId: target.socialAccountId.toString(),
        provider: target.provider,
        status: 'publishing',
        queueMode: 'mongodb',
        queued: false,
        error: 'Target is currently being published.',
      });
      continue;
    }

    const account = accountMap.get(target.socialAccountId.toString());
    if (!account || account.status === 'disconnected') {
      outcomes.push({
        targetId: target._id.toString(),
        socialAccountId: target.socialAccountId.toString(),
        provider: target.provider,
        status: target.status,
        queueMode: 'mongodb',
        queued: false,
        error: 'Social account is disconnected.',
      });
      continue;
    }

    const caption = target.captionOverride ?? params.post.caption;
    const hashtags = target.hashtagsOverride ?? params.post.hashtags;
    const assetIds = target.mediaAssetIdsOverride ?? params.post.mediaAssetIds;
    const assets = assetIds.length
      ? await MediaAsset.find({ _id: { $in: assetIds }, workspaceId: params.workspaceId }).lean()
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
      gifUrl: params.post.gifUrl ?? null,
      format: target.format ?? params.post.format,
    });

    if (!validation.valid) {
      outcomes.push({
        targetId: target._id.toString(),
        socialAccountId: target.socialAccountId.toString(),
        provider: target.provider,
        status: target.status,
        queueMode: 'mongodb',
        queued: false,
        error: validation.errors.map((e) => e.message).join(' '),
      });
      continue;
    }

    // Cancel previous pending jobs for this target and bump revision
    await PublishJob.updateMany(
      {
        postTargetId: target._id,
        status: { $in: ['pending_enqueue', 'queued', 'retry_scheduled'] },
      },
      { $set: { status: 'cancelled', completedAt: new Date() } }
    );

    const nextRevision = (target.revision ?? 0) + 1;
    target.revision = nextRevision;
    target.scheduledAt = params.plannedAt;
    target.timezone = params.timezone;
    target.status = 'scheduled';
    target.normalizedError = null;
    await target.save();

    // Persist durable job directly in the MongoDB job queue for the independent worker
    const idempotencyKey = `${target._id.toString()}:rev${nextRevision}`;
    await PublishJob.create({
      workspaceId: params.workspaceId,
      postId: params.post._id,
      postTargetId: target._id,
      socialAccountId: target.socialAccountId,
      idempotencyKey,
      revision: nextRevision,
      plannedAt: params.plannedAt,
      status: 'queued',
      maxAttempts: 3,
    });

    outcomes.push({
      targetId: target._id.toString(),
      socialAccountId: target.socialAccountId.toString(),
      provider: target.provider,
      status: 'scheduled',
      queueMode: 'mongodb',
      queued: true,
    });
  }

  await recomputePostOverallStatus(params.post._id);
  return outcomes;
}

export async function cancelTargets(params: {
  postId: Types.ObjectId | string;
  workspaceId: Types.ObjectId | string;
  targetIds?: string[];
}): Promise<number> {
  const filter: Record<string, unknown> = {
    postId: params.postId,
    workspaceId: params.workspaceId,
    status: { $in: ['scheduled', 'pending_approval', 'failed', 'draft'] },
  };
  if (params.targetIds?.length) {
    filter._id = { $in: params.targetIds };
  }

  const targets = await PostTarget.find(filter);
  let cancelledCount = 0;

  for (const target of targets) {
    await PublishJob.updateMany(
      {
        postTargetId: target._id,
        status: { $in: ['pending_enqueue', 'queued', 'retry_scheduled'] },
      },
      { $set: { status: 'cancelled', completedAt: new Date() } }
    );

    target.status = 'cancelled';
    target.revision = (target.revision ?? 0) + 1;
    await target.save();
    cancelledCount += 1;
  }

  await recomputePostOverallStatus(params.postId);
  return cancelledCount;
}
