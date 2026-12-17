import { UnauthorizedError, ForbiddenError, NotFoundError } from '@social-ai/config';
import {
  connectToDatabase,
  Membership,
  User,
  Workspace,
  type IMembership,
  type IUser,
  type IWorkspace,
} from '@social-ai/database';
import type { HydratedDocument } from 'mongoose';
import type { WorkspaceRole, WorkspaceSummary } from '@social-ai/types';
import { assertPermission, type PermissionAction } from './rbac';
import { verifySessionToken } from './session';

export interface AuthorizedWorkspaceContext {
  user: HydratedDocument<IUser>;
  workspace: HydratedDocument<IWorkspace>;
  membership: HydratedDocument<IMembership>;
  role: WorkspaceRole;
}

export function extractCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return decodeURIComponent(trimmed.slice(name.length + 1));
    }
  }
  return null;
}

export async function authenticateFromToken(token: string | null): Promise<{
  user: HydratedDocument<IUser>;
  workspaceHintId: string | null;
}> {
  if (!token) throw new UnauthorizedError();
  const claims = await verifySessionToken(token);
  if (!claims) throw new UnauthorizedError('Invalid or expired session.');

  await connectToDatabase();
  const user = await User.findById(claims.sub);
  if (!user) throw new UnauthorizedError('Account not found.');

  return {
    user,
    workspaceHintId: claims.wid ?? user.activeWorkspaceId?.toString() ?? null,
  };
}

export async function authorizeWorkspace(params: {
  user: HydratedDocument<IUser>;
  workspaceId: string | null;
  permission?: PermissionAction;
}): Promise<AuthorizedWorkspaceContext> {
  await connectToDatabase();

  let membership: HydratedDocument<IMembership> | null = null;
  if (params.workspaceId) {
    membership = await Membership.findOne({
      workspaceId: params.workspaceId,
      userId: params.user._id,
      status: 'active',
    });
  }

  // Fallback to first active workspace if hint was removed/missing
  if (!membership) {
    membership = await Membership.findOne({
      userId: params.user._id,
      status: 'active',
    }).sort({ createdAt: 1 });
  }

  if (!membership) {
    throw new ForbiddenError('No active workspace membership found.');
  }

  // If the caller explicitly requested a specific workspaceId and we didn't match it, deny access!
  if (params.workspaceId && membership.workspaceId.toString() !== params.workspaceId) {
    throw new ForbiddenError('You do not have access to the requested workspace.');
  }

  const workspace = await Workspace.findById(membership.workspaceId);
  if (!workspace) {
    throw new NotFoundError('Workspace');
  }

  if (params.permission) {
    assertPermission(membership.role, params.permission);
  }

  return {
    user: params.user,
    workspace,
    membership,
    role: membership.role,
  };
}

export async function verifyExplicitWorkspaceAccess(
  userId: string,
  workspaceId: string,
  permission?: PermissionAction
): Promise<{
  workspace: HydratedDocument<IWorkspace>;
  membership: HydratedDocument<IMembership>;
  role: WorkspaceRole;
}> {
  await connectToDatabase();
  const membership = await Membership.findOne({
    workspaceId,
    userId,
    status: 'active',
  });

  if (!membership) {
    throw new ForbiddenError('Access to this workspace is denied.');
  }

  const workspace = await Workspace.findById(workspaceId);
  if (!workspace) throw new NotFoundError('Workspace');

  if (permission) {
    assertPermission(membership.role, permission);
  }

  return { workspace, membership, role: membership.role };
}

export async function listUserWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
  await connectToDatabase();
  const memberships = await Membership.find({
    userId,
    status: 'active',
  }).lean();

  if (memberships.length === 0) return [];

  const workspaceIds = memberships.map((m) => m.workspaceId);
  const workspaces = await Workspace.find({ _id: { $in: workspaceIds } })
    .sort({ createdAt: 1 })
    .lean();

  const roleMap = new Map(memberships.map((m) => [m.workspaceId.toString(), m.role]));

  return workspaces.map((ws) => ({
    id: ws._id.toString(),
    name: ws.name,
    slug: ws.slug,
    role: roleMap.get(ws._id.toString()) ?? 'viewer',
    timezone: ws.timezone,
    industry: ws.industry ?? null,
    website: ws.website ?? null,
    description: ws.description ?? null,
    requireApproval: ws.requireApproval,
    createdAt: ws.createdAt.toISOString(),
  }));
}
