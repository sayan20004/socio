import type { NextRequest } from 'next/server';
import { draftImagePrompt, generateGeminiImage, runAIWorkflow } from '@social-ai/ai';
import { isAppError, RateLimitError } from '@social-ai/config';
import {
  AIGeneration,
  AnalyticsSnapshot,
  BrandProfile,
  incrementUsage,
  MediaAsset,
  recordAuditLog,
} from '@social-ai/database';
import { buildStorageKey, getStorageProvider } from '@social-ai/storage';
import { aiGenerateRequestSchema } from '@social-ai/validation';
import { checkRateLimit, handleRouteError, jsonOk, parseJsonBody, requireWorkspace } from '@/lib/api';

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'ai:generate');

    if (!checkRateLimit(`ai:${ctx.workspace._id.toString()}`, 30, 60_000)) {
      throw new RateLimitError('AI generation rate limit reached. Try again in a minute.');
    }

    const input = await parseJsonBody(req, aiGenerateRequestSchema);
    const brand = await BrandProfile.findOne({ workspaceId: ctx.workspace._id }).lean();

    let analyticsContext: string | undefined;
    if (input.workflow === 'analytics_insights') {
      const snaps = await AnalyticsSnapshot.find({ workspaceId: ctx.workspace._id })
        .sort({ collectedAt: -1 })
        .limit(15)
        .lean();
      analyticsContext =
        snaps.length > 0
          ? JSON.stringify(
              snaps.map((s) => ({
                provider: s.provider,
                scope: s.scope,
                collectedAt: s.collectedAt,
                metrics: s.metrics,
              }))
            )
          : 'No collected Meta analytics snapshots exist yet in this workspace.';
    }

    const result = await runAIWorkflow({
      ...input,
      analyticsContext,
      brand: brand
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
        : undefined,
    });

    const record = await AIGeneration.create({
      workspaceId: ctx.workspace._id,
      userId: ctx.user._id,
      workflow: input.workflow,
      provider: result.provider,
      model: result.model,
      promptVersion: result.promptVersion,
      language: input.language,
      platform: input.platform,
      inputPrompt: input.prompt,
      output: result.output,
      tokenUsage: result.tokenUsage,
      latencyMs: result.latencyMs,
      isDevelopmentTemplate: result.isDevelopmentTemplate,
    });

    let generatedAsset: { id: string; url: string; model: string; originalName: string } | null = null;
    let imagePromptUsed: string | null = null;
    let imageError: string | null = null;

    const concepts = Array.isArray(result.output.concepts) ? result.output.concepts : [];
    const conceptPrompt =
      typeof concepts[0] === 'object' &&
      concepts[0] &&
      'imagePrompt' in concepts[0] &&
      typeof (concepts[0] as { imagePrompt?: unknown }).imagePrompt === 'string'
        ? (concepts[0] as { imagePrompt: string }).imagePrompt.trim()
        : '';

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

    if (input.generateImage && !result.isDevelopmentTemplate) {
      try {
        imagePromptUsed =
          input.imagePrompt && input.imagePrompt.trim().length > 0
            ? input.imagePrompt.trim()
            : conceptPrompt ||
              (
                await draftImagePrompt({
                  topic: input.prompt,
                  platform: input.platform,
                  aspectRatio: input.aspectRatio,
                  tone: input.tone,
                  brand: brandContext,
                })
              ).imagePrompt;

        const img = await generateGeminiImage({
          prompt: imagePromptUsed,
          aspectRatio: input.aspectRatio,
        });

        const ext =
          img.mimeType === 'image/jpeg' ? 'jpg' : img.mimeType === 'image/webp' ? 'webp' : 'png';
        const originalName = `ai-${record._id.toString()}.${ext}`;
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
          altText: imagePromptUsed.slice(0, 280),
          source: 'ai',
          aiGenerationId: record._id,
        });

        const url = await storage.getSignedDownloadUrl({
          key: asset.storageKey,
          mediaId: asset._id.toString(),
          workspaceId: ctx.workspace._id.toString(),
          expiresInSec: 3600,
        });

        generatedAsset = {
          id: asset._id.toString(),
          url,
          model: img.model,
          originalName: asset.originalName,
        };
        await incrementUsage(ctx.workspace._id, 'ai_images', 1);
        await incrementUsage(ctx.workspace._id, 'storage_bytes', img.buffer.length);
      } catch (err) {
        imageError = isAppError(err)
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Image generation failed.';
      }
    } else if (conceptPrompt) {
      imagePromptUsed = conceptPrompt;
    }

    await incrementUsage(ctx.workspace._id, 'ai_generations', 1);
    if (result.tokenUsage.totalTokens) {
      await incrementUsage(ctx.workspace._id, 'ai_tokens', result.tokenUsage.totalTokens);
    }

    await recordAuditLog({
      workspaceId: ctx.workspace._id,
      actorUserId: ctx.user._id,
      actorEmail: ctx.user.email,
      action: 'ai.generated',
      resourceType: 'ai_generation',
      resourceId: record._id.toString(),
      metadata: {
        workflow: input.workflow,
        provider: result.provider,
        language: input.language,
        isDevelopmentTemplate: result.isDevelopmentTemplate,
      },
    });

    return jsonOk({
      generation: {
        id: record._id.toString(),
        workflow: record.workflow,
        provider: record.provider,
        model: record.model,
        promptVersion: record.promptVersion,
        language: record.language,
        platform: record.platform,
        output: record.output,
        tokenUsage: record.tokenUsage,
        latencyMs: record.latencyMs,
        isDevelopmentTemplate: record.isDevelopmentTemplate,
        createdAt: record.createdAt.toISOString(),
      },
      generatedAsset,
      imagePromptUsed,
      imageError,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
