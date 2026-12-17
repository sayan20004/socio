import type { NextRequest } from 'next/server';
import { BrandProfile, recordAuditLog } from '@social-ai/database';
import { brandProfileSchema, normalizeHashtag } from '@social-ai/validation';
import { handleRouteError, jsonOk, parseJsonBody, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'brand:read');
    let profile = await BrandProfile.findOne({ workspaceId: ctx.workspace._id }).lean();
    if (!profile) {
      const created = await BrandProfile.create({
        workspaceId: ctx.workspace._id,
        brandName: ctx.workspace.name,
        preferredLanguages: ['en'],
      });
      profile = created.toObject();
    }
    return jsonOk({ brandProfile: profile });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'brand:edit');
    const input = await parseJsonBody(req, brandProfileSchema);
    const cleanedHashtags = input.sampleHashtags
      .map(normalizeHashtag)
      .filter(Boolean);

    const profile = await BrandProfile.findOneAndUpdate(
      { workspaceId: ctx.workspace._id },
      {
        $set: {
          ...input,
          sampleHashtags: cleanedHashtags,
        },
      },
      { new: true, upsert: true }
    ).lean();

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'brand_profile.updated',
      resourceType: 'brand_profile',
      resourceId: profile?._id?.toString() ?? null,
    });

    return jsonOk({ brandProfile: profile });
  } catch (err) {
    return handleRouteError(err);
  }
}
