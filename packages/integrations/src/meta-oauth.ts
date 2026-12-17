import crypto from 'node:crypto';
import {
  getEnv,
  getMetaRedirectUri,
  IntegrationNotConfiguredError,
  isMetaConfigured,
  timingSafeEqualString,
} from '@social-ai/config';
import {
  FACEBOOK_PAGE_CAPABILITIES,
  INSTAGRAM_PROFESSIONAL_CAPABILITIES,
  metaGraphFetch,
  type DiscoveredSocialAccount,
} from './adapters/types';

export type MetaConnectTarget = 'meta' | 'facebook' | 'instagram';

export function buildMetaAuthorizationUrl(
  state: string,
  target: MetaConnectTarget = 'meta'
): string {
  const env = getEnv();
  if (!isMetaConfigured(env)) {
    throw new IntegrationNotConfiguredError(
      'meta',
      'Meta OAuth is not configured. Set META_APP_ID and META_APP_SECRET in your environment.'
    );
  }

  if (target === 'instagram' && env.META_IG_CONFIG_ID) {
    const params = new URLSearchParams({
      client_id: env.META_APP_ID!,
      config_id: env.META_IG_CONFIG_ID,
      display: 'popup',
      override_default_response_type: 'true',
      redirect_uri: getMetaRedirectUri(env),
      response_type: 'code',
      state,
      prompt: 'login',
    });
    return `https://www.facebook.com/dialog/oauth?${params.toString()}`;
  }

  const fbScopes = env.META_FB_SCOPES.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const igScopes = env.META_IG_SCOPES.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  // Meta's Instagram API via Facebook Login requires Page read access to discover linked IG accounts.
  const selectedScopes =
    target === 'facebook'
      ? fbScopes
      : target === 'instagram'
        ? ['pages_show_list', 'pages_read_engagement', ...igScopes]
        : [...fbScopes, ...igScopes];
  const allScopes = Array.from(new Set(selectedScopes));

  const params = new URLSearchParams({
    client_id: env.META_APP_ID!,
    redirect_uri: getMetaRedirectUri(env),
    state,
    scope: allScopes.join(','),
    response_type: 'code',
  });

  return `https://www.facebook.com/${env.META_GRAPH_API_VERSION}/dialog/oauth?${params.toString()}`;
}

export async function exchangeMetaCodeForLongLivedToken(code: string, unifiedInstagram = false): Promise<{
  accessToken: string;
  expiresAt: string | null;
}> {
  const env = getEnv();
  if (!isMetaConfigured(env)) {
    throw new IntegrationNotConfiguredError(
      'meta',
      'Meta OAuth is not configured. Set META_APP_ID and META_APP_SECRET.'
    );
  }

  const shortParams = new URLSearchParams({
    client_id: env.META_APP_ID!,
    client_secret: env.META_APP_SECRET!,
    redirect_uri: getMetaRedirectUri(env),
    code,
  });

  const shortRes = await metaGraphFetch<{ access_token: string; expires_in?: number }>(
    `https://graph.facebook.com/${env.META_GRAPH_API_VERSION}/oauth/access_token?${shortParams.toString()}`
  );
  if (!shortRes.ok) {
    throw new Error(shortRes.error.message);
  }

  if (unifiedInstagram) {
    return {
      accessToken: shortRes.data.access_token,
      expiresAt: typeof shortRes.data.expires_in === 'number'
        ? new Date(Date.now() + shortRes.data.expires_in * 1000).toISOString()
        : null,
    };
  }

  // Upgrade to long-lived user token (best-effort)
  const longParams = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: env.META_APP_ID!,
    client_secret: env.META_APP_SECRET!,
    fb_exchange_token: shortRes.data.access_token,
  });

  const longRes = await metaGraphFetch<{ access_token: string; expires_in?: number }>(
    `https://graph.facebook.com/${env.META_GRAPH_API_VERSION}/oauth/access_token?${longParams.toString()}`
  );

  const token = longRes.ok ? longRes.data.access_token : shortRes.data.access_token;
  const expiresIn = longRes.ok ? longRes.data.expires_in : shortRes.data.expires_in;
  const expiresAt =
    typeof expiresIn === 'number'
      ? new Date(Date.now() + expiresIn * 1000).toISOString()
      : null;

  return { accessToken: token, expiresAt };
}

interface MetaAccountsResponse {
  data?: Array<{
    id: string;
    name: string;
    access_token?: string;
    picture?: { data?: { url?: string } };
    tasks?: string[];
    instagram_business_account?: {
      id: string;
      username?: string;
      name?: string;
      profile_picture_url?: string;
    };
  }>;
}

interface AssignedInstagramAccountsResponse {
  data?: Array<{ id: string; username?: string }>;
  paging?: { next?: string; cursors?: { after?: string } };
}

export async function discoverUnifiedInstagramAccounts(
  accessToken: string,
  expiresAt: string | null
): Promise<DiscoveredSocialAccount[]> {
  const { META_GRAPH_API_VERSION: version } = getEnv();
  const url = new URL(`https://graph.facebook.com/${version}/me/assigned_instagram_accounts`);
  url.searchParams.set('fields', 'id,username');
  const accounts: DiscoveredSocialAccount[] = [];
  const issuedAt = new Date().toISOString();

  while (true) {
    const result = await metaGraphFetch<AssignedInstagramAccountsResponse>(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!result.ok) throw new Error(result.error.message);

    for (const account of result.data.data ?? []) {
      accounts.push({
        provider: 'instagram',
        providerAccountId: account.id,
        accountName: account.username ?? account.id,
        username: account.username ?? null,
        accountType: 'professional',
        credentials: { accessToken, tokenType: 'bearer', issuedAt, expiresAt },
        scopes: [],
        capabilities: {
          ...INSTAGRAM_PROFESSIONAL_CAPABILITIES,
          notes: 'Requires an eligible Instagram Professional account, publicly reachable HTTPS media URLs, and approved Instagram publishing permissions.',
        },
      });
    }

    const after = result.data.paging?.cursors?.after;
    if (!result.data.paging?.next || !after || after === url.searchParams.get('after')) return accounts;
    url.searchParams.set('after', after);
  }
}

export async function discoverMetaAccounts(
  userAccessToken: string,
  userTokenExpiresAt: string | null
): Promise<DiscoveredSocialAccount[]> {
  const env = getEnv();
  const base = `https://graph.facebook.com/${env.META_GRAPH_API_VERSION}`;
  const fields =
    'id,name,access_token,picture{url},tasks,instagram_business_account{id,username,name,profile_picture_url}';

  const res = await metaGraphFetch<MetaAccountsResponse>(
    `${base}/me/accounts?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(userAccessToken)}`
  );

  if (!res.ok) {
    throw new Error(res.error.message);
  }

  // Query actually granted scopes
  let grantedScopes: string[] = [];
  const permRes = await metaGraphFetch<{ data?: Array<{ permission: string; status: string }> }>(
    `${base}/me/permissions?access_token=${encodeURIComponent(userAccessToken)}`
  );
  if (permRes.ok && permRes.data.data) {
    grantedScopes = permRes.data.data
      .filter((p) => p.status === 'granted')
      .map((p) => p.permission);
  }

  const discovered: DiscoveredSocialAccount[] = [];
  const nowIso = new Date().toISOString();

  for (const page of res.data.data ?? []) {
    if (!page.access_token) continue;

    discovered.push({
      provider: 'facebook',
      providerAccountId: page.id,
      linkedPageId: page.id,
      accountName: page.name,
      username: null,
      avatarUrl: page.picture?.data?.url ?? null,
      accountType: 'page',
      credentials: {
        accessToken: page.access_token,
        userAccessToken,
        tokenType: 'bearer',
        issuedAt: nowIso,
        expiresAt: userTokenExpiresAt,
      },
      scopes: grantedScopes,
      capabilities: {
        ...FACEBOOK_PAGE_CAPABILITIES,
        supportsInsights:
          grantedScopes.length === 0 || grantedScopes.includes('read_insights'),
      },
    });

    if (page.instagram_business_account?.id) {
      const ig = page.instagram_business_account;
      discovered.push({
        provider: 'instagram',
        providerAccountId: ig.id,
        linkedPageId: page.id,
        accountName: ig.name ?? ig.username ?? `${page.name} (Instagram)`,
        username: ig.username ?? null,
        avatarUrl: ig.profile_picture_url ?? null,
        accountType: 'business',
        credentials: {
          accessToken: page.access_token,
          userAccessToken,
          tokenType: 'bearer',
          issuedAt: nowIso,
          expiresAt: userTokenExpiresAt,
        },
        scopes: grantedScopes,
        capabilities: {
          ...INSTAGRAM_PROFESSIONAL_CAPABILITIES,
          supportsInsights:
            grantedScopes.length === 0 || grantedScopes.includes('instagram_manage_insights'),
        },
      });
    }
  }

  return discovered;
}

export function verifyMetaWebhookChallenge(
  mode: string | null,
  verifyToken: string | null,
  challenge: string | null
): string | null {
  const expected = getEnv().META_WEBHOOK_VERIFY_TOKEN;
  if (!expected || mode !== 'subscribe' || !verifyToken || !challenge) return null;
  if (!timingSafeEqualString(verifyToken, expected)) return null;
  return challenge;
}

export function verifyMetaWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | null
): boolean {
  const appSecret = getEnv().META_APP_SECRET;
  if (!appSecret || !signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const provided = signatureHeader.slice('sha256='.length);
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return timingSafeEqualString(provided, expected);
}
