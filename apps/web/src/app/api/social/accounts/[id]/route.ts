import type { NextRequest } from 'next/server';
import { NotFoundError } from '@social-ai/config';
import { PostTarget, recordAuditLog, SocialAccount } from '@social-ai/database';
import { assertValidObjectId, handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'account ID');
    const ctx = await requireWorkspace(req, 'social:manage');

    const account = await SocialAccount.findOne({ _id: id, workspaceId: ctx.workspace._id });
    if (!account) throw new NotFoundError('Social account');

    const activeTargets = await PostTarget.countDocuments({
      socialAccountId: account._id,
      workspaceId: ctx.workspace._id,
      status: { $in: ['scheduled', 'publishing'] },
    });

    // Clear encrypted credentials and mark disconnected (never silently delete history)
    await SocialAccount.updateOne(
      { _id: account._id },
      {
        $unset: { encryptedCredentials: '' },
        $set: {
          status: 'disconnected',
          lastError: 'Disconnected by workspace administrator.',
          lastHealthCheckAt: new Date(),
        },
      }
    );

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'social_account.disconnected',
      resourceType: 'social_account',
      resourceId: account._id.toString(),
      metadata: { provider: account.provider, activeTargetsCount: activeTargets },
    });

    return jsonOk({
      ok: true,
      warning:
        activeTargets > 0
          ? `${activeTargets} scheduled/publishing target(s) still reference this account and will fail unless cancelled or reconnected.`
          : null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
