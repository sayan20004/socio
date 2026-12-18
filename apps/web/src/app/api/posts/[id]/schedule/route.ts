import type { NextRequest } from 'next/server';
import { NotFoundError, ValidationError } from '@social-ai/config';
import { Post, recordAuditLog } from '@social-ai/database';
import { schedulePostSchema } from '@social-ai/validation';
import {
  assertValidObjectId,
  handleRouteError,
  jsonOk,
  parseJsonBody,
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
    const ctx = await requireWorkspace(req, 'post:schedule');
    const input = await parseJsonBody(req, schedulePostSchema);

    const plannedAt = new Date(input.scheduledAt);
    if (Number.isNaN(plannedAt.getTime()) || plannedAt.getTime() < Date.now() - 60_000) {
      throw new ValidationError('Scheduled time must be a valid future timestamp.');
    }

    const post = await Post.findOne({ _id: id, workspaceId: ctx.workspace._id });
    if (!post) throw new NotFoundError('Post');

    const outcomes = await validateAndScheduleTargets({
      post,
      workspaceId: ctx.workspace._id,
      plannedAt,
      timezone: input.timezone ?? ctx.workspace.timezone,
      targetIds: input.targetIds,
      requireApproval: ctx.workspace.requireApproval,
    });

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'post.scheduled',
      resourceType: 'post',
      resourceId: post._id.toString(),
      metadata: { scheduledAt: plannedAt.toISOString(), outcomes },
    });

    const worker = await getWorkerHeartbeatStatus();
    return jsonOk({
      outcomes,
      workerOnline: worker.online,
      workerLastSeenAt: worker.lastSeenAt,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
