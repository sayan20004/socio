import type { NextRequest } from 'next/server';
import { Post, PostTarget, SocialAccount } from '@social-ai/database';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'post:read');
    const sp = req.nextUrl.searchParams;
    const startParam = sp.get('start');
    const endParam = sp.get('end');
    const provider = sp.get('provider');
    const status = sp.get('status');

    const start = startParam ? new Date(startParam) : new Date(Date.now() - 35 * 86400_000);
    const end = endParam ? new Date(endParam) : new Date(Date.now() + 45 * 86400_000);

    const filter: Record<string, unknown> = {
      workspaceId: ctx.workspace._id,
      scheduledAt: { $gte: start, $lte: end },
    };
    if (provider === 'facebook' || provider === 'instagram') filter.provider = provider;
    if (status && status !== 'all') filter.status = status;

    const targets = await PostTarget.find(filter).sort({ scheduledAt: 1 }).lean();
    const [posts, accounts] = await Promise.all([
      Post.find({ _id: { $in: targets.map((t) => t.postId) }, workspaceId: ctx.workspace._id }, { title: 1, caption: 1 }).lean(),
      SocialAccount.find({ _id: { $in: targets.map((t) => t.socialAccountId) }, workspaceId: ctx.workspace._id }, { accountName: 1, provider: 1 }).lean(),
    ]);

    const postMap = new Map(posts.map((p) => [p._id.toString(), p]));
    const accountMap = new Map(accounts.map((a) => [a._id.toString(), a]));

    return jsonOk({
      timezone: ctx.workspace.timezone,
      events: targets.map((t) => {
        const post = postMap.get(t.postId.toString());
        const acc = accountMap.get(t.socialAccountId.toString());
        return {
          id: t._id.toString(),
          postId: t.postId.toString(),
          title: post?.title || (t.captionOverride ?? post?.caption ?? 'Untitled post').slice(0, 60),
          provider: t.provider,
          accountName: acc?.accountName ?? 'Account',
          status: t.status,
          scheduledAt: t.scheduledAt?.toISOString() ?? null,
          timezone: t.timezone,
        };
      }),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
