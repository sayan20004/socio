import type { NextRequest } from 'next/server';
import { NotFoundError } from '@social-ai/config';
import { Post, PostTarget } from '@social-ai/database';
import { assertValidObjectId, handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'post ID');
    const ctx = await requireWorkspace(req, 'post:create');

    const source = await Post.findOne({ _id: id, workspaceId: ctx.workspace._id }).lean();
    if (!source) throw new NotFoundError('Post');

    const duplicate = await Post.create({
      workspaceId: ctx.workspace._id,
      authorUserId: ctx.user._id,
      title: source.title ? `${source.title} (Copy)` : 'Copy of post',
      caption: source.caption,
      hashtags: source.hashtags,
      mediaAssetIds: source.mediaAssetIds,
      gifUrl: source.gifUrl ?? null,
      backgroundStyle: source.backgroundStyle ?? null,
      audience: source.audience ?? { type: 'public', countries: [] },
      campaign: source.campaign ?? null,
      tags: source.tags,
      format: source.format ?? null,
      approvalStatus: ctx.workspace.requireApproval ? 'pending_approval' : 'not_required',
      overallStatus: 'draft',
      revision: 1,
    });

    const sourceTargets = await PostTarget.find({
      postId: source._id,
      workspaceId: ctx.workspace._id,
    }).lean();

    if (sourceTargets.length > 0) {
      await PostTarget.insertMany(
        sourceTargets.map((t) => ({
          workspaceId: ctx.workspace._id,
          postId: duplicate._id,
          socialAccountId: t.socialAccountId,
          provider: t.provider,
          captionOverride: t.captionOverride ?? null,
          hashtagsOverride: t.hashtagsOverride ?? null,
          mediaAssetIdsOverride: t.mediaAssetIdsOverride ?? null,
          format: t.format ?? null,
          timezone: t.timezone,
          status: 'draft',
          revision: 1,
        }))
      );
    }

    return jsonOk({ id: duplicate._id.toString() }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
