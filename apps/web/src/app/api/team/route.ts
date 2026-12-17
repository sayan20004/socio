import type { NextRequest } from 'next/server';
import { ConflictError } from '@social-ai/config';
import { Membership, Notification, recordAuditLog, User } from '@social-ai/database';
import { inviteMemberSchema } from '@social-ai/validation';
import { handleRouteError, jsonOk, parseJsonBody, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'team:read');
    const memberships = await Membership.find({
      workspaceId: ctx.workspace._id,
      status: { $ne: 'removed' },
    })
      .sort({ createdAt: 1 })
      .lean();

    const userIds = memberships.map((m) => m.userId).filter(Boolean);
    const users = await User.find({ _id: { $in: userIds } }, { name: 1, email: 1, avatarUrl: 1 }).lean();
    const userMap = new Map(users.map((u) => [u._id.toString(), u]));

    const members = memberships.map((m) => {
      const u = m.userId ? userMap.get(m.userId.toString()) : undefined;
      return {
        id: m._id.toString(),
        userId: m.userId?.toString() ?? null,
        name: u?.name ?? m.invitedName ?? m.invitedEmail ?? 'Pending member',
        email: u?.email ?? m.invitedEmail ?? '',
        role: m.role,
        status: m.status,
        joinedAt: m.joinedAt?.toISOString() ?? null,
        createdAt: m.createdAt.toISOString(),
      };
    });

    return jsonOk({ members });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'team:manage');
    const input = await parseJsonBody(req, inviteMemberSchema);

    const existingUser = await User.findOne({ email: input.email }).lean();
    if (existingUser) {
      const existingMember = await Membership.findOne({
        workspaceId: ctx.workspace._id,
        userId: existingUser._id,
      });
      if (existingMember && existingMember.status === 'active') {
        throw new ConflictError('This user is already a member of the workspace.');
      }
      if (existingMember) {
        existingMember.status = 'active';
        existingMember.role = input.role;
        existingMember.joinedAt = new Date();
        await existingMember.save();
        await Notification.create({
          workspaceId: ctx.workspace._id,
          recipientId: existingUser._id,
          type: 'team_invite',
          title: `Added to ${ctx.workspace.name}`,
          message: `You were added with role "${input.role}".`,
          link: '/dashboard',
        });
        return jsonOk({ memberId: existingMember._id.toString(), status: 'active' }, 201);
      }

      const member = await Membership.create({
        workspaceId: ctx.workspace._id,
        userId: existingUser._id,
        invitedEmail: input.email,
        invitedName: existingUser.name,
        role: input.role,
        status: 'active',
        invitedByUserId: ctx.user._id,
        joinedAt: new Date(),
      });

      await Notification.create({
        workspaceId: ctx.workspace._id,
        recipientId: existingUser._id,
        type: 'team_invite',
        title: `Added to ${ctx.workspace.name}`,
        message: `${ctx.user.name} added you as ${input.role}.`,
        link: '/dashboard',
      });

      await recordAuditLog({
        workspaceId: ctx.workspace._id,
        actorUserId: ctx.user._id,
        actorEmail: ctx.user.email,
        action: 'team.member_added',
        resourceType: 'membership',
        resourceId: member._id.toString(),
        metadata: { email: input.email, role: input.role },
      });

      return jsonOk({ memberId: member._id.toString(), status: 'active' }, 201);
    }

    const dupInvite = await Membership.findOne({
      workspaceId: ctx.workspace._id,
      invitedEmail: input.email,
      status: 'invited',
    }).lean();
    if (dupInvite) {
      throw new ConflictError('An invitation for this email is already pending.');
    }

    const invite = await Membership.create({
      workspaceId: ctx.workspace._id,
      userId: null,
      invitedEmail: input.email,
      invitedName: input.name ?? null,
      role: input.role,
      status: 'invited',
      invitedByUserId: ctx.user._id,
    });

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'team.member_invited',
      resourceType: 'membership',
      resourceId: invite._id.toString(),
      metadata: { email: input.email, role: input.role },
    });

    return jsonOk(
      {
        memberId: invite._id.toString(),
        status: 'invited',
        note: 'Invitation saved. Once the recipient registers or logs in with this email, they will automatically join this workspace.',
      },
      201
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
