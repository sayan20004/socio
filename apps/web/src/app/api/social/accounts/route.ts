import type { NextRequest } from 'next/server';
import {
  IntegrationNotConfiguredError,
  isMetaConfigured,
  randomTokenHex,
  sha256Hex,
} from '@social-ai/config';
import { OAuthState, SocialAccount } from '@social-ai/database';
import { buildMetaAuthorizationUrl } from '@social-ai/integrations';
import { initiateSocialConnectionSchema } from '@social-ai/validation';
import { handleRouteError, jsonOk, parseJsonBody, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'social:read');
    const accounts = await SocialAccount.find({
      workspaceId: ctx.workspace._id,
      provider: 'facebook',
    })
      .sort({ createdAt: -1 })
      .lean();

    return jsonOk({
      metaConfigured: isMetaConfigured(),
      accounts: accounts.map((a) => ({
        id: a._id.toString(),
        provider: a.provider,
        providerAccountId: a.providerAccountId,
        linkedPageId: a.linkedPageId ?? null,
        accountName: a.accountName,
        username: a.username ?? null,
        avatarUrl: a.avatarUrl ?? null,
        accountType: a.accountType ?? null,
        scopes: a.scopes,
        capabilities: a.capabilities,
        tokenExpiresAt: a.tokenExpiresAt?.toISOString() ?? null,
        status: a.status,
        lastHealthCheckAt: a.lastHealthCheckAt?.toISOString() ?? null,
        lastError: a.lastError ?? null,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'social:manage');
    const input = await parseJsonBody(req, initiateSocialConnectionSchema);

    if (!isMetaConfigured()) {
      throw new IntegrationNotConfiguredError(
        'meta',
        'Meta Graph API credentials are not configured. Set META_APP_ID and META_APP_SECRET in your environment to connect Facebook Pages.'
      );
    }

    const rawState = randomTokenHex(24);
    await OAuthState.create({
      stateHash: sha256Hex(rawState),
      workspaceId: ctx.workspace._id,
      userId: ctx.user._id,
      provider: input.provider,
      returnTo: input.returnTo?.startsWith('/') ? input.returnTo : '/accounts',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });

    const authorizationUrl = buildMetaAuthorizationUrl(rawState, input.provider);
    return jsonOk({ authorizationUrl, provider: input.provider });
  } catch (err) {
    return handleRouteError(err);
  }
}
