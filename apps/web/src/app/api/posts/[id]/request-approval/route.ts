import type { NextRequest } from 'next/server';
import { NotFoundError } from '@social-ai/config';
import {
  Approval,
  notifyWorkspaceRoles,
  Post,
  PostTarget,
  recomputePostOverallStatus,
  recordAuditLog,
} from '@social-ai/database';
import { assertValidObjectId, handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'post ID');
    const ctx = await requireWorkspace(req, 'post:edit');

    const post = await Post.findOne({ _id: id, workspaceId: ctx.workspace._id });
    if (!post) throw new NotFoundError('Post');

    post.approvalStatus = 'pending_approval';
    await post.save();

    await PostTarget.updateMany(
      { postId: post._id, workspaceId: ctx.workspace._id, status: 'draft' },
      { $set: { status: 'pending_approval' } }
    );
    await recomputePostOverallStatus(post._id);

    const approval = await Approval.create({
      workspaceId: ctx.workspace._id,
      postId: post._id,
      postRevision: post.revision,
      requestedByUserId: ctx.user._id,
      decision: 'pending',
    });

    await notifyWorkspaceRoles({
      workspaceId: ctx.workspace._id,
      roles: ['owner', 'admin', 'approver'],
      type: 'approval_requested',
      title: 'Approval requested',
      message: `${ctx.user.name} submitted "${post.title || post.caption.slice(0, 50)}" for review.`,
      link: '/team',
    });

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'approval.requested',
      resourceType: 'post',
      resourceId: post._id.toString(),
    });

    return jsonOk({ approvalId: approval._id.toString(), status: 'pending_approval' }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
