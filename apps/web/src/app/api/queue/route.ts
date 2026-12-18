import type { NextRequest } from 'next/server';
import { Post, PostTarget, PublishJob, SocialAccount } from '@social-ai/database';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';
import { getWorkerHeartbeatStatus } from '@/lib/server-status';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'post:read');
    const status = req.nextUrl.searchParams.get('status');

    const filter: Record<string, unknown> = {
      workspaceId: ctx.workspace._id,
      provider: 'facebook',
    };
    if (status && status !== 'all') filter.status = status;

    const targets = await PostTarget.find(filter)
      .sort({ scheduledAt: -1, updatedAt: -1 })
      .limit(100)
      .lean();

    const postIds = Array.from(new Set(targets.map((t) => t.postId.toString())));
    const accountIds = Array.from(new Set(targets.map((t) => t.socialAccountId.toString())));
    const targetIds = targets.map((t) => t._id);

    const [posts, accounts, jobs, worker] = await Promise.all([
      Post.find({ _id: { $in: postIds }, workspaceId: ctx.workspace._id }, { title: 1, caption: 1 }).lean(),
      SocialAccount.find(
        { _id: { $in: accountIds }, workspaceId: ctx.workspace._id },
        { accountName: 1, provider: 1, username: 1, status: 1 }
      ).lean(),
      PublishJob.find({ postTargetId: { $in: targetIds }, workspaceId: ctx.workspace._id })
        .sort({ createdAt: -1 })
        .lean(),
      getWorkerHeartbeatStatus(),
    ]);

    const postMap = new Map(posts.map((p) => [p._id.toString(), p]));
    const accountMap = new Map(accounts.map((a) => [a._id.toString(), a]));
    const latestJobMap = new Map<string, (typeof jobs)[number]>();
    for (const j of jobs) {
      const k = j.postTargetId.toString();
      if (!latestJobMap.has(k)) latestJobMap.set(k, j);
    }

    return jsonOk({
      worker,
      items: targets.map((t) => {
        const post = postMap.get(t.postId.toString());
        const acc = accountMap.get(t.socialAccountId.toString());
        const job = latestJobMap.get(t._id.toString());
        return {
          id: t._id.toString(),
          postId: t.postId.toString(),
          postTitle: post?.title ?? null,
          captionPreview: (t.captionOverride || post?.caption || '').slice(0, 140),
          socialAccountId: t.socialAccountId.toString(),
          accountName: acc?.accountName ?? 'Disconnected account',
          accountStatus: acc?.status ?? 'disconnected',
          provider: t.provider,
          status: t.status,
          scheduledAt: t.scheduledAt?.toISOString() ?? null,
          publishedAt: t.publishedAt?.toISOString() ?? null,
          timezone: t.timezone,
          attemptCount: t.attemptCount,
          providerPostId: t.providerPostId ?? null,
          providerPermalink: t.providerPermalink ?? null,
          normalizedError: t.normalizedError ?? null,
          job: job
            ? {
                id: job._id.toString(),
                status: job.status,
                idempotencyKey: job.idempotencyKey,
                attemptCount: job.attemptCount,
                maxAttempts: job.maxAttempts,
                nextAttemptAt: job.nextAttemptAt?.toISOString() ?? null,
                errorClass: job.errorClass ?? null,
              }
            : null,
        };
      }),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
