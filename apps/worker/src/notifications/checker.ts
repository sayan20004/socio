import { notifyWorkspaceRoles, SocialAccount } from '@social-ai/database';

/**
 * Marks connected accounts whose token expiration is imminent (<7 days) or elapsed,
 * and alerts workspace owners/admins.
 */
export async function checkExpiringTokens(): Promise<{ updated: number }> {
  const now = new Date();
  const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const expired = await SocialAccount.find({
    status: { $in: ['connected', 'expiring_soon'] },
    tokenExpiresAt: { $ne: null, $lte: now },
  });

  let updated = 0;
  for (const acc of expired) {
    acc.status = 'expired';
    acc.lastError = 'Access token expired. Reconnect this account to resume publishing.';
    await acc.save();
    await notifyWorkspaceRoles({
      workspaceId: acc.workspaceId,
      roles: ['owner', 'admin'],
      type: 'token_expiring',
      title: `${acc.accountName} token expired`,
      message: `Reconnect ${acc.accountName} (${acc.provider}) to continue scheduled publishing.`,
      link: '/accounts',
    });
    updated += 1;
  }

  const expiringSoon = await SocialAccount.find({
    status: 'connected',
    tokenExpiresAt: { $gt: now, $lte: in7Days },
  });

  for (const acc of expiringSoon) {
    acc.status = 'expiring_soon';
    await acc.save();
    await notifyWorkspaceRoles({
      workspaceId: acc.workspaceId,
      roles: ['owner', 'admin'],
      type: 'token_expiring',
      title: `${acc.accountName} token expiring soon`,
      message: `Access token expires on ${acc.tokenExpiresAt!.toISOString().slice(0, 10)}. Reconnect soon.`,
      link: '/accounts',
    });
    updated += 1;
  }

  return { updated };
}
