import { NextResponse, type NextRequest } from 'next/server';
import { authenticateFromToken, authorizeWorkspace, extractCookieValue, SESSION_COOKIE_NAME } from '@social-ai/auth';
import { encryptJson, getEnv, logger, sha256Hex } from '@social-ai/config';
import {
  connectToDatabase,
  OAuthState,
  recordAuditLog,
  SocialAccount,
} from '@social-ai/database';
import {
  discoverMetaAccounts,
  discoverUnifiedInstagramAccounts,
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
    const sessionToken = extractCookieValue(req.headers.get('cookie'), SESSION_COOKIE_NAME);
    const { user } = await authenticateFromToken(sessionToken);

    // Single-use CSRF state consumption
    const stateRecord = await OAuthState.findOneAndUpdate(
      {
        stateHash: sha256Hex(state),
        userId: user._id,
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

    await authorizeWorkspace({
      user,
      workspaceId: stateRecord.workspaceId.toString(),
      permission: 'social:manage',
    });
    const requestedProvider = stateRecord.provider;
    const unifiedInstagram = requestedProvider === 'instagram' && Boolean(getEnv().META_IG_CONFIG_ID);
    const tokenData = await exchangeMetaCodeForLongLivedToken(code, unifiedInstagram);

    let discovered;
    if (unifiedInstagram) {
      discovered = await discoverUnifiedInstagramAccounts(tokenData.accessToken, tokenData.expiresAt);
      if (discovered.length === 0) {
        try {
          const fallback = await discoverMetaAccounts(tokenData.accessToken, tokenData.expiresAt);
          discovered = fallback.filter((acc) => acc.provider === 'instagram');
        } catch {
          // Keep original empty Unified Login result for clear error message below
        }
      }
    } else {
      discovered = await discoverMetaAccounts(tokenData.accessToken, tokenData.expiresAt);
    }

    const targetAccounts =
      requestedProvider === 'facebook' || requestedProvider === 'instagram'
        ? discovered.filter((acc) => acc.provider === requestedProvider)
        : discovered;

    if (targetAccounts.length === 0) {
      const errorMsg =
        unifiedInstagram
          ? 'No Instagram Professional accounts were shared. Select an eligible Business or Creator account during login and try again.'
          : requestedProvider === 'instagram'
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

    const destination = requestedProvider === 'instagram' && stateRecord.returnTo === '/accounts'
      ? '/analytics'
      : stateRecord.returnTo || '/accounts';
    return redirectWithStatus(appUrl, destination, {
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
