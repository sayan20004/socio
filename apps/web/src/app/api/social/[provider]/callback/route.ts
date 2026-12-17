import { NextResponse, type NextRequest } from 'next/server';
import { encryptJson, getEnv, logger, sha256Hex } from '@social-ai/config';
import {
  connectToDatabase,
  OAuthState,
  recordAuditLog,
  SocialAccount,
} from '@social-ai/database';
import {
  discoverMetaAccounts,
  exchangeMetaCodeForLongLivedToken,
} from '@social-ai/integrations';

function redirectWithStatus(baseUrl: string, path: string, params: Record<string, string>) {
  const url = new URL(path, baseUrl);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return NextResponse.redirect(url);
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider } = await context.params;
  const appUrl = getEnv().NEXT_PUBLIC_APP_URL;

  if (!['meta', 'facebook', 'instagram'].includes(provider)) {
    return redirectWithStatus(appUrl, '/accounts', {
      error: `Unsupported OAuth provider "${provider}".`,
    });
  }

  const sp = req.nextUrl.searchParams;
  const oauthError = sp.get('error_description') ?? sp.get('error');
  if (oauthError) {
    return redirectWithStatus(appUrl, '/accounts', { error: oauthError });
  }

  const code = sp.get('code');
  const state = sp.get('state');
  if (!code || !state) {
    return redirectWithStatus(appUrl, '/accounts', {
      error: 'Missing OAuth code or state parameter.',
    });
  }

  try {
    await connectToDatabase();

    // Single-use CSRF state consumption
    const stateRecord = await OAuthState.findOneAndUpdate(
      {
        stateHash: sha256Hex(state),
        consumedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { consumedAt: new Date() } }
    );

    if (!stateRecord) {
      return redirectWithStatus(appUrl, '/accounts', {
        error: 'Invalid or expired OAuth state. Please try connecting again.',
      });
    }

    const tokenData = await exchangeMetaCodeForLongLivedToken(code);
    const discovered = await discoverMetaAccounts(tokenData.accessToken, tokenData.expiresAt);
    const requestedProvider = stateRecord.provider;

    const targetAccounts =
      requestedProvider === 'facebook' || requestedProvider === 'instagram'
        ? discovered.filter((acc) => acc.provider === requestedProvider)
        : discovered;

    if (targetAccounts.length === 0) {
      const errorMsg =
        requestedProvider === 'instagram'
          ? 'Authorized successfully, but no Instagram Professional (Business/Creator) account was found linked to your selected Facebook Page. Link your Instagram Professional account to a Facebook Page in Meta and try again.'
          : 'Authorized successfully, but no eligible Facebook Pages were returned. Verify Page access permissions in Meta.';
      return redirectWithStatus(appUrl, stateRecord.returnTo || '/accounts', {
        error: errorMsg,
      });
    }

    let connectedCount = 0;
    for (const acc of targetAccounts) {
      const encryptedCredentials = encryptJson(acc.credentials);
      await SocialAccount.findOneAndUpdate(
        {
          workspaceId: stateRecord.workspaceId,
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
            connectedByUserId: stateRecord.userId,
          },
        },
        { upsert: true }
      );
      connectedCount += 1;
    }

    await recordAuditLog({
      workspaceId: stateRecord.workspaceId,
      actorUserId: stateRecord.userId,
      action: 'social_accounts.connected',
      resourceType: 'social_account',
      metadata: {
        provider,
        requestedProvider,
        count: connectedCount,
        accountTypes: targetAccounts.map((d) => d.provider),
      },
    });

    return redirectWithStatus(appUrl, stateRecord.returnTo || '/accounts', {
      connected: String(connectedCount),
      platform: requestedProvider,
    });
  } catch (err) {
    logger.error('Meta OAuth callback failed', { err });
    return redirectWithStatus(appUrl, '/accounts', {
      error: err instanceof Error ? err.message : 'OAuth token exchange failed.',
    });
  }
}
