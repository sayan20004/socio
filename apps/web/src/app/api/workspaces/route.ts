import type { NextRequest } from 'next/server';
import { listUserWorkspaces } from '@social-ai/auth';
import {
  BrandProfile,
  connectToDatabase,
  Membership,
  recordAuditLog,
  Subscription,
  Workspace,
} from '@social-ai/database';
import { createWorkspaceSchema, slugify } from '@social-ai/validation';
import { handleRouteError, jsonOk, parseJsonBody, requireUser } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireUser(req);
    const workspaces = await listUserWorkspaces(user._id.toString());
    return jsonOk({ workspaces });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireUser(req);
    const input = await parseJsonBody(req, createWorkspaceSchema);
    await connectToDatabase();

    const baseSlug = slugify(input.name) || 'workspace';
    const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 7)}`;

    const workspace = await Workspace.create({
      name: input.name,
      slug,
      ownerId: user._id,
      timezone: input.timezone,
      industry: input.industry || null,
      website: input.website || null,
      description: input.description || null,
      requireApproval: input.requireApproval,
    });

    await Membership.create({
      workspaceId: workspace._id,
      userId: user._id,
      role: 'owner',
      status: 'active',
      joinedAt: new Date(),
    });

    await BrandProfile.create({
      workspaceId: workspace._id,
      brandName: input.name,
      preferredLanguages: ['en'],
    });

    await Subscription.create({
      workspaceId: workspace._id,
      planCode: 'free_mvp',
      status: 'active',
      billingProvider: 'none',
    });

    await recordAuditLog({
      workspaceId: workspace._id,
      actorUserId: user._id,
      actorEmail: user.email,
      action: 'workspace.created',
      resourceType: 'workspace',
      resourceId: workspace._id.toString(),
    });

    return jsonOk(
      {
        workspace: {
          id: workspace._id.toString(),
          name: workspace.name,
          slug: workspace.slug,
          role: 'owner',
          timezone: workspace.timezone,
          industry: workspace.industry,
          website: workspace.website,
          description: workspace.description,
          requireApproval: workspace.requireApproval,
          createdAt: workspace.createdAt.toISOString(),
        },
      },
      201
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
