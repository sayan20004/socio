import type { NextRequest } from 'next/server';
import { ConflictError, NotFoundError } from '@social-ai/config';
import { MediaAsset, Post, PostTarget, recordAuditLog } from '@social-ai/database';
import { getStorageProvider } from '@social-ai/storage';
import { updateMediaSchema } from '@social-ai/validation';
import {
  assertValidObjectId,
  handleRouteError,
  jsonOk,
  parseJsonBody,
  requireWorkspace,
} from '@/lib/api';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'media ID');
    const ctx = await requireWorkspace(req, 'media:read');

    const asset = await MediaAsset.findOne({ _id: id, workspaceId: ctx.workspace._id }).lean();
    if (!asset) throw new NotFoundError('Media asset');

    const storage = getStorageProvider(asset.storageProvider);
    const url = await storage.getSignedDownloadUrl({
      key: asset.storageKey,
      mediaId: asset._id.toString(),
      workspaceId: asset.workspaceId.toString(),
      expiresInSec: 3600,
    });

    return jsonOk({
      asset: {
        id: asset._id.toString(),
        originalName: asset.originalName,
        mimeType: asset.mimeType,
        mediaType: asset.mediaType,
        sizeBytes: asset.sizeBytes,
        folder: asset.folder,
        tags: asset.tags,
        altText: asset.altText ?? '',
        source: asset.source,
        url,
        createdAt: asset.createdAt.toISOString(),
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
    assertValidObjectId(id, 'media ID');
    const ctx = await requireWorkspace(req, 'media:manage');
    const input = await parseJsonBody(req, updateMediaSchema);

    const asset = await MediaAsset.findOne({ _id: id, workspaceId: ctx.workspace._id });
    if (!asset) throw new NotFoundError('Media asset');

    if (input.folder !== undefined) asset.folder = input.folder;
    if (input.tags !== undefined) asset.tags = input.tags;
    if (input.altText !== undefined) asset.altText = input.altText;
    await asset.save();

    return jsonOk({ ok: true });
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
    assertValidObjectId(id, 'media ID');
    const ctx = await requireWorkspace(req, 'media:manage');

    const asset = await MediaAsset.findOne({ _id: id, workspaceId: ctx.workspace._id });
    if (!asset) throw new NotFoundError('Media asset');

    // Protect assets used by active/scheduled/publishing posts!
    const referencingPosts = await Post.find(
      { workspaceId: ctx.workspace._id, mediaAssetIds: asset._id },
      { _id: 1 }
    ).lean();

    const activeTargetCount = await PostTarget.countDocuments({
      workspaceId: ctx.workspace._id,
      status: { $in: ['scheduled', 'publishing', 'pending_approval'] },
      $or: [
        { mediaAssetIdsOverride: asset._id },
        { postId: { $in: referencingPosts.map((p) => p._id) } },
      ],
    });

    if (activeTargetCount > 0) {
      throw new ConflictError(
        `This media asset is referenced by ${activeTargetCount} active publishing job(s). Cancel or edit those posts before deleting.`,
        'MEDIA_IN_USE'
      );
    }

    const storage = getStorageProvider(asset.storageProvider);
    await storage.deleteObject(asset.storageKey);
    await MediaAsset.deleteOne({ _id: asset._id });

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'media.deleted',
      resourceType: 'media_asset',
      resourceId: asset._id.toString(),
    });

    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
