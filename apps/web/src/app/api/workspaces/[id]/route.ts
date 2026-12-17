import type { NextRequest } from 'next/server';
import { verifyExplicitWorkspaceAccess } from '@social-ai/auth';
import {
  BrandProfile,
  Membership,
  Post,
  PostTarget,
  PublishJob,
  recordAuditLog,
  SocialAccount,
  Workspace,
} from '@social-ai/database';
import { updateWorkspaceSchema } from '@social-ai/validation';
import { assertValidObjectId, handleRouteError, jsonOk, parseJsonBody, requireUser } from '@/lib/api';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'workspace ID');
    const { user } = await requireUser(req);
    const { workspace, role } = await verifyExplicitWorkspaceAccess(
      user._id.toString(),
      id,
      'workspace:read'
    );

    return jsonOk({
      workspace: {
        id: workspace._id.toString(),
        name: workspace.name,
        slug: workspace.slug,
        timezone: workspace.timezone,
        industry: workspace.industry,
        website: workspace.website,
        description: workspace.description,
        requireApproval: workspace.requireApproval,
        role,
        createdAt: workspace.createdAt.toISOString(),
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'workspace ID');
    const { user } = await requireUser(req);
    const { workspace } = await verifyExplicitWorkspaceAccess(
      user._id.toString(),
      id,
      'workspace:update'
    );
    const input = await parseJsonBody(req, updateWorkspaceSchema);

    if (input.name !== undefined) workspace.name = input.name;
    if (input.timezone !== undefined) workspace.timezone = input.timezone;
    if (input.industry !== undefined) workspace.industry = input.industry || null;
    if (input.website !== undefined) workspace.website = input.website || null;
    if (input.description !== undefined) workspace.description = input.description || null;
    if (input.requireApproval !== undefined) workspace.requireApproval = input.requireApproval;
    await workspace.save();

    await recordAuditLog({
      workspaceId: workspace._id,
      actorUserId: user._id,
      actorEmail: user.email,
      action: 'workspace.updated',
      resourceType: 'workspace',
      resourceId: workspace._id.toString(),
      metadata: { fields: Object.keys(input) },
    });

    return jsonOk({
      workspace: {
        id: workspace._id.toString(),
        name: workspace.name,
        slug: workspace.slug,
        timezone: workspace.timezone,
        industry: workspace.industry,
        website: workspace.website,
        description: workspace.description,
        requireApproval: workspace.requireApproval,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'workspace ID');
    const { user } = await requireUser(req);
    const { workspace } = await verifyExplicitWorkspaceAccess(
      user._id.toString(),
      id,
      'workspace:delete'
    );

    await Promise.all([
      PublishJob.deleteMany({ workspaceId: workspace._id }),
      PostTarget.deleteMany({ workspaceId: workspace._id }),
      Post.deleteMany({ workspaceId: workspace._id }),
      SocialAccount.deleteMany({ workspaceId: workspace._id }),
      BrandProfile.deleteMany({ workspaceId: workspace._id }),
      Membership.deleteMany({ workspaceId: workspace._id }),
      Workspace.deleteOne({ _id: workspace._id }),
    ]);

    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
