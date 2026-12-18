import type { NextRequest } from 'next/server';
import { ValidationError } from '@social-ai/config';
import { incrementUsage, MediaAsset, recordAuditLog } from '@social-ai/database';
import { buildStorageKey, getStorageProvider } from '@social-ai/storage';
import {
  ALLOWED_IMAGE_MIMES,
  ALLOWED_VIDEO_MIMES,
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_VIDEO_UPLOAD_BYTES,
} from '@social-ai/validation';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'media:read');
    const sp = req.nextUrl.searchParams;
    const folder = sp.get('folder');
    const mediaType = sp.get('mediaType');
    const source = sp.get('source');
    const q = sp.get('q')?.trim();

    const filter: Record<string, unknown> = { workspaceId: ctx.workspace._id };
    if (folder && folder !== 'all') filter.folder = folder;
    if (mediaType === 'image' || mediaType === 'video') filter.mediaType = mediaType;
    if (source === 'upload' || source === 'ai') filter.source = source;
    if (q) {
      filter.$or = [
        { originalName: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
        { tags: { $in: [new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')] } },
      ];
    }

    const assets = await MediaAsset.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    const folders = await MediaAsset.distinct('folder', { workspaceId: ctx.workspace._id });

    const serialized = await Promise.all(
      assets.map(async (asset) => {
        const storage = getStorageProvider(asset.storageProvider);
        const url = await storage.getSignedDownloadUrl({
          key: asset.storageKey,
          mediaId: asset._id.toString(),
          workspaceId: asset.workspaceId.toString(),
          expiresInSec: 3600,
        });
        return {
          id: asset._id.toString(),
          originalName: asset.originalName,
          mimeType: asset.mimeType,
          mediaType: asset.mediaType,
          sizeBytes: asset.sizeBytes,
          folder: asset.folder,
          tags: asset.tags,
          altText: asset.altText ?? '',
          source: asset.source,
          storageProvider: asset.storageProvider,
          url,
          createdAt: asset.createdAt.toISOString(),
        };
      })
    );

    return jsonOk({ assets: serialized, folders: folders.sort() });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'media:manage');
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      throw new ValidationError('Attach a media file under the "file" field.');
    }

    const mimeType = file.type.toLowerCase();
    const isImage = ALLOWED_IMAGE_MIMES.has(mimeType);
    const isVideo = ALLOWED_VIDEO_MIMES.has(mimeType);

    if (!isImage && !isVideo) {
      throw new ValidationError(
        `Unsupported file type "${mimeType}". Allowed: JPEG, PNG, WebP, GIF, MP4, MOV, WebM.`
      );
    }

    const maxBytes = isVideo ? MAX_VIDEO_UPLOAD_BYTES : MAX_IMAGE_UPLOAD_BYTES;
    if (file.size === 0 || file.size > maxBytes) {
      throw new ValidationError(
        `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`
      );
    }

    const folderRaw = String(formData.get('folder') ?? 'general').trim() || 'general';
    const tagsRaw = String(formData.get('tags') ?? '');
    const altText = String(formData.get('altText') ?? '').trim() || null;
    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 20);

    const buffer = Buffer.from(await file.arrayBuffer());
    const storage = getStorageProvider();
    const storageKey = buildStorageKey(ctx.workspace._id.toString(), file.name);
    await storage.putObject({ key: storageKey, body: buffer, contentType: mimeType });

    const asset = await MediaAsset.create({
      workspaceId: ctx.workspace._id,
      uploadedByUserId: ctx.user._id,
      storageProvider: storage.providerName,
      storageKey,
      originalName: file.name.slice(0, 200),
      mimeType,
      mediaType: isVideo ? 'video' : 'image',
      sizeBytes: file.size,
      folder: folderRaw.slice(0, 80),
      tags,
      altText,
      source: 'upload',
    });

    await incrementUsage(ctx.workspace._id, 'storage_bytes', file.size);
    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'media.uploaded',
      resourceType: 'media_asset',
      resourceId: asset._id.toString(),
      metadata: { mimeType, sizeBytes: file.size },
    });

    const url = await storage.getSignedDownloadUrl({
      key: asset.storageKey,
      mediaId: asset._id.toString(),
      workspaceId: ctx.workspace._id.toString(),
      expiresInSec: 3600,
    });

    return jsonOk(
      {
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
          storageProvider: asset.storageProvider,
          url,
          createdAt: asset.createdAt.toISOString(),
        },
      },
      201
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
