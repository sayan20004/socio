import type { NextRequest } from 'next/server';
import {
  getCurrentPeriod,
  Membership,
  SocialAccount,
  Subscription,
  UsageRecord,
} from '@social-ai/database';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'billing:read');
    const period = getCurrentPeriod();

    const [subscription, usageDocs, connectedAccounts, teamMembers] = await Promise.all([
      Subscription.findOne({ workspaceId: ctx.workspace._id }).lean(),
      UsageRecord.find({ workspaceId: ctx.workspace._id, period }).lean(),
      SocialAccount.countDocuments({
        workspaceId: ctx.workspace._id,
        status: { $ne: 'disconnected' },
      }),
      Membership.countDocuments({
        workspaceId: ctx.workspace._id,
        status: { $in: ['active', 'invited'] },
      }),
    ]);

    const usageMap: Record<string, number> = {};
    for (const u of usageDocs) usageMap[u.metric] = u.quantity;

    return jsonOk({
      period,
      subscription: subscription ?? {
        planCode: 'free_mvp',
        status: 'active',
        billingProvider: 'none',
        limits: {
          maxSocialAccounts: 5,
          maxMonthlyAiGenerations: 250,
          maxTeamMembers: 5,
          maxStorageBytes: 1024 * 1024 * 1024,
        },
      },
      usage: {
        aiGenerations: usageMap.ai_generations ?? 0,
        aiTokens: usageMap.ai_tokens ?? 0,
        aiImages: usageMap.ai_images ?? 0,
        postsPublished: usageMap.posts_published ?? 0,
        storageBytes: usageMap.storage_bytes ?? 0,
        connectedAccounts,
        teamMembers,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
