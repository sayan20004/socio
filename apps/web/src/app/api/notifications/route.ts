import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { Notification } from '@social-ai/database';
import { objectIdSchema } from '@social-ai/validation';
import { handleRouteError, jsonOk, parseJsonBody, requireWorkspace } from '@/lib/api';

const markReadSchema = z.object({
  ids: z.array(objectIdSchema).optional(),
  markAll: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'workspace:read');
    const items = await Notification.find({
      workspaceId: ctx.workspace._id,
      recipientId: ctx.user._id,
    })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    const unreadCount = await Notification.countDocuments({
      workspaceId: ctx.workspace._id,
      recipientId: ctx.user._id,
      readAt: null,
    });

    return jsonOk({
      notifications: items.map((n) => ({
        id: n._id.toString(),
        type: n.type,
        title: n.title,
        message: n.message,
        link: n.link ?? null,
        readAt: n.readAt?.toISOString() ?? null,
        createdAt: n.createdAt.toISOString(),
      })),
      unreadCount,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'workspace:read');
    const input = await parseJsonBody(req, markReadSchema);
    const now = new Date();

    if (input.markAll) {
      await Notification.updateMany(
        { workspaceId: ctx.workspace._id, recipientId: ctx.user._id, readAt: null },
        { $set: { readAt: now } }
      );
    } else if (input.ids?.length) {
      await Notification.updateMany(
        {
          _id: { $in: input.ids },
          workspaceId: ctx.workspace._id,
          recipientId: ctx.user._id,
        },
        { $set: { readAt: now } }
      );
    }

    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
