import type { NextRequest } from 'next/server';
import { decryptJson, ValidationError } from '@social-ai/config';
import { AnalyticsSnapshot, PostTarget, SocialAccount } from '@social-ai/database';
import { getPlatformAdapter, InstagramProfessionalAdapter } from '@social-ai/integrations';
import type { SocialCredentials } from '@social-ai/types';
import { analyticsSyncSchema } from '@social-ai/validation';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'analytics:sync');
    let socialAccountId: string | undefined;
    try {
      const raw = await req.json();
      const parsed = analyticsSyncSchema.safeParse(raw);
      if (parsed.success) socialAccountId = parsed.data.socialAccountId;
    } catch {
      // Optional body
    }

    const filter: Record<string, unknown> = {
      workspaceId: ctx.workspace._id,
      status: { $in: ['connected', 'expiring_soon'] },
    };
    if (socialAccountId) filter._id = socialAccountId;

    const accounts = await SocialAccount.find(filter).select('+encryptedCredentials');
    if (accounts.length === 0) {
      throw new ValidationError(
        'No connected social accounts found. Connect a Facebook Page or Instagram Professional account first.'
      );
    }

    const periodEnd = new Date();
    const periodStart = new Date(Date.now() - 30 * 86400_000);
    let syncedAccounts = 0;
    let syncedPosts = 0;
    const errors: string[] = [];

    for (const account of accounts) {
      if (!account.encryptedCredentials) {
        errors.push(`${account.accountName}: missing credentials.`);
        continue;
      }
      const credentials = decryptJson<SocialCredentials>(account.encryptedCredentials);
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
          provider: account.provider,
          scope: 'account',
          metrics: accRes.metrics,
          periodStart,
          periodEnd,
          collectedAt: new Date(),
          source: 'meta_api',
          rawAvailabilityNotes: accRes.rawAvailabilityNotes ?? null,
        });
        syncedAccounts += 1;
      } else if (accRes.error) {
        errors.push(`${account.accountName}: ${accRes.error.message}`);
      }

      const targets = await PostTarget.find({
        workspaceId: account.workspaceId,
        socialAccountId: account._id,
        status: 'published',
        providerPostId: { $ne: null },
      })
        .sort({ publishedAt: -1 })
        .limit(10)
        .lean();

      const trackedProviderIds = new Set<string>();
      for (const t of targets) {
        if (!t.providerPostId) continue;
        trackedProviderIds.add(t.providerPostId);
        const postRes = await adapter.fetchPostInsights(t.providerPostId, credentials);
        if (postRes.ok && postRes.metrics) {
          await AnalyticsSnapshot.create({
            workspaceId: account.workspaceId,
            socialAccountId: account._id,
            postId: t.postId,
            postTargetId: t._id,
            externalPostId: t.providerPostId,
            provider: account.provider,
            scope: 'post',
            metrics: postRes.metrics,
            periodStart: t.publishedAt ?? periodStart,
            periodEnd,
            collectedAt: new Date(),
            source: 'meta_api',
          });
          syncedPosts += 1;
        }
      }

      if (account.provider === 'instagram' && adapter instanceof InstagramProfessionalAdapter) {
        const recentRes = await adapter.fetchRecentMediaInsights(
          account.providerAccountId,
          credentials,
          10
        );
        if (recentRes.ok) {
          for (const item of recentRes.items) {
            if (trackedProviderIds.has(item.externalPostId)) continue;
            await AnalyticsSnapshot.create({
              workspaceId: account.workspaceId,
              socialAccountId: account._id,
              postId: null,
              postTargetId: null,
              externalPostId: item.externalPostId,
              externalTitle: item.title,
              externalPermalink: item.permalink,
              publishedAt: item.publishedAt,
              provider: 'instagram',
              scope: 'post',
              metrics: item.metrics,
              periodStart: item.publishedAt ?? periodStart,
              periodEnd,
              collectedAt: new Date(),
              source: 'meta_api',
              rawAvailabilityNotes: item.rawAvailabilityNotes ?? null,
            });
            syncedPosts += 1;
          }
        } else {
          errors.push(`${account.accountName} media: ${recentRes.error.message}`);
        }
      }
    }

    return jsonOk({
      queued: false,
      mode: 'direct',
      syncedAccounts,
      syncedPosts,
      errors,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
