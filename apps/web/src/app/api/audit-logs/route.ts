import type { NextRequest } from 'next/server';
import { AuditLog } from '@social-ai/database';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'audit:read');
    const logs = await AuditLog.find({ workspaceId: ctx.workspace._id })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    return jsonOk({
      logs: logs.map((l) => ({
        id: l._id.toString(),
        actorEmail: l.actorEmail ?? 'system',
        action: l.action,
        resourceType: l.resourceType,
        resourceId: l.resourceId ?? null,
        metadata: l.metadata ?? {},
        createdAt: l.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
