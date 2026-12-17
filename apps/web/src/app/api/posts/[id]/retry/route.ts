import type { NextRequest } from 'next/server';
import { NotFoundError } from '@social-ai/config';
import { Post, PostTarget, recordAuditLog } from '@social-ai/database';
import { postActionTargetsSchema } from '@social-ai/validation';
import {
  assertValidObjectId,
  handleRouteError,
  jsonOk,
  requireWorkspace,
} from '@/lib/api';
import { validateAndScheduleTargets } from '@/lib/scheduling';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'post ID');
    const ctx = await requireWorkspace(req, 'post:publish');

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

    const filter: Record<string, unknown> = {
      postId: post._id,
      workspaceId: ctx.workspace._id,
      status: { $in: ['failed', 'cancelled'] },
    };
    if (targetIds?.length) filter._id = { $in: targetIds };

    const eligible = await PostTarget.find(filter, { _id: 1 }).lean();
    if (eligible.length === 0) {
      return jsonOk({ outcomes: [], message: 'No eligible failed or cancelled targets to retry.' });
    }

    const outcomes = await validateAndScheduleTargets({
      post,
      workspaceId: ctx.workspace._id,
      plannedAt: new Date(),
      timezone: ctx.workspace.timezone,
      targetIds: eligible.map((t) => t._id.toString()),
    });

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'post.retried',
      resourceType: 'post',
      resourceId: post._id.toString(),
      metadata: { targetCount: eligible.length },
    });

    return jsonOk({ outcomes });
  } catch (err) {
    return handleRouteError(err);
  }
}
