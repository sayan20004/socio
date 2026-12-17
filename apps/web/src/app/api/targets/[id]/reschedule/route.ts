import type { NextRequest } from 'next/server';
import { NotFoundError, ValidationError } from '@social-ai/config';
import { Post, PostTarget, recordAuditLog } from '@social-ai/database';
import { rescheduleTargetSchema } from '@social-ai/validation';
import {
  assertValidObjectId,
  handleRouteError,
  jsonOk,
  parseJsonBody,
  requireWorkspace,
} from '@/lib/api';
import { validateAndScheduleTargets } from '@/lib/scheduling';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'target ID');
    const ctx = await requireWorkspace(req, 'post:schedule');
    const input = await parseJsonBody(req, rescheduleTargetSchema);

    const plannedAt = new Date(input.scheduledAt);
    if (Number.isNaN(plannedAt.getTime())) {
      throw new ValidationError('Invalid scheduled date.');
    }

    const target = await PostTarget.findOne({ _id: id, workspaceId: ctx.workspace._id });
    if (!target) throw new NotFoundError('Post target');

    const post = await Post.findOne({ _id: target.postId, workspaceId: ctx.workspace._id });
    if (!post) throw new NotFoundError('Post');

    const outcomes = await validateAndScheduleTargets({
      post,
      workspaceId: ctx.workspace._id,
      plannedAt,
      timezone: input.timezone ?? target.timezone ?? ctx.workspace.timezone,
      targetIds: [target._id.toString()],
    });

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'target.rescheduled',
      resourceType: 'post_target',
      resourceId: target._id.toString(),
      metadata: { scheduledAt: plannedAt.toISOString() },
    });

    return jsonOk({ outcomes });
  } catch (err) {
    return handleRouteError(err);
  }
}
