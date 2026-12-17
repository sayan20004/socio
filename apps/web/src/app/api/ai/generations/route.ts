import type { NextRequest } from 'next/server';
import { AIGeneration } from '@social-ai/database';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'brand:read');
    const workflow = req.nextUrl.searchParams.get('workflow');
    const filter: Record<string, unknown> = { workspaceId: ctx.workspace._id };
    if (workflow && workflow !== 'all') filter.workflow = workflow;

    const generations = await AIGeneration.find(filter)
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return jsonOk({
      generations: generations.map((g) => ({
        id: g._id.toString(),
        workflow: g.workflow,
        provider: g.provider,
        model: g.model,
        promptVersion: g.promptVersion,
        language: g.language,
        platform: g.platform,
        inputPrompt: g.inputPrompt,
        output: g.output,
        tokenUsage: g.tokenUsage,
        latencyMs: g.latencyMs,
        isDevelopmentTemplate: g.isDevelopmentTemplate,
        createdAt: g.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
