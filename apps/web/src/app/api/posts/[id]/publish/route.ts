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
import { validateAndScheduleTargets } from '@/lib/scheduling';
import { getWorkerHeartbeatStatus } from '@/lib/server-status';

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

    const outcomes = await validateAndScheduleTargets({
      post,
      workspaceId: ctx.workspace._id,
      plannedAt: new Date(),
      timezone: ctx.workspace.timezone,
      targetIds,
      requireApproval: ctx.workspace.requireApproval,
    });

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'post.publish_requested',
      resourceType: 'post',
      resourceId: post._id.toString(),
      metadata: { outcomes },
    });

    const worker = await getWorkerHeartbeatStatus();
    return jsonOk({
      outcomes,
      workerOnline: worker.online,
      workerLastSeenAt: worker.lastSeenAt,
      message: worker.online
        ? 'Publishing job queued for immediate dispatch by the background worker.'
        : 'Publishing job saved in MongoDB, but the background worker is offline. Start `npm run dev:worker` (or restart `npm run dev`) to publish it.',
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
