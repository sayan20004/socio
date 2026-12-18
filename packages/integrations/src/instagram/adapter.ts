import { getEnv } from '@social-ai/config';
import type { MediaType, NormalizedProviderError, SocialCredentials } from '@social-ai/types';
import {
  createNullMetrics,
  formatCaptionWithHashtags,
  INSTAGRAM_PROFESSIONAL_CAPABILITIES,
  metaGraphFetch,
  type AccountHealthResult,
  type CommentMessageItem,
  type ExternalCommentThread,
  type ExternalMediaInsight,
  type FetchCommentsResult,
  type InsightsResult,
  type PublishRequest,
  type PublishResult,
  type ReplyCommentResult,
  type SocialPlatformAdapter,
  type ValidationResult,
} from '../adapters/types';

export class InstagramProfessionalAdapter implements SocialPlatformAdapter {
  public readonly provider = 'instagram' as const;

  private getBaseUrl(credentials?: SocialCredentials): string {
    const host = credentials?.apiHost === 'graph.instagram.com'
      ? 'graph.instagram.com'
      : 'graph.facebook.com';
    return `https://${host}/${getEnv().META_GRAPH_API_VERSION}`;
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
      `${this.getBaseUrl(credentials)}/${encodeURIComponent(providerAccountId)}?fields=id,username&access_token=${encodeURIComponent(credentials.accessToken)}`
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
    credentials: SocialCredentials
  ): Promise<{ ready: true } | { ready: false; error: NormalizedProviderError }> {
    const base = this.getBaseUrl(credentials);
    for (let attempt = 0; attempt < 6; attempt++) {
      const statusRes = await metaGraphFetch<{ status_code?: string; status?: string }>(
        `${base}/${encodeURIComponent(containerId)}?fields=status_code,status&access_token=${encodeURIComponent(credentials.accessToken)}`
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

    const base = this.getBaseUrl(request.credentials);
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

    const ready = await this.waitForContainerReady(creationId, request.credentials);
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
    const base = this.getBaseUrl(credentials);
    const metrics = createNullMetrics();
    const notes: string[] = [];

    const profileRes = await metaGraphFetch<{ followers_count?: number; media_count?: number }>(
      `${base}/${encodeURIComponent(providerAccountId)}?fields=followers_count,media_count&access_token=${encodeURIComponent(credentials.accessToken)}`
    );
    if (profileRes.ok && typeof profileRes.data.followers_count === 'number') {
      metrics.followers = profileRes.data.followers_count;
    } else if (!profileRes.ok) {
      notes.push(`IG profile followers unavailable: ${profileRes.error.message}`);
    }

    const since = Math.floor(periodStart.getTime() / 1000);
    const until = Math.floor(periodEnd.getTime() / 1000);

    // Fetch metrics independently so a deprecated/unavailable metric never fails the whole sync
    const fetchMetricTotal = async (metricName: string, useTotalValue = true) => {
      const query = new URLSearchParams({
        metric: metricName,
        period: 'day',
        since: String(since),
        until: String(until),
        access_token: credentials.accessToken,
      });
      if (useTotalValue) query.set('metric_type', 'total_value');
      return metaGraphFetch<{
        data?: Array<{ name: string; total_value?: { value?: number }; values?: Array<{ value?: number }> }>;
      }>(`${base}/${encodeURIComponent(providerAccountId)}/insights?${query.toString()}`);
    };

    const [reachRes, interactionsRes, viewsRes] = await Promise.all([
      fetchMetricTotal('reach', false),
      fetchMetricTotal('total_interactions', true),
      fetchMetricTotal('views', true),
    ]);

    const extractValue = (
      res: Awaited<ReturnType<typeof fetchMetricTotal>>,
      name: string
    ): number | null => {
      if (!res.ok) return null;
      const row = (res.data.data ?? []).find((r) => r.name === name);
      if (!row) return null;
      if (typeof row.total_value?.value === 'number') return row.total_value.value;
      const vals = (row.values ?? [])
        .map((v) => v.value)
        .filter((v): v is number => typeof v === 'number');
      return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) : null;
    };

    metrics.reach = extractValue(reachRes, 'reach');
    metrics.engagement = extractValue(interactionsRes, 'total_interactions');
    metrics.impressions = extractValue(viewsRes, 'views');

    if (!reachRes.ok) notes.push(`Reach unavailable: ${reachRes.error.message}`);
    if (!interactionsRes.ok) notes.push(`Interactions unavailable: ${interactionsRes.error.message}`);

    if (
      metrics.followers === null &&
      metrics.reach === null &&
      metrics.engagement === null &&
      metrics.impressions === null
    ) {
      return {
        ok: false,
        error: !reachRes.ok
          ? reachRes.error
          : !profileRes.ok
            ? profileRes.error
            : {
                code: 'IG_INSIGHTS_UNAVAILABLE',
                classification: 'permanent_error',
                message:
                  'Instagram returned no insight metrics for this account. Ensure instagram_manage_insights is granted (Meta also requires 100+ followers for some account-level insights).',
                retryable: false,
              },
      };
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
    const base = this.getBaseUrl(credentials);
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

  async fetchRecentMediaInsights(
    providerAccountId: string,
    credentials: SocialCredentials,
    limit = 10
  ): Promise<{ ok: true; items: ExternalMediaInsight[] } | { ok: false; error: NormalizedProviderError }> {
    const base = this.getBaseUrl(credentials);
    const mediaRes = await metaGraphFetch<{
      data?: Array<{
        id: string;
        caption?: string;
        permalink?: string;
        media_type?: string;
        timestamp?: string;
        like_count?: number;
        comments_count?: number;
      }>;
    }>(
      `${base}/${encodeURIComponent(providerAccountId)}/media?fields=id,caption,permalink,media_type,timestamp,like_count,comments_count&limit=${limit}&access_token=${encodeURIComponent(credentials.accessToken)}`
    );
    if (!mediaRes.ok) return { ok: false, error: mediaRes.error };

    const items: ExternalMediaInsight[] = [];
    for (const media of mediaRes.data.data ?? []) {
      const metrics = createNullMetrics();
      if (typeof media.like_count === 'number') metrics.likes = media.like_count;
      if (typeof media.comments_count === 'number') metrics.comments = media.comments_count;

      const ins = await this.fetchPostInsights(media.id, credentials);
      let notes: string | undefined;
      if (ins.ok && ins.metrics) {
        metrics.reach = ins.metrics.reach ?? metrics.reach;
        metrics.likes = ins.metrics.likes ?? metrics.likes;
        metrics.comments = ins.metrics.comments ?? metrics.comments;
        metrics.shares = ins.metrics.shares ?? metrics.shares;
        metrics.saves = ins.metrics.saves ?? metrics.saves;
        metrics.engagement = ins.metrics.engagement ?? metrics.engagement;
      } else if (ins.error) {
        notes = ins.error.message;
      }

      if (metrics.engagement === null) {
        const parts = [metrics.likes, metrics.comments, metrics.shares, metrics.saves].filter(
          (v): v is number => v !== null
        );
        if (parts.length > 0) {
          metrics.engagement = parts.reduce((a, b) => a + b, 0);
        }
      }

      items.push({
        externalPostId: media.id,
        title: (media.caption ?? '').trim().slice(0, 80) || `${media.media_type ?? 'Instagram'} post`,
        permalink: media.permalink ?? null,
        publishedAt: media.timestamp ? new Date(media.timestamp) : null,
        metrics,
        rawAvailabilityNotes: notes,
      });
    }

    return { ok: true, items };
  }

  async fetchComments(
    providerAccountId: string,
    credentials: SocialCredentials,
    accountUsername?: string | null,
    limitPosts = 10
  ): Promise<FetchCommentsResult> {
    const base = this.getBaseUrl(credentials);
    const mediaRes = await metaGraphFetch<{
      data?: Array<{
        id: string;
        caption?: string;
        permalink?: string;
        timestamp?: string;
        media_type?: string;
        media_url?: string;
        thumbnail_url?: string;
        like_count?: number;
        comments_count?: number;
      }>;
    }>(
      `${base}/${encodeURIComponent(providerAccountId)}/media?fields=id,caption,permalink,timestamp,media_type,media_url,thumbnail_url,like_count,comments_count&limit=${limitPosts}&access_token=${encodeURIComponent(credentials.accessToken)}`
    );
    if (!mediaRes.ok) return { ok: false, error: mediaRes.error };

    const threads: ExternalCommentThread[] = [];
    const warnings: string[] = [];
    const normalizedSelf = accountUsername?.toLowerCase() ?? null;

    for (const media of mediaRes.data.data ?? []) {
      const commentsRes = await metaGraphFetch<{
        data?: Array<{
          id: string;
          text?: string;
          username?: string;
          timestamp?: string;
          replies?: {
            data?: Array<{
              id: string;
              text?: string;
              username?: string;
              timestamp?: string;
            }>;
          };
        }>;
      }>(
        `${base}/${encodeURIComponent(media.id)}/comments?fields=${encodeURIComponent('id,text,username,timestamp,replies{id,text,username,timestamp}')}&limit=25&access_token=${encodeURIComponent(credentials.accessToken)}`
      );

      let commentRows: Array<{
        id: string;
        text?: string;
        username?: string;
        timestamp?: string;
        replies?: {
          data?: Array<{
            id: string;
            text?: string;
            username?: string;
            timestamp?: string;
          }>;
        };
      }> = [];

      if (commentsRes.ok) {
        commentRows = commentsRes.data.data ?? [];
      } else {
        // Retry without replies edge in case token only allows reading top-level comments
        const basicRes = await metaGraphFetch<{
          data?: Array<{ id: string; text?: string; username?: string; timestamp?: string }>;
        }>(
          `${base}/${encodeURIComponent(media.id)}/comments?fields=id,text,username,timestamp&limit=25&access_token=${encodeURIComponent(credentials.accessToken)}`
        );
        if (!basicRes.ok) {
          warnings.push(commentsRes.error.message);
          continue;
        }
        commentRows = basicRes.data.data ?? [];
      }

      const postCaption = (media.caption ?? '').trim().slice(0, 500) || null;
      const postPublishedAt = media.timestamp ? new Date(media.timestamp) : null;
      const postLikeCount = typeof media.like_count === 'number' ? media.like_count : null;
      const postCommentsCount = typeof media.comments_count === 'number' ? media.comments_count : null;
      for (const c of commentRows) {
        if (!c.id || !c.text) continue;
        const cTime = c.timestamp ? new Date(c.timestamp) : new Date();
        const cUser = c.username ?? null;
        const messages: CommentMessageItem[] = [
          {
            externalId: c.id,
            authorName: cUser ? `@${cUser}` : 'Instagram user',
            authorUsername: cUser,
            text: c.text,
            isReply: false,
            fromAccount: Boolean(normalizedSelf && cUser?.toLowerCase() === normalizedSelf),
            timestamp: cTime,
          },
        ];

        let lastAt = cTime;
        for (const r of c.replies?.data ?? []) {
          if (!r.id || !r.text) continue;
          const rTime = r.timestamp ? new Date(r.timestamp) : cTime;
          if (rTime.getTime() > lastAt.getTime()) lastAt = rTime;
          const rUser = r.username ?? null;
          messages.push({
            externalId: r.id,
            authorName: rUser ? `@${rUser}` : 'Instagram user',
            authorUsername: rUser,
            text: r.text,
            isReply: true,
            fromAccount: Boolean(normalizedSelf && rUser?.toLowerCase() === normalizedSelf),
            timestamp: rTime,
          });
        }

        threads.push({
          externalThreadId: c.id,
          externalPostId: media.id,
          postCaption,
          postPermalink: media.permalink ?? null,
          postMediaUrl: media.media_url ?? null,
          postThumbnailUrl: media.thumbnail_url ?? null,
          postMediaType: media.media_type ?? null,
          postLikeCount,
          postCommentsCount,
          postPublishedAt,
          participantName: cUser ? `@${cUser}` : 'Instagram user',
          participantUsername: cUser,
          messages,
          lastMessageAt: lastAt,
        });
      }
    }

    return { ok: true, threads, warnings: Array.from(new Set(warnings)) };
  }

  async replyToComment(
    commentId: string,
    message: string,
    credentials: SocialCredentials
  ): Promise<ReplyCommentResult> {
    const base = this.getBaseUrl(credentials);
    const body = new URLSearchParams({
      message: message.trim(),
      access_token: credentials.accessToken,
    });
    const res = await metaGraphFetch<{ id: string }>(
      `${base}/${encodeURIComponent(commentId)}/replies`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        stage: 'dispatch',
      }
    );
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, replyId: res.data.id };
  }
}
