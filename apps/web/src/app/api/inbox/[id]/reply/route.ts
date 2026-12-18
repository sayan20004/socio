import type { NextRequest } from 'next/server';
import { AppError, decryptJson, NotFoundError, ValidationError } from '@social-ai/config';
import { Conversation, recordAuditLog, SocialAccount } from '@social-ai/database';
import { FacebookPageAdapter, InstagramProfessionalAdapter } from '@social-ai/integrations';
import type { SocialCredentials } from '@social-ai/types';
import { inboxReplySchema } from '@social-ai/validation';
import {
  assertValidObjectId,
  handleRouteError,
  jsonOk,
  parseJsonBody,
  requireWorkspace,
} from '@/lib/api';

const igAdapter = new InstagramProfessionalAdapter();
const fbAdapter = new FacebookPageAdapter();

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'conversation ID');
    const ctx = await requireWorkspace(req, 'post:publish');
    const input = await parseJsonBody(req, inboxReplySchema);

    const conversation = await Conversation.findOne({ _id: id, workspaceId: ctx.workspace._id });
    if (!conversation) throw new NotFoundError('Comment thread');

    const account = await SocialAccount.findOne({
      _id: conversation.socialAccountId,
      workspaceId: ctx.workspace._id,
    }).select('+encryptedCredentials');
    if (!account || !account.encryptedCredentials || account.status === 'disconnected') {
      throw new ValidationError('Social account is disconnected or missing credentials.');
    }

    const credentials = decryptJson<SocialCredentials>(account.encryptedCredentials);
    const res =
      account.provider === 'instagram'
        ? await igAdapter.replyToComment(conversation.externalThreadId, input.message, credentials)
        : await fbAdapter.replyToComment(conversation.externalThreadId, input.message, credentials);

    if (!res.ok) {
      const status = res.error.httpStatus && res.error.httpStatus >= 400 && res.error.httpStatus < 600
        ? res.error.httpStatus
        : 502;
      throw new AppError(res.error.code, res.error.message, status);
    }

    const now = new Date();
    const replyEntry = {
      externalId: res.replyId,
      authorName: account.username ? `@${account.username}` : account.accountName,
      authorUsername: account.username ?? null,
      text: input.message,
      isReply: true,
      fromAccount: true,
      timestamp: now,
    };

    const messages = [...(conversation.messages ?? []), replyEntry];
    conversation.messages = messages;
    conversation.lastMessagePreview = input.message.slice(0, 200);
    conversation.lastMessageAt = now;
    conversation.status = 'resolved';
    await conversation.save();

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'inbox.comment_replied',
      resourceType: 'conversation',
      resourceId: conversation._id.toString(),
      metadata: {
        provider: account.provider,
        externalThreadId: conversation.externalThreadId,
        replyId: res.replyId,
      },
    });

    return jsonOk({
      reply: {
        ...replyEntry,
        timestamp: now.toISOString(),
      },
      status: conversation.status,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
