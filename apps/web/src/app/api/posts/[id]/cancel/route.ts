import type { NextRequest } from 'next/server';
import { NotFoundError } from '@social-ai/config';
import { Post, recordAuditLog } from '@social-ai/database';
import { postActionTargetsSchema } from '@social-ai/validation';
import {
  assertValidObjectId,
  handleRouteError,
  jsonOk,
  requireWorkspace,
} from '@/lib/api';
import { cancelTargets } from '@/lib/scheduling';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'post ID');
    const ctx = await requireWorkspace(req, 'post:schedule');

    let targetIds: string[] | undefined;
    try {
      const raw = await req.json();
      const parsed = postActionTargetsSchema.safeParse(raw);
      if (parsed.success) targetIds = parsed.data.targetIds;
    } catch {
      // Optional body
    }

    const post = await Post.findOne({ _id: id, workspaceId: ctx.workspace._id });
    if (!post) throw new NotFoundError('Post');

    const cancelledCount = await cancelTargets({
      postId: post._id,
      workspaceId: ctx.workspace._id,
      targetIds,
    });

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'post.cancelled',
      resourceType: 'post',
      resourceId: post._id.toString(),
      metadata: { cancelledCount },
    });

    return jsonOk({ ok: true, cancelledCount });
  } catch (err) {
    return handleRouteError(err);
  }
}
