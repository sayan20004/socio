import type { NextRequest } from 'next/server';
import {
  AIGeneration,
  Approval,
  getCurrentPeriod,
  Post,
  PostTarget,
  SocialAccount,
  UsageRecord,
} from '@social-ai/database';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'workspace:read');
    const wid = ctx.workspace._id;
    const period = getCurrentPeriod();

    const [
      connectedAccounts,
      draftCount,
      scheduledCount,
      publishedCount,
      failedCount,
      pendingApprovals,
      aiUsage,
      upcomingTargets,
      recentOutcomes,
      recentGenerations,
    ] = await Promise.all([
      SocialAccount.countDocuments({
        workspaceId: wid,
        provider: 'facebook',
        status: { $ne: 'disconnected' },
      }),
      Post.countDocuments({ workspaceId: wid, overallStatus: 'draft' }),
      PostTarget.countDocuments({ workspaceId: wid, provider: 'facebook', status: 'scheduled' }),
      PostTarget.countDocuments({ workspaceId: wid, provider: 'facebook', status: 'published' }),
      PostTarget.countDocuments({
        workspaceId: wid,
        provider: 'facebook',
        status: { $in: ['failed', 'needs_reconciliation'] },
      }),
      Approval.countDocuments({ workspaceId: wid, decision: 'pending' }),
      UsageRecord.findOne({ workspaceId: wid, period, metric: 'ai_generations' }).lean(),
      PostTarget.find({
        workspaceId: wid,
        provider: 'facebook',
        status: 'scheduled',
        scheduledAt: { $gte: new Date() },
      })
        .sort({ scheduledAt: 1 })
        .limit(6)
        .lean(),
      PostTarget.find({
        workspaceId: wid,
        provider: 'facebook',
        status: { $in: ['published', 'failed', 'needs_reconciliation', 'publishing'] },
      })
        .sort({ updatedAt: -1 })
        .limit(6)
        .lean(),
      AIGeneration.find({ workspaceId: wid })
        .sort({ createdAt: -1 })
        .limit(4)
        .lean(),
    ]);

    const allTargetPostIds = Array.from(
      new Set([...upcomingTargets, ...recentOutcomes].map((t) => t.postId.toString()))
    );
    const allAccountIds = Array.from(
      new Set([...upcomingTargets, ...recentOutcomes].map((t) => t.socialAccountId.toString()))
    );

    const [posts, accounts] = await Promise.all([
      Post.find({ _id: { $in: allTargetPostIds }, workspaceId: wid }, { title: 1, caption: 1 }).lean(),
      SocialAccount.find({ _id: { $in: allAccountIds }, workspaceId: wid }, { accountName: 1, provider: 1 }).lean(),
    ]);

    const postMap = new Map(posts.map((p) => [p._id.toString(), p]));
    const accountMap = new Map(accounts.map((a) => [a._id.toString(), a]));

    const mapTarget = (t: (typeof upcomingTargets)[number]) => {
      const p = postMap.get(t.postId.toString());
      const a = accountMap.get(t.socialAccountId.toString());
      return {
        id: t._id.toString(),
        postId: t.postId.toString(),
        title: p?.title || (t.captionOverride || p?.caption || 'Untitled post').slice(0, 65),
        provider: t.provider,
        accountName: a?.accountName ?? 'Account',
        status: t.status,
        scheduledAt: t.scheduledAt?.toISOString() ?? null,
        publishedAt: t.publishedAt?.toISOString() ?? null,
        errorMessage: t.normalizedError?.message ?? null,
      };
    };

    return jsonOk({
      stats: {
        connectedAccounts,
        draftCount,
        scheduledCount,
        publishedCount,
        failedCount,
        pendingApprovals,
        aiGenerationsThisMonth: aiUsage?.quantity ?? 0,
      },
      upcomingTargets: upcomingTargets.map(mapTarget),
      recentOutcomes: recentOutcomes.map(mapTarget),
      recentGenerations: recentGenerations.map((g) => ({
        id: g._id.toString(),
        workflow: g.workflow,
        provider: g.provider,
        language: g.language,
        inputPrompt: g.inputPrompt.slice(0, 80),
        isDevelopmentTemplate: g.isDevelopmentTemplate,
        createdAt: g.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
