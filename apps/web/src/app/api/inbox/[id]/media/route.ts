import type { NextRequest } from 'next/server';
import { ForbiddenError, NotFoundError } from '@social-ai/config';
import { Conversation } from '@social-ai/database';
import { assertValidObjectId, handleRouteError, requireWorkspace } from '@/lib/api';

const ALLOWED_HOST_SUFFIXES = ['.cdninstagram.com', '.fbcdn.net'];
const ALLOWED_EXACT_HOSTS = new Set(['cdninstagram.com', 'fbcdn.net']);

function isAllowedMetaMediaUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_EXACT_HOSTS.has(host)) return parsed;
    if (ALLOWED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return parsed;
    return null;
  } catch {
    return null;
  }
}

async function fetchMetaMediaWithValidatedRedirects(
  initialUrl: string,
  rangeHeader: string | null
): Promise<Response> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop < 4; hop += 1) {
    const safeUrl = isAllowedMetaMediaUrl(currentUrl);
    if (!safeUrl) {
      throw new ForbiddenError('Media host is not allowed.');
    }

    const headers = new Headers();
    if (rangeHeader) headers.set('Range', rangeHeader);
    headers.set('Accept', '*/*');

    const res = await fetch(safeUrl.toString(), {
      method: 'GET',
      headers,
      redirect: 'manual',
      cache: 'no-store',
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        return new Response('Invalid redirect from media host.', { status: 502 });
      }
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    return res;
  }

  return new Response('Too many redirects from media host.', { status: 502 });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'conversation ID');
    const ctx = await requireWorkspace(req, 'social:read');

    const conversation = await Conversation.findOne(
      { _id: id, workspaceId: ctx.workspace._id },
      { postMediaUrl: 1, postThumbnailUrl: 1 }
    ).lean();

    if (!conversation) throw new NotFoundError('Comment thread');

    const mediaUrl = conversation.postMediaUrl;
    if (!mediaUrl) {
      return new Response('No playable media URL stored for this post.', { status: 404 });
    }

    const rangeHeader = req.headers.get('range');
    const upstream = await fetchMetaMediaWithValidatedRedirects(mediaUrl, rangeHeader);

    if (!upstream.ok && upstream.status !== 206) {
      return new Response(`Upstream media returned ${upstream.status}.`, {
        status: upstream.status === 403 || upstream.status === 404 || upstream.status === 410
          ? 410
          : 502,
      });
    }

    const contentType = upstream.headers.get('content-type') ?? 'video/mp4';
    if (!contentType.startsWith('video/') && !contentType.startsWith('image/') && contentType !== 'application/octet-stream') {
      return new Response('Unsupported media content type.', { status: 415 });
    }

    const responseHeaders = new Headers();
    responseHeaders.set('Content-Type', contentType);
    responseHeaders.set('Accept-Ranges', upstream.headers.get('accept-ranges') ?? 'bytes');
    responseHeaders.set('Cache-Control', 'private, max-age=300');
    responseHeaders.set('X-Content-Type-Options', 'nosniff');

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) responseHeaders.set('Content-Length', contentLength);

    const contentRange = upstream.headers.get('content-range');
    if (contentRange) responseHeaders.set('Content-Range', contentRange);

    return new Response(upstream.body, {
      status: upstream.status === 206 ? 206 : 200,
      headers: responseHeaders,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
