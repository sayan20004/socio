import type { NextRequest } from 'next/server';
import { NotFoundError } from '@social-ai/config';
import {
  MediaAsset,
  Post,
  PostTarget,
  PublishJob,
  recomputePostOverallStatus,
  recordAuditLog,
  SocialAccount,
} from '@social-ai/database';
import { getStorageProvider } from '@social-ai/storage';
import { normalizeHashtag, updatePostSchema } from '@social-ai/validation';
import {
  assertValidObjectId,
  handleRouteError,
  jsonOk,
  parseJsonBody,
  requireWorkspace,
} from '@/lib/api';
import { cancelTargets } from '@/lib/scheduling';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'post ID');
    const ctx = await requireWorkspace(req, 'post:read');

    const post = await Post.findOne({ _id: id, workspaceId: ctx.workspace._id }).lean();
    if (!post) throw new NotFoundError('Post');

    const [targets, media] = await Promise.all([
      PostTarget.find({ postId: post._id, workspaceId: ctx.workspace._id }).lean(),
      post.mediaAssetIds.length
        ? MediaAsset.find({ _id: { $in: post.mediaAssetIds }, workspaceId: ctx.workspace._id }).lean()
        : Promise.resolve([]),
    ]);

    const accounts = await SocialAccount.find(
      { _id: { $in: targets.map((t) => t.socialAccountId) }, workspaceId: ctx.workspace._id },
      { accountName: 1, provider: 1, username: 1, status: 1, capabilities: 1 }
    ).lean();
    const accountMap = new Map(accounts.map((a) => [a._id.toString(), a]));

    const mediaWithUrls = await Promise.all(
      media.map(async (m) => {
        const storage = getStorageProvider(m.storageProvider);
        const url = await storage.getSignedDownloadUrl({
          key: m.storageKey,
          mediaId: m._id.toString(),
          workspaceId: m.workspaceId.toString(),
        });
        return {
          id: m._id.toString(),
          originalName: m.originalName,
          mimeType: m.mimeType,
          mediaType: m.mediaType,
          sizeBytes: m.sizeBytes,
          url,
        };
      })
    );

    return jsonOk({
      post: {
        id: post._id.toString(),
        title: post.title ?? null,
        caption: post.caption,
        hashtags: post.hashtags,
        mediaAssetIds: post.mediaAssetIds.map((m) => m.toString()),
        gifUrl: post.gifUrl ?? null,
        backgroundStyle: post.backgroundStyle ?? null,
        audience: post.audience ?? { type: 'public', countries: [] },
        media: mediaWithUrls,
        campaign: post.campaign ?? null,
        tags: post.tags,
        format: post.format ?? null,
        approvalStatus: post.approvalStatus,
        overallStatus: post.overallStatus,
        revision: post.revision,
        createdAt: post.createdAt.toISOString(),
        updatedAt: post.updatedAt.toISOString(),
        targets: targets.map((t) => {
          const acc = accountMap.get(t.socialAccountId.toString());
          return {
            id: t._id.toString(),
            socialAccountId: t.socialAccountId.toString(),
            accountName: acc?.accountName ?? 'Disconnected account',
            username: acc?.username ?? null,
            provider: t.provider,
            accountStatus: acc?.status ?? 'disconnected',
            captionOverride: t.captionOverride ?? null,
            hashtagsOverride: t.hashtagsOverride ?? null,
            mediaAssetIdsOverride: t.mediaAssetIdsOverride?.map((x) => x.toString()) ?? null,
            format: t.format ?? null,
            scheduledAt: t.scheduledAt?.toISOString() ?? null,
            publishedAt: t.publishedAt?.toISOString() ?? null,
            timezone: t.timezone,
            status: t.status,
            revision: t.revision,
            providerPostId: t.providerPostId ?? null,
            providerPermalink: t.providerPermalink ?? null,
            attemptCount: t.attemptCount,
            normalizedError: t.normalizedError ?? null,
          };
        }),
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'post ID');
    const ctx = await requireWorkspace(req, 'post:edit');
    const input = await parseJsonBody(req, updatePostSchema);

    const post = await Post.findOne({ _id: id, workspaceId: ctx.workspace._id });
    if (!post) throw new NotFoundError('Post');

    if (input.title !== undefined) post.title = input.title || null;
    if (input.caption !== undefined) post.caption = input.caption;
    if (input.hashtags !== undefined) {
      post.hashtags = Array.from(new Set(input.hashtags.map(normalizeHashtag).filter(Boolean)));
    }
    if (input.mediaAssetIds !== undefined) {
      const validCount = input.mediaAssetIds.length
        ? await MediaAsset.countDocuments({
            _id: { $in: input.mediaAssetIds },
            workspaceId: ctx.workspace._id,
          })
        : 0;
      if (validCount === new Set(input.mediaAssetIds).size) {
        post.set('mediaAssetIds', input.mediaAssetIds);
      }
    }
    if (input.gifUrl !== undefined) post.gifUrl = input.gifUrl || null;
    if (input.backgroundStyle !== undefined) post.backgroundStyle = input.backgroundStyle || null;
    if (input.audience !== undefined) {
      post.set('audience', {
        type: input.audience.type,
        countries: input.audience.type === 'restricted' ? input.audience.countries : [],
      });
    }
    if (input.campaign !== undefined) post.campaign = input.campaign || null;
    if (input.tags !== undefined) post.tags = input.tags;
    if (input.format !== undefined) post.format = input.format ?? null;

    post.revision = (post.revision ?? 1) + 1;
    await post.save();

    // Sync target selections if provided (preserving published/publishing targets)
    if (input.targets !== undefined) {
      const existingTargets = await PostTarget.find({
        postId: post._id,
        workspaceId: ctx.workspace._id,
      });
      const existingMap = new Map(existingTargets.map((t) => [t.socialAccountId.toString(), t]));
      const keepAccountIds = new Set(input.targets.map((t) => t.socialAccountId));

      // Remove only draft/cancelled/failed targets no longer selected
      for (const ex of existingTargets) {
        if (
          !keepAccountIds.has(ex.socialAccountId.toString()) &&
          ['draft', 'cancelled', 'failed'].includes(ex.status)
        ) {
          await PublishJob.deleteMany({ postTargetId: ex._id, status: { $ne: 'publishing' } });
          await PostTarget.deleteOne({ _id: ex._id });
        }
      }

      const accounts = await SocialAccount.find({
        _id: { $in: Array.from(keepAccountIds) },
        workspaceId: ctx.workspace._id,
      }).lean();
      const accountMap = new Map(accounts.map((a) => [a._id.toString(), a]));

      for (const tInput of input.targets) {
        const acc = accountMap.get(tInput.socialAccountId);
        if (!acc) continue;
        const ex = existingMap.get(tInput.socialAccountId);
        if (ex) {
          if (['published', 'publishing'].includes(ex.status)) continue;
          ex.captionOverride = tInput.captionOverride ?? null;
          ex.hashtagsOverride = tInput.hashtagsOverride
            ? Array.from(new Set(tInput.hashtagsOverride.map(normalizeHashtag).filter(Boolean)))
            : null;
          ex.set('mediaAssetIdsOverride', tInput.mediaAssetIdsOverride ?? null);
          ex.format = tInput.format ?? post.format ?? null;
          if (tInput.timezone) ex.timezone = tInput.timezone;
          ex.revision = (ex.revision ?? 1) + 1;
          await ex.save();
        } else {
          await PostTarget.create({
            workspaceId: ctx.workspace._id,
            postId: post._id,
            socialAccountId: acc._id,
            provider: acc.provider,
            captionOverride: tInput.captionOverride ?? null,
            hashtagsOverride: tInput.hashtagsOverride
              ? Array.from(new Set(tInput.hashtagsOverride.map(normalizeHashtag).filter(Boolean)))
              : null,
            mediaAssetIdsOverride: tInput.mediaAssetIdsOverride ?? null,
            format: tInput.format ?? post.format ?? null,
            scheduledAt: tInput.scheduledAt ? new Date(tInput.scheduledAt) : null,
            timezone: tInput.timezone ?? ctx.workspace.timezone,
            status: 'draft',
            revision: 1,
          });
        }
      }
      await recomputePostOverallStatus(post._id);
    }

    return jsonOk({ ok: true, revision: post.revision, updatedAt: post.updatedAt.toISOString() });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'post ID');
    const ctx = await requireWorkspace(req, 'post:delete');

    const post = await Post.findOne({ _id: id, workspaceId: ctx.workspace._id });
    if (!post) throw new NotFoundError('Post');

    await cancelTargets({ postId: post._id, workspaceId: ctx.workspace._id });
    await Promise.all([
      PublishJob.deleteMany({ postId: post._id, workspaceId: ctx.workspace._id }),
      PostTarget.deleteMany({ postId: post._id, workspaceId: ctx.workspace._id }),
      Post.deleteOne({ _id: post._id }),
    ]);

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'post.deleted',
      resourceType: 'post',
      resourceId: post._id.toString(),
    });

    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
