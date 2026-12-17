import type { NextRequest } from 'next/server';
import { ForbiddenError, NotFoundError } from '@social-ai/config';
import { Membership, recordAuditLog } from '@social-ai/database';
import { updateMemberSchema } from '@social-ai/validation';
import {
  assertValidObjectId,
  handleRouteError,
  jsonOk,
  parseJsonBody,
  requireWorkspace,
} from '@/lib/api';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ memberId: string }> }
) {
  try {
    const { memberId } = await context.params;
    assertValidObjectId(memberId, 'member ID');
    const ctx = await requireWorkspace(req, 'team:manage');
    const input = await parseJsonBody(req, updateMemberSchema);

    const member = await Membership.findOne({ _id: memberId, workspaceId: ctx.workspace._id });
    if (!member) throw new NotFoundError('Team member');
    if (member.role === 'owner') {
      throw new ForbiddenError('Cannot modify the workspace owner role.');
    }

    if (input.role) member.role = input.role;
    if (input.status) member.status = input.status;
    await member.save();

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'team.member_updated',
      resourceType: 'membership',
      resourceId: member._id.toString(),
      metadata: { role: member.role, status: member.status },
    });

    return jsonOk({ ok: true, role: member.role, status: member.status });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ memberId: string }> }
) {
  try {
    const { memberId } = await context.params;
    assertValidObjectId(memberId, 'member ID');
    const ctx = await requireWorkspace(req, 'team:manage');

    const member = await Membership.findOne({ _id: memberId, workspaceId: ctx.workspace._id });
    if (!member) throw new NotFoundError('Team member');
    if (member.role === 'owner') {
      throw new ForbiddenError('Cannot remove the workspace owner.');
    }

    member.status = 'removed';
    await member.save();

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'team.member_removed',
      resourceType: 'membership',
      resourceId: member._id.toString(),
    });

    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
