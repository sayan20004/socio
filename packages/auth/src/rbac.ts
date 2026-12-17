import { ForbiddenError } from '@social-ai/config';
import type { WorkspaceRole } from '@social-ai/types';

export type PermissionAction =
  | 'workspace:read'
  | 'workspace:update'
  | 'workspace:delete'
  | 'team:read'
  | 'team:manage'
  | 'social:read'
  | 'social:manage'
  | 'brand:read'
  | 'brand:edit'
  | 'ai:generate'
  | 'media:read'
  | 'media:manage'
  | 'post:read'
  | 'post:create'
  | 'post:edit'
  | 'post:delete'
  | 'post:schedule'
  | 'post:publish'
  | 'post:approve'
  | 'analytics:read'
  | 'analytics:sync'
  | 'audit:read'
  | 'billing:read';

const ALL_ACTIONS: PermissionAction[] = [
  'workspace:read',
  'workspace:update',
  'workspace:delete',
  'team:read',
  'team:manage',
  'social:read',
  'social:manage',
  'brand:read',
  'brand:edit',
  'ai:generate',
  'media:read',
  'media:manage',
  'post:read',
  'post:create',
  'post:edit',
  'post:delete',
  'post:schedule',
  'post:publish',
  'post:approve',
  'analytics:read',
  'analytics:sync',
  'audit:read',
  'billing:read',
];

const ROLE_PERMISSIONS: Record<WorkspaceRole, Set<PermissionAction>> = {
  owner: new Set(ALL_ACTIONS),
  admin: new Set(ALL_ACTIONS.filter((a) => a !== 'workspace:delete')),
  editor: new Set([
    'workspace:read',
    'team:read',
    'social:read',
    'brand:read',
    'brand:edit',
    'ai:generate',
    'media:read',
    'media:manage',
    'post:read',
    'post:create',
    'post:edit',
    'post:delete',
    'post:schedule',
    'post:publish',
    'analytics:read',
    'analytics:sync',
    'billing:read',
  ]),
  approver: new Set([
    'workspace:read',
    'team:read',
    'social:read',
    'brand:read',
    'media:read',
    'post:read',
    'post:approve',
    'analytics:read',
    'billing:read',
  ]),
  viewer: new Set([
    'workspace:read',
    'team:read',
    'social:read',
    'brand:read',
    'media:read',
    'post:read',
    'analytics:read',
    'billing:read',
  ]),
};

export function hasPermission(role: WorkspaceRole, action: PermissionAction): boolean {
  return ROLE_PERMISSIONS[role]?.has(action) ?? false;
}

export function assertPermission(role: WorkspaceRole, action: PermissionAction): void {
  if (!hasPermission(role, action)) {
    throw new ForbiddenError(`Role "${role}" does not have permission "${action}".`);
  }
}

export const ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  approver: 2,
  editor: 3,
  admin: 4,
  owner: 5,
};
