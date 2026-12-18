import type { NextRequest } from 'next/server';
import { NotFoundError } from '@social-ai/config';
import { Conversation } from '@social-ai/database';
import { inboxUpdateSchema } from '@social-ai/validation';
import {
  assertValidObjectId,
  handleRouteError,
  jsonOk,
  parseJsonBody,
  requireWorkspace,
} from '@/lib/api';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'conversation ID');
    const ctx = await requireWorkspace(req, 'post:edit');
    const input = await parseJsonBody(req, inboxUpdateSchema);

    const updated = await Conversation.findOneAndUpdate(
      { _id: id, workspaceId: ctx.workspace._id },
      { $set: { status: input.status } },
      { new: true }
    ).lean();

    if (!updated) throw new NotFoundError('Comment thread');
    return jsonOk({ id: updated._id.toString(), status: updated.status });
  } catch (err) {
    return handleRouteError(err);
  }
}
