import type { NextRequest } from 'next/server';
import { encryptJson, logger, ValidationError } from '@social-ai/config';
import { recordAuditLog, SocialAccount } from '@social-ai/database';
import { discoverAccountsFromToken } from '@social-ai/integrations';
import { connectMetaTokenSchema } from '@social-ai/validation';
import { handleRouteError, jsonOk, parseJsonBody, requireWorkspace } from '@/lib/api';

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'social:manage');
    const input = await parseJsonBody(req, connectMetaTokenSchema);

    let discovered;
    try {
      discovered = await discoverAccountsFromToken(input.accessToken, input.provider);
    } catch (err) {
      logger.warn('Meta token discovery failed', {
        workspaceId: ctx.workspace._id.toString(),
        provider: input.provider,
        error: err instanceof Error ? err.message : 'Discovery failed',
      });
      throw new ValidationError(
        err instanceof Error
          ? err.message
          : 'Could not verify this access token with Meta Graph API.'
      );
    }

    if (discovered.length === 0) {
      throw new ValidationError(
        input.provider === 'instagram'
          ? 'Token is valid, but no Instagram Professional account was returned. Make sure the account is Business/Creator and assigned to the token (Instagram Tester or Page link).'
          : 'Token is valid, but no eligible Facebook Pages or Instagram accounts were returned.'
      );
    }

    const connected: Array<{ id: string; provider: string; accountName: string; username: string | null }> = [];
    for (const acc of discovered) {
      const encryptedCredentials = encryptJson(acc.credentials);
      const saved = await SocialAccount.findOneAndUpdate(
        {
          workspaceId: ctx.workspace._id,
          provider: acc.provider,
          providerAccountId: acc.providerAccountId,
        },
        {
          $set: {
            linkedPageId: acc.linkedPageId ?? null,
            accountName: acc.accountName,
            username: acc.username ?? null,
            avatarUrl: acc.avatarUrl ?? null,
            accountType: acc.accountType,
            encryptedCredentials,
            scopes: acc.scopes,
            capabilities: acc.capabilities,
            tokenExpiresAt: acc.credentials.expiresAt ? new Date(acc.credentials.expiresAt) : null,
            status: 'connected',
            lastHealthCheckAt: new Date(),
            lastError: null,
            connectedByUserId: ctx.user._id,
          },
        },
        { upsert: true, new: true }
      );
      connected.push({
        id: saved._id.toString(),
        provider: saved.provider,
        accountName: saved.accountName,
        username: saved.username ?? null,
      });
    }

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'social_accounts.connected_token',
      resourceType: 'social_account',
      metadata: {
        requestedProvider: input.provider,
        count: connected.length,
        accountTypes: connected.map((c) => c.provider),
      },
    });

    const platform = connected.some((c) => c.provider === 'instagram') ? 'instagram' : input.provider;
    return jsonOk({
      connected: connected.length,
      accounts: connected,
      redirectTo:
        platform === 'instagram'
          ? `/analytics?connected=${connected.length}&platform=instagram`
          : `/accounts?connected=${connected.length}&platform=${platform}`,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
