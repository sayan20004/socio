import { decryptJson, logger } from '@social-ai/config';
import {
  AnalyticsSnapshot,
  PostTarget,
  SocialAccount,
} from '@social-ai/database';
import { getPlatformAdapter } from '@social-ai/integrations';
import type { AnalyticsSyncPayload, SocialCredentials } from '@social-ai/types';

export async function runAnalyticsSync(payload: AnalyticsSyncPayload): Promise<{
  accountsSynced: number;
  postsSynced: number;
  errors: string[];
}> {
  const filter: Record<string, unknown> = {
    workspaceId: payload.workspaceId,
    status: { $in: ['connected', 'expiring_soon'] },
  };
  if (payload.socialAccountId) {
    filter._id = payload.socialAccountId;
  }

  const accounts = await SocialAccount.find(filter).select('+encryptedCredentials');
  const periodEnd = new Date();
  const periodStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  let accountsSynced = 0;
  let postsSynced = 0;
  const errors: string[] = [];

  for (const account of accounts) {
    if (!account.encryptedCredentials) continue;
    let credentials: SocialCredentials;
    try {
      credentials = decryptJson<SocialCredentials>(account.encryptedCredentials);
    } catch {
      errors.push(`${account.accountName}: unable to decrypt stored credentials.`);
      continue;
    }

    const adapter = getPlatformAdapter(account.provider);
    const accRes = await adapter.fetchAccountInsights(
      account.providerAccountId,
      credentials,
      periodStart,
      periodEnd
    );

    if (accRes.ok && accRes.metrics) {
      await AnalyticsSnapshot.create({
        workspaceId: account.workspaceId,
        socialAccountId: account._id,
        postId: null,
        postTargetId: null,
        provider: account.provider,
        scope: 'account',
        metrics: accRes.metrics,
        periodStart,
        periodEnd,
        collectedAt: new Date(),
        source: 'meta_api',
        rawAvailabilityNotes: accRes.rawAvailabilityNotes ?? null,
      });
      accountsSynced += 1;
    } else if (accRes.error) {
      errors.push(`${account.accountName}: ${accRes.error.message}`);
    }

    const publishedTargets = await PostTarget.find({
      workspaceId: account.workspaceId,
      socialAccountId: account._id,
      status: 'published',
      providerPostId: { $ne: null },
    })
      .sort({ publishedAt: -1 })
      .limit(20)
      .lean();

    for (const target of publishedTargets) {
      if (!target.providerPostId) continue;
      const postRes = await adapter.fetchPostInsights(target.providerPostId, credentials);
      if (postRes.ok && postRes.metrics) {
        await AnalyticsSnapshot.create({
          workspaceId: account.workspaceId,
          socialAccountId: account._id,
          postId: target.postId,
          postTargetId: target._id,
          provider: account.provider,
          scope: 'post',
          metrics: postRes.metrics,
          periodStart: target.publishedAt ?? periodStart,
          periodEnd,
          collectedAt: new Date(),
          source: 'meta_api',
          rawAvailabilityNotes: postRes.rawAvailabilityNotes ?? null,
        });
        postsSynced += 1;
      } else if (postRes.error) {
        logger.debug('Post insights unavailable', {
          targetId: target._id.toString(),
          code: postRes.error.code,
        });
      }
    }
  }

  return { accountsSynced, postsSynced, errors };
}
