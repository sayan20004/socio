import type { NextRequest } from 'next/server';
import { AnalyticsSnapshot, Post, PostTarget, SocialAccount } from '@social-ai/database';
import { analyticsQuerySchema } from '@social-ai/validation';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

function sumNullable(values: Array<number | null | undefined>): number | null {
  const present = values.filter((v): v is number => typeof v === 'number');
  if (present.length === 0) return null;
  return present.reduce((a, b) => a + b, 0);
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'analytics:read');
    const parsed = analyticsQuerySchema.safeParse({
      rangeDays: req.nextUrl.searchParams.get('rangeDays') ?? 30,
      socialAccountId: req.nextUrl.searchParams.get('socialAccountId') || undefined,
    });
    const rangeDays = parsed.success ? parsed.data.rangeDays : 30;
    const socialAccountId = parsed.success ? parsed.data.socialAccountId : undefined;

    const since = new Date(Date.now() - rangeDays * 86400_000);
    const snapFilter: Record<string, unknown> = {
      workspaceId: ctx.workspace._id,
      provider: 'facebook',
      collectedAt: { $gte: since },
    };
    if (socialAccountId) snapFilter.socialAccountId = socialAccountId;

    const [accounts, snapshots, recentTargets] = await Promise.all([
      SocialAccount.find(
        { workspaceId: ctx.workspace._id, provider: 'facebook' },
        { accountName: 1, provider: 1, status: 1, username: 1 }
      ).lean(),
      AnalyticsSnapshot.find(snapFilter).sort({ collectedAt: -1 }).limit(500).lean(),
      PostTarget.find({ workspaceId: ctx.workspace._id, provider: 'facebook', status: 'published' })
        .sort({ publishedAt: -1 })
        .limit(50)
        .lean(),
    ]);

    const accountMap = new Map(accounts.map((a) => [a._id.toString(), a]));

    // Latest snapshot per account & per post (supports both PulseDeck targets and synced IG media)
    const latestAccountSnaps = new Map<string, (typeof snapshots)[number]>();
    const latestPostSnaps = new Map<string, (typeof snapshots)[number]>();
    const latestExternalSnaps = new Map<string, (typeof snapshots)[number]>();
    for (const snap of snapshots) {
      if (snap.scope === 'account') {
        const k = snap.socialAccountId.toString();
        if (!latestAccountSnaps.has(k)) latestAccountSnaps.set(k, snap);
      } else if (snap.postTargetId) {
        const k = snap.postTargetId.toString();
        if (!latestPostSnaps.has(k)) latestPostSnaps.set(k, snap);
      } else if (snap.externalPostId) {
        if (!latestExternalSnaps.has(snap.externalPostId)) {
          latestExternalSnaps.set(snap.externalPostId, snap);
        }
      }
    }

    const accList = Array.from(latestAccountSnaps.values());
    const totals = {
      reach: sumNullable(accList.map((s) => s.metrics.reach)),
      impressions: sumNullable(accList.map((s) => s.metrics.impressions)),
      engagement: sumNullable(accList.map((s) => s.metrics.engagement)),
      followers: sumNullable(accList.map((s) => s.metrics.followers)),
      profileVisits: sumNullable(accList.map((s) => s.metrics.profileVisits)),
      hasAnySnapshot: snapshots.length > 0,
    };

    const posts = recentTargets.length
      ? await Post.find(
          { _id: { $in: recentTargets.map((t) => t.postId) }, workspaceId: ctx.workspace._id },
          { title: 1, caption: 1 }
        ).lean()
      : [];
    const postMap = new Map(posts.map((p) => [p._id.toString(), p]));
    const trackedExternalIds = new Set(
      recentTargets.map((t) => t.providerPostId).filter((v): v is string => Boolean(v))
    );

    const targetPerformance = recentTargets.map((t) => {
      const snap = latestPostSnaps.get(t._id.toString());
      const post = postMap.get(t.postId.toString());
      const acc = accountMap.get(t.socialAccountId.toString());
      return {
        targetId: t._id.toString(),
        postId: t.postId.toString(),
        title: post?.title || (post?.caption ?? 'Published post').slice(0, 60),
        provider: t.provider,
        accountName: acc?.accountName ?? 'Account',
        permalink: t.providerPermalink ?? null,
        publishedAt: t.publishedAt?.toISOString() ?? null,
        reach: snap?.metrics.reach ?? null,
        engagement: snap?.metrics.engagement ?? null,
        likes: snap?.metrics.likes ?? null,
        comments: snap?.metrics.comments ?? null,
        shares: snap?.metrics.shares ?? null,
        saves: snap?.metrics.saves ?? null,
        collectedAt: snap?.collectedAt?.toISOString() ?? null,
      };
    });

    const externalPerformance = Array.from(latestExternalSnaps.values())
      .filter((snap) => !snap.externalPostId || !trackedExternalIds.has(snap.externalPostId))
      .map((snap) => {
        const acc = accountMap.get(snap.socialAccountId.toString());
        return {
          targetId: `ext:${snap.externalPostId ?? snap._id.toString()}`,
          postId: null,
          title: snap.externalTitle || 'Facebook post',
          provider: snap.provider,
          accountName: acc?.accountName ?? 'Facebook',
          permalink: snap.externalPermalink ?? null,
          publishedAt: (snap.publishedAt ?? snap.periodStart)?.toISOString() ?? null,
          reach: snap.metrics.reach ?? null,
          engagement: snap.metrics.engagement ?? null,
          likes: snap.metrics.likes ?? null,
          comments: snap.metrics.comments ?? null,
          shares: snap.metrics.shares ?? null,
          saves: snap.metrics.saves ?? null,
          collectedAt: snap.collectedAt?.toISOString() ?? null,
        };
      });

    const postPerformance = [...targetPerformance, ...externalPerformance].sort((a, b) => {
      const ta = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
      const tb = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
      return tb - ta;
    });

    const accountComparison = accounts.map((acc) => {
      const snap = latestAccountSnaps.get(acc._id.toString());
      return {
        id: acc._id.toString(),
        accountName: acc.accountName,
        username: acc.username ?? null,
        provider: acc.provider,
        status: acc.status,
        reach: snap?.metrics.reach ?? null,
        impressions: snap?.metrics.impressions ?? null,
        engagement: snap?.metrics.engagement ?? null,
        followers: snap?.metrics.followers ?? null,
        collectedAt: snap?.collectedAt?.toISOString() ?? null,
        notes: snap?.rawAvailabilityNotes ?? null,
      };
    });

    // Historical trend series (grouped by UTC day, preserving null where unavailable)
    const dayMap = new Map<string, { date: string; reach: number | null; engagement: number | null }>();
    const seenAccountDays = new Set<string>();
    for (const s of snapshots) {
      if (s.scope !== 'account') continue;
      const date = s.collectedAt.toISOString().slice(0, 10);
      const accountDay = `${s.socialAccountId}:${date}`;
      if (seenAccountDays.has(accountDay)) continue;
      seenAccountDays.add(accountDay);
      const curr = dayMap.get(date) ?? { date, reach: null, engagement: null };
      if (typeof s.metrics.reach === 'number') curr.reach = (curr.reach ?? 0) + s.metrics.reach;
      if (typeof s.metrics.engagement === 'number') {
        curr.engagement = (curr.engagement ?? 0) + s.metrics.engagement;
      }
      dayMap.set(date, curr);
    }

    return jsonOk({
      rangeDays,
      totals,
      accountComparison,
      postPerformance,
      trend: Array.from(dayMap.values()).reverse(),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
