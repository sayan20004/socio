import { getEnv } from '@social-ai/config';
import type {
  MediaType,
  NormalizedProviderError,
  PostAudience,
  SocialCredentials,
} from '@social-ai/types';
import {
  createNullMetrics,
  FACEBOOK_PAGE_CAPABILITIES,
  formatCaptionWithHashtags,
  metaGraphFetch,
  type AccountHealthResult,
  type CommentMessageItem,
  type ExternalCommentThread,
  type FetchCommentsResult,
  type InsightsResult,
  type PublishRequest,
  type PublishResult,
  type ReplyCommentResult,
  type SocialPlatformAdapter,
  type ValidationResult,
} from '../adapters/types';

function buildMediaFormData(params: {
  accessToken: string;
  buffer: Buffer;
  mimeType: string;
  filename?: string;
  fields: Record<string, string>;
  audience?: PostAudience;
}): FormData {
  const form = new FormData();
  form.set('access_token', params.accessToken);
  for (const [k, v] of Object.entries(params.fields)) {
    form.set(k, v);
  }
  if (params.audience?.type === 'restricted' && params.audience.countries.length > 0) {
    form.set(
      'targeting',
      JSON.stringify({
        geo_locations: { countries: params.audience.countries },
      })
    );
  }
  const blob = new Blob([new Uint8Array(params.buffer)], { type: params.mimeType });
  form.set('source', blob, params.filename || 'media');
  return form;
}

function appendAudienceTargeting(body: URLSearchParams, audience?: PostAudience): void {
  if (audience?.type === 'restricted' && audience.countries.length > 0) {
    body.set(
      'targeting',
      JSON.stringify({
        geo_locations: { countries: audience.countries },
      })
    );
  }
}

export class FacebookPageAdapter implements SocialPlatformAdapter {
  public readonly provider = 'facebook' as const;

  private getBaseUrl(): string {
    return `https://graph.facebook.com/${getEnv().META_GRAPH_API_VERSION}`;
  }

  getCapabilities() {
    return FACEBOOK_PAGE_CAPABILITIES;
  }

  validatePost(input: {
    caption: string;
    hashtags: string[];
    media: Array<{ mediaType: MediaType; sizeBytes: number; mimeType: string }>;
    gifUrl?: string | null;
    format?: 'image' | 'video' | 'carousel' | 'reel' | 'text_only' | null;
  }): ValidationResult {
    const errors: NormalizedProviderError[] = [];
    const caps = this.getCapabilities();
    const combined = formatCaptionWithHashtags(input.caption, input.hashtags);

    if (!combined && input.media.length === 0 && !input.gifUrl) {
      errors.push({
        code: 'FB_EMPTY_POST',
        classification: 'validation_error',
        message: 'Facebook Page posts require text content, a GIF link, or at least one media attachment.',
        retryable: false,
      });
    }

    if (combined.length > caps.maxCaptionLength) {
      errors.push({
        code: 'FB_CAPTION_TOO_LONG',
        classification: 'validation_error',
        message: `Facebook caption exceeds ${caps.maxCaptionLength} characters.`,
        retryable: false,
      });
    }

    for (const item of input.media) {
      const limit = item.mediaType === 'video' ? caps.maxVideoBytes : caps.maxImageBytes;
      if (item.sizeBytes > limit) {
        errors.push({
          code: 'FB_MEDIA_TOO_LARGE',
          classification: 'validation_error',
          message: `Attached ${item.mediaType} exceeds Facebook limit (${Math.round(limit / (1024 * 1024))} MB).`,
          retryable: false,
        });
      }
    }

    if (input.media.length > caps.maxCarouselItems) {
      errors.push({
        code: 'FB_TOO_MANY_MEDIA',
        classification: 'validation_error',
        message: `Maximum ${caps.maxCarouselItems} media attachments supported.`,
        retryable: false,
      });
    }

    return { valid: errors.length === 0, errors };
  }

  async checkHealth(
    providerAccountId: string,
    credentials: SocialCredentials
  ): Promise<AccountHealthResult> {
    if (credentials.expiresAt) {
      const expiresMs = new Date(credentials.expiresAt).getTime();
      if (expiresMs <= Date.now()) {
        return {
          healthy: false,
          status: 'expired',
          message: 'Stored token has expired. Reconnect this Facebook Page.',
          expiresAt: credentials.expiresAt,
        };
      }
    }

    const res = await metaGraphFetch<{ id: string; name?: string }>(
      `${this.getBaseUrl()}/${encodeURIComponent(providerAccountId)}?fields=id,name&access_token=${encodeURIComponent(credentials.accessToken)}`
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
      message: expiringSoon ? 'Token expires within 7 days.' : 'Connection verified with Meta Graph API.',
      expiresAt: credentials.expiresAt ?? null,
    };
  }

  async publishPost(request: PublishRequest): Promise<PublishResult> {
    const base = this.getBaseUrl();
    const message = formatCaptionWithHashtags(request.caption, request.hashtags);
    const token = request.credentials.accessToken;

    if (request.media.length === 0) {
      const body = new URLSearchParams({ access_token: token });
      if (message) body.set('message', message);
      if (request.gifUrl) body.set('link', request.gifUrl);
      appendAudienceTargeting(body, request.audience);
      const res = await metaGraphFetch<{ id: string }>(
        `${base}/${encodeURIComponent(request.providerAccountId)}/feed`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
          stage: 'dispatch',
        }
      );
      if (!res.ok) return { ok: false, error: res.error };
      return {
        ok: true,
        providerPostId: res.data.id,
        permalink: `https://www.facebook.com/${res.data.id}`,
      };
    }

    if (request.media.length === 1) {
      const item = request.media[0]!;
      if (item.mediaType === 'video') {
        const res = item.buffer
          ? await metaGraphFetch<{ id: string }>(
              `${base}/${encodeURIComponent(request.providerAccountId)}/videos`,
              {
                method: 'POST',
                body: buildMediaFormData({
                  accessToken: token,
                  buffer: item.buffer,
                  mimeType: item.mimeType,
                  filename: item.filename,
                  fields: { description: message },
                  audience: request.audience,
                }),
                timeoutMs: 60000,
                stage: 'dispatch',
              }
            )
          : await (() => {
              const body = new URLSearchParams({
                file_url: item.url,
                description: message,
                access_token: token,
              });
              appendAudienceTargeting(body, request.audience);
              return metaGraphFetch<{ id: string }>(
                `${base}/${encodeURIComponent(request.providerAccountId)}/videos`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                  body: body.toString(),
                  stage: 'dispatch',
                }
              );
            })();
        if (!res.ok) return { ok: false, error: res.error };
        return { ok: true, providerPostId: res.data.id, permalink: null };
      }

      const res = item.buffer
        ? await metaGraphFetch<{ id: string; post_id?: string }>(
            `${base}/${encodeURIComponent(request.providerAccountId)}/photos`,
            {
              method: 'POST',
              body: buildMediaFormData({
                accessToken: token,
                buffer: item.buffer,
                mimeType: item.mimeType,
                filename: item.filename,
                fields: { caption: message },
                audience: request.audience,
              }),
              timeoutMs: 30000,
              stage: 'dispatch',
            }
          )
        : await (() => {
            const body = new URLSearchParams({
              url: item.url,
              caption: message,
              access_token: token,
            });
            appendAudienceTargeting(body, request.audience);
            return metaGraphFetch<{ id: string; post_id?: string }>(
              `${base}/${encodeURIComponent(request.providerAccountId)}/photos`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: body.toString(),
                stage: 'dispatch',
              }
            );
          })();
      if (!res.ok) return { ok: false, error: res.error };
      const postId = res.data.post_id ?? res.data.id;
      return {
        ok: true,
        providerPostId: postId,
        permalink: `https://www.facebook.com/${postId}`,
      };
    }

    // Multi-photo unpublished uploads attached to feed post
    const images = request.media.filter((m) => m.mediaType === 'image');
    if (images.length !== request.media.length) {
      return {
        ok: false,
        error: {
          code: 'FB_MIXED_CAROUSEL_UNSUPPORTED',
          classification: 'capability_unsupported',
          message: 'Mixed image/video carousels are not supported for Facebook Page feed posts.',
          retryable: false,
        },
      };
    }

    const mediaIds: string[] = [];
    for (const img of images) {
      const uploadRes = img.buffer
        ? await metaGraphFetch<{ id: string }>(
            `${base}/${encodeURIComponent(request.providerAccountId)}/photos`,
            {
              method: 'POST',
              body: buildMediaFormData({
                accessToken: token,
                buffer: img.buffer,
                mimeType: img.mimeType,
                filename: img.filename,
                fields: { published: 'false' },
              }),
              timeoutMs: 30000,
              stage: 'pre_dispatch',
            }
          )
        : await (() => {
            const uploadBody = new URLSearchParams({
              url: img.url,
              published: 'false',
              access_token: token,
            });
            return metaGraphFetch<{ id: string }>(
              `${base}/${encodeURIComponent(request.providerAccountId)}/photos`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: uploadBody.toString(),
                stage: 'pre_dispatch',
              }
            );
          })();
      if (!uploadRes.ok) return { ok: false, error: uploadRes.error };
      mediaIds.push(uploadRes.data.id);
    }

    const feedBody = new URLSearchParams({ message, access_token: token });
    appendAudienceTargeting(feedBody, request.audience);
    mediaIds.forEach((id, idx) => {
      feedBody.append(`attached_media[${idx}]`, JSON.stringify({ media_fbid: id }));
    });

    const feedRes = await metaGraphFetch<{ id: string }>(
      `${base}/${encodeURIComponent(request.providerAccountId)}/feed`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: feedBody.toString(),
        stage: 'dispatch',
      }
    );
    if (!feedRes.ok) return { ok: false, error: feedRes.error };
    return {
      ok: true,
      providerPostId: feedRes.data.id,
      permalink: `https://www.facebook.com/${feedRes.data.id}`,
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

    // Followers count (public page field when permitted)
    const pageRes = await metaGraphFetch<{ followers_count?: number; fan_count?: number }>(
      `${base}/${encodeURIComponent(providerAccountId)}?fields=followers_count,fan_count&access_token=${encodeURIComponent(credentials.accessToken)}`
    );
    if (pageRes.ok) {
      if (typeof pageRes.data.followers_count === 'number') {
        metrics.followers = pageRes.data.followers_count;
      } else if (typeof pageRes.data.fan_count === 'number') {
        metrics.followers = pageRes.data.fan_count;
      }
    } else {
      notes.push(`Page followers unavailable: ${pageRes.error.message}`);
    }

    const since = Math.floor(periodStart.getTime() / 1000);
    const until = Math.floor(periodEnd.getTime() / 1000);
    const insRes = await metaGraphFetch<{
      data?: Array<{ name: string; values?: Array<{ value?: number }> }>;
    }>(
      `${base}/${encodeURIComponent(providerAccountId)}/insights?metric=page_impressions_unique,page_post_engagements&period=day&since=${since}&until=${until}&access_token=${encodeURIComponent(credentials.accessToken)}`
    );

    if (!insRes.ok) {
      if (metrics.followers === null) {
        return { ok: false, error: insRes.error };
      }
      notes.push(`Insights unavailable: ${insRes.error.message}`);
      return { ok: true, metrics, rawAvailabilityNotes: notes.join(' | ') };
    }

    for (const row of insRes.data.data ?? []) {
      const vals = (row.values ?? [])
        .map((v) => v.value)
        .filter((v): v is number => typeof v === 'number');
      if (vals.length === 0) continue;
      const total = vals.reduce((a, b) => a + b, 0);
      if (row.name === 'page_impressions_unique') metrics.reach = total;
      if (row.name === 'page_post_engagements') metrics.engagement = total;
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
      `${base}/${encodeURIComponent(providerPostId)}/insights?metric=post_impressions_unique,post_engaged_users&access_token=${encodeURIComponent(credentials.accessToken)}`
    );

    if (!res.ok) return { ok: false, error: res.error };

    for (const row of res.data.data ?? []) {
      const val = row.values?.[0]?.value;
      if (typeof val !== 'number') continue;
      if (row.name === 'post_impressions_unique') metrics.reach = val;
      if (row.name === 'post_engaged_users') metrics.engagement = val;
    }

    return { ok: true, metrics };
  }

  async fetchComments(
    providerAccountId: string,
    credentials: SocialCredentials,
    limitPosts = 10
  ): Promise<FetchCommentsResult> {
    const base = this.getBaseUrl();
    const feedRes = await metaGraphFetch<{
      data?: Array<{
        id: string;
        message?: string;
        permalink_url?: string;
        created_time?: string;
        full_picture?: string;
      }>;
    }>(
      `${base}/${encodeURIComponent(providerAccountId)}/feed?fields=id,message,permalink_url,created_time,full_picture&limit=${limitPosts}&access_token=${encodeURIComponent(credentials.accessToken)}`
    );
    if (!feedRes.ok) return { ok: false, error: feedRes.error };

    const threads: ExternalCommentThread[] = [];
    const warnings: string[] = [];

    for (const post of feedRes.data.data ?? []) {
      const commentsRes = await metaGraphFetch<{
        data?: Array<{
          id: string;
          message?: string;
          from?: { id?: string; name?: string };
          created_time?: string;
          comments?: {
            data?: Array<{
              id: string;
              message?: string;
              from?: { id?: string; name?: string };
              created_time?: string;
            }>;
          };
        }>;
      }>(
        `${base}/${encodeURIComponent(post.id)}/comments?fields=${encodeURIComponent('id,message,from{id,name},created_time,comments{id,message,from{id,name},created_time}')}&limit=25&access_token=${encodeURIComponent(credentials.accessToken)}`
      );

      if (!commentsRes.ok) {
        warnings.push(commentsRes.error.message);
        continue;
      }

      const postCaption = (post.message ?? '').trim().slice(0, 500) || null;
      const postPublishedAt = post.created_time ? new Date(post.created_time) : null;
      for (const c of commentsRes.data.data ?? []) {
        if (!c.id || !c.message) continue;
        const cTime = c.created_time ? new Date(c.created_time) : new Date();
        const authorName = c.from?.name ?? 'Facebook user';
        const messages: CommentMessageItem[] = [
          {
            externalId: c.id,
            authorName,
            authorUsername: null,
            text: c.message,
            isReply: false,
            fromAccount: Boolean(c.from?.id && c.from.id === providerAccountId),
            timestamp: cTime,
          },
        ];

        let lastAt = cTime;
        for (const r of c.comments?.data ?? []) {
          if (!r.id || !r.message) continue;
          const rTime = r.created_time ? new Date(r.created_time) : cTime;
          if (rTime.getTime() > lastAt.getTime()) lastAt = rTime;
          messages.push({
            externalId: r.id,
            authorName: r.from?.name ?? 'Facebook user',
            authorUsername: null,
            text: r.message,
            isReply: true,
            fromAccount: Boolean(r.from?.id && r.from.id === providerAccountId),
            timestamp: rTime,
          });
        }

        threads.push({
          externalThreadId: c.id,
          externalPostId: post.id,
          postCaption,
          postPermalink: post.permalink_url ?? `https://www.facebook.com/${post.id}`,
          postMediaUrl: post.full_picture ?? null,
          postThumbnailUrl: post.full_picture ?? null,
          postMediaType: post.full_picture ? 'IMAGE' : 'TEXT',
          postLikeCount: null,
          postCommentsCount: null,
          postPublishedAt,
          participantName: authorName,
          participantUsername: null,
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
    const base = this.getBaseUrl();
    const body = new URLSearchParams({
      message: message.trim(),
      access_token: credentials.accessToken,
    });
    const res = await metaGraphFetch<{ id: string }>(
      `${base}/${encodeURIComponent(commentId)}/comments`,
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
