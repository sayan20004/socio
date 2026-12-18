import type { NextRequest } from 'next/server';
import { Conversation, SocialAccount } from '@social-ai/database';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'social:read');
    const sp = req.nextUrl.searchParams;
    const status = sp.get('status');
    const socialAccountId = sp.get('socialAccountId');
    const q = sp.get('q')?.trim();

    const filter: Record<string, unknown> = {
      workspaceId: ctx.workspace._id,
      channel: 'comment',
      provider: 'facebook',
    };
    if (status === 'open' || status === 'pending' || status === 'resolved') filter.status = status;
    if (socialAccountId) filter.socialAccountId = socialAccountId;
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [
        { participantName: regex },
        { participantUsername: regex },
        { lastMessagePreview: regex },
        { postCaption: regex },
      ];
    }

    const [accounts, conversations, openCount, resolvedCount, totalCount] = await Promise.all([
      SocialAccount.find(
        { workspaceId: ctx.workspace._id, provider: 'facebook' },
        { accountName: 1, provider: 1, username: 1, status: 1 }
      ).lean(),
      Conversation.find(filter).sort({ lastMessageAt: -1, updatedAt: -1 }).limit(150).lean(),
      Conversation.countDocuments({ workspaceId: ctx.workspace._id, channel: 'comment', provider: 'facebook', status: 'open' }),
      Conversation.countDocuments({ workspaceId: ctx.workspace._id, channel: 'comment', provider: 'facebook', status: 'resolved' }),
      Conversation.countDocuments({ workspaceId: ctx.workspace._id, channel: 'comment', provider: 'facebook' }),
    ]);

    const accountMap = new Map(accounts.map((a) => [a._id.toString(), a]));

    return jsonOk({
      counts: {
        total: totalCount,
        open: openCount,
        resolved: resolvedCount,
      },
      accounts: accounts.map((a) => ({
        id: a._id.toString(),
        accountName: a.accountName,
        provider: a.provider,
        username: a.username ?? null,
        status: a.status,
      })),
      conversations: conversations.map((c) => {
        const acc = accountMap.get(c.socialAccountId.toString());
        return {
          id: c._id.toString(),
          socialAccountId: c.socialAccountId.toString(),
          accountName: acc?.accountName ?? 'Social account',
          accountUsername: acc?.username ?? null,
          provider: c.provider,
          externalThreadId: c.externalThreadId,
          externalPostId: c.externalPostId ?? null,
          postCaption: c.postCaption ?? null,
          postPermalink: c.postPermalink ?? null,
          postMediaUrl: c.postMediaUrl ?? null,
          postThumbnailUrl: c.postThumbnailUrl ?? null,
          postMediaType: c.postMediaType ?? null,
          postLikeCount: c.postLikeCount ?? null,
          postCommentsCount: c.postCommentsCount ?? null,
          postPublishedAt: c.postPublishedAt ? new Date(c.postPublishedAt).toISOString() : null,
          participantName: c.participantName ?? 'Unknown user',
          participantUsername: c.participantUsername ?? null,
          lastMessagePreview: c.lastMessagePreview ?? '',
          status: c.status,
          lastMessageAt: (c.lastMessageAt ?? c.updatedAt).toISOString(),
          messages: (c.messages ?? []).map((m) => ({
            externalId: m.externalId,
            authorName: m.authorName,
            authorUsername: m.authorUsername ?? null,
            text: m.text,
            isReply: m.isReply,
            fromAccount: m.fromAccount,
            timestamp: new Date(m.timestamp).toISOString(),
          })),
        };
      }),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
