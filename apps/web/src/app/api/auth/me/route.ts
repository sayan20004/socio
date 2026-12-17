import type { NextRequest } from 'next/server';
import { listUserWorkspaces } from '@social-ai/auth';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';
import { getSystemHealthStatus } from '@/lib/server-status';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req);
    const [workspaces, system] = await Promise.all([
      listUserWorkspaces(ctx.user._id.toString()),
      getSystemHealthStatus(),
    ]);

    return jsonOk({
      user: {
        id: ctx.user._id.toString(),
        email: ctx.user.email,
        name: ctx.user.name,
        avatarUrl: ctx.user.avatarUrl ?? null,
        activeWorkspaceId: ctx.workspace._id.toString(),
      },
      activeWorkspace: {
        id: ctx.workspace._id.toString(),
        name: ctx.workspace.name,
        slug: ctx.workspace.slug,
        timezone: ctx.workspace.timezone,
        industry: ctx.workspace.industry ?? null,
        website: ctx.workspace.website ?? null,
        description: ctx.workspace.description ?? null,
        requireApproval: ctx.workspace.requireApproval,
        role: ctx.role,
      },
      workspaces,
      system,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
