import type { Types } from 'mongoose';
import { AuditLog, Membership, Notification, UsageRecord, type INotification } from '../models/core';

export function getCurrentPeriod(date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export async function incrementUsage(
  workspaceId: Types.ObjectId | string,
  metric: 'ai_generations' | 'ai_tokens' | 'ai_images' | 'posts_published' | 'storage_bytes',
  quantity: number,
  date = new Date()
): Promise<void> {
  if (!Number.isFinite(quantity) || quantity === 0) return;
  const period = getCurrentPeriod(date);
  await UsageRecord.updateOne(
    { workspaceId, period, metric },
    { $inc: { quantity } },
    { upsert: true }
  );
}

export async function recordAuditLog(params: {
  workspaceId: Types.ObjectId | string;
  actorUserId?: Types.ObjectId | string | null;
  actorEmail?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await AuditLog.create({
    workspaceId: params.workspaceId,
    actorUserId: params.actorUserId ?? null,
    actorEmail: params.actorEmail ?? null,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId ?? null,
    metadata: params.metadata ?? {},
  });
}

export async function notifyWorkspaceRoles(params: {
  workspaceId: Types.ObjectId | string;
  roles: ('owner' | 'admin' | 'editor' | 'approver' | 'viewer')[];
  type: INotification['type'];
  title: string;
  message: string;
  link?: string | null;
}): Promise<void> {
  const members = await Membership.find(
    {
      workspaceId: params.workspaceId,
      role: { $in: params.roles },
      status: 'active',
      userId: { $ne: null },
    },
    { userId: 1 }
  ).lean();

  if (members.length === 0) return;

  await Notification.insertMany(
    members.map((m) => ({
      workspaceId: params.workspaceId,
      recipientId: m.userId!,
      type: params.type,
      title: params.title,
      message: params.message,
      link: params.link ?? null,
      readAt: null,
    }))
  );
}
