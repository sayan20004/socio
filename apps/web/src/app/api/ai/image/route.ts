import type { NextRequest } from 'next/server';
import { draftImagePrompt, generateGeminiImage } from '@social-ai/ai';
import { RateLimitError } from '@social-ai/config';
import {
  BrandProfile,
  incrementUsage,
  MediaAsset,
  recordAuditLog,
} from '@social-ai/database';
import { buildStorageKey, getStorageProvider } from '@social-ai/storage';
import { aiImageRequestSchema } from '@social-ai/validation';
import { checkRateLimit, handleRouteError, jsonOk, parseJsonBody, requireWorkspace } from '@/lib/api';

function extFromMime(mimeType: string): string {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  return 'png';
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'ai:generate');

    if (!checkRateLimit(`ai-image:${ctx.workspace._id.toString()}`, 20, 60_000)) {
      throw new RateLimitError('AI image rate limit reached. Try again in a minute.');
    }

    const input = await parseJsonBody(req, aiImageRequestSchema);
    const brand = await BrandProfile.findOne({ workspaceId: ctx.workspace._id }).lean();
    const brandContext = brand
      ? {
          brandName: brand.brandName,
          businessDescription: brand.businessDescription,
          targetAudience: brand.targetAudience,
          writingTone: brand.writingTone,
          productsServices: brand.productsServices,
          goals: brand.goals,
          prohibitedClaims: brand.prohibitedClaims,
          stylePreferences: brand.stylePreferences,
          defaultCallToAction: brand.defaultCallToAction,
        }
      : undefined;

    if (input.action === 'draft_prompt') {
      const drafted = await draftImagePrompt({
        topic: input.topic,
        platform: input.platform,
        aspectRatio: input.aspectRatio,
        tone: input.tone,
        brand: brandContext,
      });
      return jsonOk({
        imagePrompt: drafted.imagePrompt,
        model: drafted.model,
      });
    }

    const promptToUse =
      input.imagePrompt && input.imagePrompt.trim().length > 0
        ? input.imagePrompt.trim()
        : (
            await draftImagePrompt({
              topic: input.topic,
              platform: input.platform,
              aspectRatio: input.aspectRatio,
              tone: input.tone,
              brand: brandContext,
            })
          ).imagePrompt;

    const img = await generateGeminiImage({
      prompt: promptToUse,
      aspectRatio: input.aspectRatio,
    });

    const ext = extFromMime(img.mimeType);
    const originalName = `ai-${Date.now()}.${ext}`;
    const storage = getStorageProvider();
    const key = buildStorageKey(ctx.workspace._id.toString(), originalName);
    await storage.putObject({ key, body: img.buffer, contentType: img.mimeType });

    const asset = await MediaAsset.create({
      workspaceId: ctx.workspace._id,
      uploadedByUserId: ctx.user._id,
      storageProvider: storage.providerName,
      storageKey: key,
      originalName,
      mimeType: img.mimeType,
      mediaType: 'image',
      sizeBytes: img.buffer.length,
      folder: 'ai-generated',
      tags: ['ai-generated', 'gemini'],
      altText: img.promptUsed.slice(0, 280),
      source: 'ai',
    });

    const url = await storage.getSignedDownloadUrl({
      key: asset.storageKey,
      mediaId: asset._id.toString(),
      workspaceId: ctx.workspace._id.toString(),
      expiresInSec: 3600,
    });

    await incrementUsage(ctx.workspace._id, 'ai_images', 1);
    await incrementUsage(ctx.workspace._id, 'storage_bytes', img.buffer.length);

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'ai.image_generated',
      resourceType: 'media_asset',
      resourceId: asset._id.toString(),
      metadata: {
        model: img.model,
        aspectRatio: input.aspectRatio ?? '1:1',
        mimeType: img.mimeType,
      },
    });

    return jsonOk({
      asset: {
        id: asset._id.toString(),
        url,
        originalName: asset.originalName,
        mimeType: asset.mimeType,
        model: img.model,
      },
      promptUsed: img.promptUsed,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
