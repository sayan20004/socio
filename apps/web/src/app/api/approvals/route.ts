import type { NextRequest } from 'next/server';
import { NotFoundError } from '@social-ai/config';
import {
  Approval,
  Notification,
  Post,
  PostTarget,
  recomputePostOverallStatus,
  recordAuditLog,
  User,
} from '@social-ai/database';
import { approvalDecisionSchema } from '@social-ai/validation';
import { handleRouteError, jsonOk, parseJsonBody, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'post:read');
    const approvals = await Approval.find({ workspaceId: ctx.workspace._id })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const postIds = approvals.map((a) => a.postId);
    const userIds = Array.from(
      new Set(
        approvals
          .flatMap((a) => [a.requestedByUserId?.toString(), a.reviewerUserId?.toString()])
          .filter(Boolean) as string[]
      )
    );

    const [posts, users] = await Promise.all([
      Post.find({ _id: { $in: postIds }, workspaceId: ctx.workspace._id }, { title: 1, caption: 1, overallStatus: 1, approvalStatus: 1 }).lean(),
      User.find({ _id: { $in: userIds } }, { name: 1, email: 1 }).lean(),
    ]);

    const postMap = new Map(posts.map((p) => [p._id.toString(), p]));
    const userMap = new Map(users.map((u) => [u._id.toString(), u]));

    return jsonOk({
      approvals: approvals.map((a) => ({
        id: a._id.toString(),
        postId: a.postId.toString(),
        postTitle: postMap.get(a.postId.toString())?.title ?? null,
        postCaption: postMap.get(a.postId.toString())?.caption ?? '',
        postRevision: a.postRevision,
        decision: a.decision,
        notes: a.notes ?? null,
        requestedBy: userMap.get(a.requestedByUserId.toString())?.name ?? 'Unknown',
        reviewer: a.reviewerUserId ? (userMap.get(a.reviewerUserId.toString())?.name ?? null) : null,
        decidedAt: a.decidedAt?.toISOString() ?? null,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'post:approve');
    const input = await parseJsonBody(req, approvalDecisionSchema);

    const post = await Post.findOne({ _id: input.postId, workspaceId: ctx.workspace._id });
    if (!post) throw new NotFoundError('Post');

    const now = new Date();
    const pending = await Approval.findOneAndUpdate(
      { workspaceId: ctx.workspace._id, postId: post._id, decision: 'pending' },
      {
        $set: {
          decision: input.decision,
          reviewerUserId: ctx.user._id,
          notes: input.notes ?? null,
          decidedAt: now,
        },
      },
      { new: true }
    );

    const approval =
      pending ??
      (await Approval.create({
        workspaceId: ctx.workspace._id,
        postId: post._id,
        postRevision: post.revision,
        requestedByUserId: post.authorUserId,
        reviewerUserId: ctx.user._id,
        decision: input.decision,
        notes: input.notes ?? null,
        decidedAt: now,
      }));

    post.approvalStatus = input.decision;
    await post.save();

    if (input.decision !== 'approved') {
      await PostTarget.updateMany(
        { postId: post._id, workspaceId: ctx.workspace._id, status: 'pending_approval' },
        { $set: { status: 'draft' } }
      );
    } else {
      await PostTarget.updateMany(
        { postId: post._id, workspaceId: ctx.workspace._id, status: 'pending_approval' },
        { $set: { status: 'draft' } }
      );
    }
    await recomputePostOverallStatus(post._id);

    await Notification.create({
      workspaceId: ctx.workspace._id,
      recipientId: post.authorUserId,
      type: 'approval_decided',
      title: `Post ${input.decision.replace('_', ' ')}`,
      message: `${ctx.user.name} marked "${post.title || post.caption.slice(0, 50)}" as ${input.decision.replace('_', ' ')}.`,
      link: `/posts/${post._id.toString()}`,
    });

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: `approval.${input.decision}`,
      resourceType: 'post',
      resourceId: post._id.toString(),
      metadata: { notes: input.notes ?? null },
    });

    return jsonOk({
      approval: {
        id: approval._id.toString(),
        decision: approval.decision,
        decidedAt: approval.decidedAt?.toISOString() ?? null,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
