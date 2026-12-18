import type { NextRequest } from 'next/server';
import { decryptJson, ValidationError } from '@social-ai/config';
import { Conversation, SocialAccount } from '@social-ai/database';
import { FacebookPageAdapter, InstagramProfessionalAdapter } from '@social-ai/integrations';
import type { SocialCredentials } from '@social-ai/types';
import { inboxSyncSchema } from '@social-ai/validation';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

const igAdapter = new InstagramProfessionalAdapter();
const fbAdapter = new FacebookPageAdapter();

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'analytics:sync');
    let socialAccountId: string | undefined;
    try {
      const raw = await req.json();
      const parsed = inboxSyncSchema.safeParse(raw);
      if (parsed.success) socialAccountId = parsed.data.socialAccountId;
    } catch {
      // Optional body
    }

    const filter: Record<string, unknown> = {
      workspaceId: ctx.workspace._id,
      provider: 'facebook',
      status: { $in: ['connected', 'expiring_soon'] },
    };
    if (socialAccountId) filter._id = socialAccountId;

    const accounts = await SocialAccount.find(filter).select('+encryptedCredentials');
    if (accounts.length === 0) {
      throw new ValidationError(
        'No connected Facebook Pages found. Connect a Facebook Page first.'
      );
    }

    let syncedAccounts = 0;
    let syncedComments = 0;
    let withPreview = 0;
    const errors: string[] = [];

    for (const account of accounts) {
      if (!account.encryptedCredentials) {
        errors.push(`${account.accountName}: missing credentials.`);
        continue;
      }

      const credentials = decryptJson<SocialCredentials>(account.encryptedCredentials);
      const res =
        account.provider === 'instagram'
          ? await igAdapter.fetchComments(account.providerAccountId, credentials, account.username, 10)
          : await fbAdapter.fetchComments(account.providerAccountId, credentials, 10);

      if (!res.ok) {
        errors.push(`${account.accountName}: ${res.error.message}`);
        continue;
      }

      syncedAccounts += 1;
      for (const warn of res.warnings) {
        errors.push(`${account.accountName}: ${warn}`);
      }

      for (const thread of res.threads) {
        const lastMsg = thread.messages[thread.messages.length - 1];
        const preview = (lastMsg?.text ?? thread.messages[0]?.text ?? '').slice(0, 200);
        const existing = await Conversation.findOne(
          { socialAccountId: account._id, externalThreadId: thread.externalThreadId },
          { _id: 1, status: 1, lastMessageAt: 1 }
        ).lean();

        const hasNewReply =
          existing?.lastMessageAt &&
          thread.lastMessageAt.getTime() > new Date(existing.lastMessageAt).getTime();
        const nextStatus =
          !existing || (existing.status === 'resolved' && hasNewReply && !lastMsg?.fromAccount)
            ? 'open'
            : existing.status;

        await Conversation.findOneAndUpdate(
          { socialAccountId: account._id, externalThreadId: thread.externalThreadId },
          {
            $set: {
              workspaceId: account.workspaceId,
              provider: account.provider,
              externalPostId: thread.externalPostId,
              postCaption: thread.postCaption,
              postPermalink: thread.postPermalink,
              postMediaUrl: thread.postMediaUrl,
              postThumbnailUrl: thread.postThumbnailUrl,
              postMediaType: thread.postMediaType,
              postLikeCount: thread.postLikeCount,
              postCommentsCount: thread.postCommentsCount,
              postPublishedAt: thread.postPublishedAt,
              channel: 'comment',
              participantName: thread.participantName,
              participantUsername: thread.participantUsername,
              lastMessagePreview: preview,
              messages: thread.messages,
              lastMessageAt: thread.lastMessageAt,
              status: nextStatus,
            },
          },
          { upsert: true }
        );
        syncedComments += 1;
        if (thread.postThumbnailUrl || thread.postMediaUrl) withPreview += 1;
      }
    }

    return jsonOk({
      syncedAccounts,
      syncedComments,
      withPreview,
      errors: Array.from(new Set(errors)),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
