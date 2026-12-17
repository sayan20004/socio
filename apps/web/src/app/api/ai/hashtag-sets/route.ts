import type { NextRequest } from 'next/server';
import { HashtagSet } from '@social-ai/database';
import { createHashtagSetSchema, normalizeHashtag } from '@social-ai/validation';
import { assertValidObjectId, handleRouteError, jsonOk, parseJsonBody, requireWorkspace } from '@/lib/api';

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'brand:read');
    const sets = await HashtagSet.find({ workspaceId: ctx.workspace._id })
      .sort({ createdAt: -1 })
      .lean();
    return jsonOk({
      hashtagSets: sets.map((s) => ({
        id: s._id.toString(),
        name: s.name,
        category: s.category ?? null,
        hashtags: s.hashtags,
        createdAt: s.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'ai:generate');
    const input = await parseJsonBody(req, createHashtagSetSchema);
    const hashtags = Array.from(new Set(input.hashtags.map(normalizeHashtag).filter(Boolean)));

    const created = await HashtagSet.create({
      workspaceId: ctx.workspace._id,
      name: input.name,
      category: input.category ?? null,
      hashtags,
      createdByUserId: ctx.user._id,
    });

    return jsonOk(
      {
        hashtagSet: {
          id: created._id.toString(),
          name: created.name,
          category: created.category ?? null,
          hashtags: created.hashtags,
          createdAt: created.createdAt.toISOString(),
        },
      },
      201
    );
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = await requireWorkspace(req, 'ai:generate');
    const id = req.nextUrl.searchParams.get('id') ?? '';
    assertValidObjectId(id, 'hashtag set ID');
    await HashtagSet.deleteOne({ _id: id, workspaceId: ctx.workspace._id });
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
