import type { NextRequest } from 'next/server';
import {
  MediaAsset,
  Post,
  PostTarget,
  recordAuditLog,
  SocialAccount,
} from '@social-ai/database';
import { createPostSchema, normalizeHashtag } from '@social-ai/validation';
import { handleRouteError, jsonOk, parseJsonBody, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'post:read');
    const sp = req.nextUrl.searchParams;
    const status = sp.get('status');
    const page = Math.max(1, Number(sp.get('page') ?? 1));
    const limit = Math.min(50, Math.max(1, Number(sp.get('limit') ?? 20)));

    const filter: Record<string, unknown> = { workspaceId: ctx.workspace._id };
    if (status && status !== 'all') filter.overallStatus = status;

    const [posts, total] = await Promise.all([
      Post.find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Post.countDocuments(filter),
    ]);

    const targets = await PostTarget.find({
      postId: { $in: posts.map((p) => p._id) },
      workspaceId: ctx.workspace._id,
      provider: 'facebook',
    }).lean();

    const accountIds = Array.from(new Set(targets.map((t) => t.socialAccountId.toString())));
    const accounts = await SocialAccount.find(
      { _id: { $in: accountIds }, workspaceId: ctx.workspace._id },
      { accountName: 1, provider: 1, username: 1, status: 1 }
    ).lean();
    const accountMap = new Map(accounts.map((a) => [a._id.toString(), a]));

    const targetsByPost = new Map<string, typeof targets>();
    for (const t of targets) {
      const pid = t.postId.toString();
      const arr = targetsByPost.get(pid) ?? [];
      arr.push(t);
      targetsByPost.set(pid, arr);
    }

    return jsonOk({
      posts: posts.map((p) => ({
        id: p._id.toString(),
        title: p.title ?? null,
        caption: p.caption,
        hashtags: p.hashtags,
        mediaAssetIds: p.mediaAssetIds.map((id) => id.toString()),
        gifUrl: p.gifUrl ?? null,
        backgroundStyle: p.backgroundStyle ?? null,
        audience: p.audience ?? { type: 'public', countries: [] },
        campaign: p.campaign ?? null,
        tags: p.tags,
        format: p.format ?? null,
        approvalStatus: p.approvalStatus,
        overallStatus: p.overallStatus,
        revision: p.revision,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
        targets: (targetsByPost.get(p._id.toString()) ?? []).map((t) => {
          const acc = accountMap.get(t.socialAccountId.toString());
          return {
            id: t._id.toString(),
            socialAccountId: t.socialAccountId.toString(),
            accountName: acc?.accountName ?? 'Disconnected account',
            provider: t.provider,
            status: t.status,
            scheduledAt: t.scheduledAt?.toISOString() ?? null,
            publishedAt: t.publishedAt?.toISOString() ?? null,
            timezone: t.timezone,
            providerPostId: t.providerPostId ?? null,
            normalizedError: t.normalizedError ?? null,
          };
        }),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'post:create');
    const input = await parseJsonBody(req, createPostSchema);

    // Ensure all referenced media assets belong to this workspace
    if (input.mediaAssetIds.length > 0) {
      const validMediaCount = await MediaAsset.countDocuments({
        _id: { $in: input.mediaAssetIds },
        workspaceId: ctx.workspace._id,
      });
      if (validMediaCount !== new Set(input.mediaAssetIds).size) {
        return jsonOk(
          { error: { code: 'INVALID_MEDIA', message: 'One or more media assets do not belong to this workspace.' } },
          400
        );
      }
    }

    const hashtags = Array.from(new Set(input.hashtags.map(normalizeHashtag).filter(Boolean)));

    const post = await Post.create({
      workspaceId: ctx.workspace._id,
      authorUserId: ctx.user._id,
      title: input.title || null,
      caption: input.caption,
      hashtags,
      mediaAssetIds: input.mediaAssetIds,
      gifUrl: input.gifUrl || null,
      backgroundStyle: input.backgroundStyle || null,
      audience: input.audience ?? { type: 'public', countries: [] },
      campaign: input.campaign || null,
      tags: input.tags,
      format: input.format ?? null,
      approvalStatus: ctx.workspace.requireApproval ? 'pending_approval' : 'not_required',
      overallStatus: 'draft',
      revision: 1,
    });

    if (input.targets.length > 0) {
      const accounts = await SocialAccount.find({
        _id: { $in: input.targets.map((t) => t.socialAccountId) },
        workspaceId: ctx.workspace._id,
      }).lean();
      const accountMap = new Map(accounts.map((a) => [a._id.toString(), a]));

      const targetDocs = [];
      for (const t of input.targets) {
        const acc = accountMap.get(t.socialAccountId);
        if (!acc) continue;
        targetDocs.push({
          workspaceId: ctx.workspace._id,
          postId: post._id,
          socialAccountId: acc._id,
          provider: acc.provider,
          captionOverride: t.captionOverride ?? null,
          hashtagsOverride: t.hashtagsOverride
            ? Array.from(new Set(t.hashtagsOverride.map(normalizeHashtag).filter(Boolean)))
            : null,
          mediaAssetIdsOverride: t.mediaAssetIdsOverride ?? null,
          format: t.format ?? input.format ?? null,
          scheduledAt: t.scheduledAt ? new Date(t.scheduledAt) : null,
          timezone: t.timezone ?? ctx.workspace.timezone,
          status: 'draft',
          revision: 1,
        });
      }
      if (targetDocs.length > 0) {
        await PostTarget.insertMany(targetDocs);
      }
    }

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'post.created',
      resourceType: 'post',
      resourceId: post._id.toString(),
    });

    return jsonOk({ id: post._id.toString(), overallStatus: post.overallStatus }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
