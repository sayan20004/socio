import { getEnv } from '@social-ai/config';
import type { MediaType, NormalizedProviderError, SocialCredentials } from '@social-ai/types';
import {
  createNullMetrics,
  formatCaptionWithHashtags,
  INSTAGRAM_PROFESSIONAL_CAPABILITIES,
  metaGraphFetch,
  type AccountHealthResult,
  type InsightsResult,
  type PublishRequest,
  type PublishResult,
  type SocialPlatformAdapter,
  type ValidationResult,
} from '../adapters/types';

export class InstagramProfessionalAdapter implements SocialPlatformAdapter {
  public readonly provider = 'instagram' as const;

  private getBaseUrl(): string {
    return `https://graph.facebook.com/${getEnv().META_GRAPH_API_VERSION}`;
  }

  getCapabilities() {
    return INSTAGRAM_PROFESSIONAL_CAPABILITIES;
  }

  validatePost(input: {
    caption: string;
    hashtags: string[];
    media: Array<{ mediaType: MediaType; sizeBytes: number; mimeType: string }>;
    format?: 'image' | 'video' | 'carousel' | 'reel' | 'text_only' | null;
  }): ValidationResult {
    const errors: NormalizedProviderError[] = [];
    const caps = this.getCapabilities();
    const combined = formatCaptionWithHashtags(input.caption, input.hashtags);

    if (input.format === 'text_only' || input.media.length === 0) {
      errors.push({
        code: 'IG_MEDIA_REQUIRED',
        classification: 'capability_unsupported',
        message: 'Instagram Professional accounts do not support text-only posts. Attach an image or video.',
        retryable: false,
      });
    }

    if (combined.length > caps.maxCaptionLength) {
      errors.push({
        code: 'IG_CAPTION_TOO_LONG',
        classification: 'validation_error',
        message: `Instagram caption exceeds ${caps.maxCaptionLength} characters.`,
        retryable: false,
      });
    }

    if (input.hashtags.length > caps.maxHashtags) {
      errors.push({
        code: 'IG_TOO_MANY_HASHTAGS',
        classification: 'validation_error',
        message: `Instagram allows at most ${caps.maxHashtags} hashtags per post.`,
        retryable: false,
      });
    }

    if (input.media.length > caps.maxCarouselItems) {
      errors.push({
        code: 'IG_TOO_MANY_MEDIA',
        classification: 'validation_error',
        message: `Instagram carousels support at most ${caps.maxCarouselItems} items.`,
        retryable: false,
      });
    }

    for (const item of input.media) {
      const limit = item.mediaType === 'video' ? caps.maxVideoBytes : caps.maxImageBytes;
      if (item.sizeBytes > limit) {
        errors.push({
          code: 'IG_MEDIA_TOO_LARGE',
          classification: 'validation_error',
          message: `Attached ${item.mediaType} exceeds Instagram limit (${Math.round(limit / (1024 * 1024))} MB).`,
          retryable: false,
        });
      }
    }

    return { valid: errors.length === 0, errors };
  }

  async checkHealth(
    providerAccountId: string,
    credentials: SocialCredentials
  ): Promise<AccountHealthResult> {
    if (credentials.expiresAt && new Date(credentials.expiresAt).getTime() <= Date.now()) {
      return {
        healthy: false,
        status: 'expired',
        message: 'Stored token has expired. Reconnect this Instagram account.',
        expiresAt: credentials.expiresAt,
      };
    }

    const res = await metaGraphFetch<{ id: string; username?: string }>(
      `${this.getBaseUrl()}/${encodeURIComponent(providerAccountId)}?fields=id,username&access_token=${encodeURIComponent(credentials.accessToken)}`
    );

    if (!res.ok) {
      return {
        healthy: false,
        status: res.error.requiresReconnect ? 'revoked' : 'error',
        message: res.error.message,
        expiresAt: credentials.expiresAt ?? null,
        error: res.error,
      };
    }

    const expiringSoon =
      credentials.expiresAt &&
      new Date(credentials.expiresAt).getTime() - Date.now() < 7 * 24 * 60 * 60 * 1000;

    return {
      healthy: true,
      status: expiringSoon ? 'expiring_soon' : 'connected',
      message: expiringSoon ? 'Token expires within 7 days.' : 'Connection verified with Instagram Graph API.',
      expiresAt: credentials.expiresAt ?? null,
    };
  }

  private async waitForContainerReady(
    containerId: string,
    accessToken: string
  ): Promise<{ ready: true } | { ready: false; error: NormalizedProviderError }> {
    const base = this.getBaseUrl();
    for (let attempt = 0; attempt < 6; attempt++) {
      const statusRes = await metaGraphFetch<{ status_code?: string; status?: string }>(
        `${base}/${encodeURIComponent(containerId)}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`
      );
      if (!statusRes.ok) return { ready: false, error: statusRes.error };

      const code = statusRes.data.status_code ?? 'FINISHED';
      if (code === 'FINISHED' || code === 'PUBLISHED') return { ready: true };
      if (code === 'ERROR' || code === 'EXPIRED') {
        return {
          ready: false,
          error: {
            code: 'IG_CONTAINER_FAILED',
            classification: 'permanent_error',
            message: `Instagram media container processing failed (${code}).`,
            retryable: false,
          },
        };
      }

      await new Promise((resolve) => setTimeout(resolve, 2500));
    }

    return {
      ready: false,
      error: {
        code: 'IG_CONTAINER_TIMEOUT',
        classification: 'retryable_transient',
        message: 'Instagram media container is still processing. Will retry shortly.',
        retryable: true,
      },
    };
  }

  async publishPost(request: PublishRequest): Promise<PublishResult> {
    if (request.media.length === 0) {
      return {
        ok: false,
        error: {
          code: 'IG_MEDIA_REQUIRED',
          classification: 'capability_unsupported',
          message: 'Instagram requires at least one image or video attachment.',
          retryable: false,
        },
      };
    }

    const base = this.getBaseUrl();
    const token = request.credentials.accessToken;
    const caption = formatCaptionWithHashtags(request.caption, request.hashtags);

    let creationId: string;

    if (request.media.length === 1) {
      const item = request.media[0]!;
      const body = new URLSearchParams({ caption, access_token: token });
      if (item.mediaType === 'video') {
        body.set('media_type', 'REELS');
        body.set('video_url', item.url);
      } else {
        body.set('image_url', item.url);
      }

      const containerRes = await metaGraphFetch<{ id: string }>(
        `${base}/${encodeURIComponent(request.providerAccountId)}/media`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
          stage: 'pre_dispatch',
        }
      );
      if (!containerRes.ok) return { ok: false, error: containerRes.error };
      creationId = containerRes.data.id;
    } else {
      // Carousel creation
      const childIds: string[] = [];
      for (const item of request.media) {
        const childBody = new URLSearchParams({
          is_carousel_item: 'true',
          access_token: token,
        });
        if (item.mediaType === 'video') {
          childBody.set('media_type', 'VIDEO');
          childBody.set('video_url', item.url);
        } else {
          childBody.set('image_url', item.url);
        }
        const childRes = await metaGraphFetch<{ id: string }>(
          `${base}/${encodeURIComponent(request.providerAccountId)}/media`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: childBody.toString(),
            stage: 'pre_dispatch',
          }
        );
        if (!childRes.ok) return { ok: false, error: childRes.error };
        childIds.push(childRes.data.id);
      }

      const parentBody = new URLSearchParams({
        media_type: 'CAROUSEL',
        children: childIds.join(','),
        caption,
        access_token: token,
      });
      const parentRes = await metaGraphFetch<{ id: string }>(
        `${base}/${encodeURIComponent(request.providerAccountId)}/media`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: parentBody.toString(),
          stage: 'pre_dispatch',
        }
      );
      if (!parentRes.ok) return { ok: false, error: parentRes.error };
      creationId = parentRes.data.id;
    }

    const ready = await this.waitForContainerReady(creationId, token);
    if (!ready.ready) return { ok: false, error: ready.error };

    const publishBody = new URLSearchParams({
      creation_id: creationId,
      access_token: token,
    });
    const publishRes = await metaGraphFetch<{ id: string }>(
      `${base}/${encodeURIComponent(request.providerAccountId)}/media_publish`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: publishBody.toString(),
        stage: 'dispatch',
      }
    );
    if (!publishRes.ok) return { ok: false, error: publishRes.error };

    let permalink: string | null = null;
    const permRes = await metaGraphFetch<{ permalink?: string }>(
      `${base}/${encodeURIComponent(publishRes.data.id)}?fields=permalink&access_token=${encodeURIComponent(token)}`
    );
    if (permRes.ok && permRes.data.permalink) {
      permalink = permRes.data.permalink;
    }

    return {
      ok: true,
      providerPostId: publishRes.data.id,
      permalink,
    };
  }

  async fetchAccountInsights(
    providerAccountId: string,
    credentials: SocialCredentials,
    periodStart: Date,
    periodEnd: Date
  ): Promise<InsightsResult> {
    const base = this.getBaseUrl();
    const metrics = createNullMetrics();
    const notes: string[] = [];

    const profileRes = await metaGraphFetch<{ followers_count?: number }>(
      `${base}/${encodeURIComponent(providerAccountId)}?fields=followers_count&access_token=${encodeURIComponent(credentials.accessToken)}`
    );
    if (profileRes.ok && typeof profileRes.data.followers_count === 'number') {
      metrics.followers = profileRes.data.followers_count;
    } else if (!profileRes.ok) {
      notes.push(`IG profile followers unavailable: ${profileRes.error.message}`);
    }

    const since = Math.floor(periodStart.getTime() / 1000);
    const until = Math.floor(periodEnd.getTime() / 1000);

    const insRes = await metaGraphFetch<{
      data?: Array<{ name: string; total_value?: { value?: number }; values?: Array<{ value?: number }> }>;
    }>(
      `${base}/${encodeURIComponent(providerAccountId)}/insights?metric=reach,profile_views&period=day&since=${since}&until=${until}&access_token=${encodeURIComponent(credentials.accessToken)}`
    );

    if (!insRes.ok) {
      if (metrics.followers === null) return { ok: false, error: insRes.error };
      notes.push(`IG insights unavailable: ${insRes.error.message}`);
      return { ok: true, metrics, rawAvailabilityNotes: notes.join(' | ') };
    }

    for (const row of insRes.data.data ?? []) {
      const vals = (row.values ?? [])
        .map((v) => v.value)
        .filter((v): v is number => typeof v === 'number');
      const total =
        vals.length > 0
          ? vals.reduce((a, b) => a + b, 0)
          : typeof row.total_value?.value === 'number'
            ? row.total_value.value
            : null;
      if (total === null) continue;
      if (row.name === 'reach') metrics.reach = total;
      if (row.name === 'profile_views') metrics.profileVisits = total;
    }

    return {
      ok: true,
      metrics,
      rawAvailabilityNotes: notes.length > 0 ? notes.join(' | ') : undefined,
    };
  }

  async fetchPostInsights(
    providerPostId: string,
    credentials: SocialCredentials
  ): Promise<InsightsResult> {
    const base = this.getBaseUrl();
    const metrics = createNullMetrics();

    const res = await metaGraphFetch<{
      data?: Array<{ name: string; values?: Array<{ value?: number }> }>;
    }>(
      `${base}/${encodeURIComponent(providerPostId)}/insights?metric=reach,likes,comments,shares,saved&access_token=${encodeURIComponent(credentials.accessToken)}`
    );
    if (!res.ok) return { ok: false, error: res.error };

    for (const row of res.data.data ?? []) {
      const val = row.values?.[0]?.value;
      if (typeof val !== 'number') continue;
      if (row.name === 'reach') metrics.reach = val;
      if (row.name === 'likes') metrics.likes = val;
      if (row.name === 'comments') metrics.comments = val;
      if (row.name === 'shares') metrics.shares = val;
      if (row.name === 'saved') metrics.saves = val;
    }

    const parts = [metrics.likes, metrics.comments, metrics.shares, metrics.saves].filter(
      (v): v is number => v !== null
    );
    if (parts.length > 0) {
      metrics.engagement = parts.reduce((a, b) => a + b, 0);
    }

    return { ok: true, metrics };
  }
}
