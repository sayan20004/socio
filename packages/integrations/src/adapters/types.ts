import type {
  AnalyticsMetricValues,
  MediaType,
  NormalizedProviderError,
  PlatformCapabilities,
  PostAudience,
  SocialCredentials,
  SocialProvider,
} from '@social-ai/types';

export interface DiscoveredSocialAccount {
  provider: SocialProvider;
  providerAccountId: string;
  linkedPageId?: string | null;
  accountName: string;
  username?: string | null;
  avatarUrl?: string | null;
  accountType: string;
  credentials: SocialCredentials;
  scopes: string[];
  capabilities: PlatformCapabilities;
}

export interface PublishMediaItem {
  url: string;
  mediaType: MediaType;
  mimeType: string;
  sizeBytes: number;
  buffer?: Buffer;
  filename?: string;
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
}

export interface PublishRequest {
  providerAccountId: string;
  credentials: SocialCredentials;
  caption: string;
  hashtags: string[];
  media: PublishMediaItem[];
  gifUrl?: string | null;
  audience?: PostAudience;
  format?: 'image' | 'video' | 'carousel' | 'reel' | 'text_only' | null;
  idempotencyKey: string;
}

export interface PublishResult {
  ok: boolean;
  providerPostId?: string;
  permalink?: string | null;
  error?: NormalizedProviderError;
}

export interface AccountHealthResult {
  healthy: boolean;
  status: 'connected' | 'expiring_soon' | 'expired' | 'revoked' | 'error';
  message?: string;
  expiresAt?: string | null;
  error?: NormalizedProviderError;
}

export interface InsightsResult {
  ok: boolean;
  metrics?: AnalyticsMetricValues;
  rawAvailabilityNotes?: string;
  error?: NormalizedProviderError;
}

export interface ExternalMediaInsight {
  externalPostId: string;
  title: string;
  permalink: string | null;
  publishedAt: Date | null;
  metrics: AnalyticsMetricValues;
  rawAvailabilityNotes?: string;
}

export interface CommentMessageItem {
  externalId: string;
  authorName: string;
  authorUsername: string | null;
  text: string;
  isReply: boolean;
  fromAccount: boolean;
  timestamp: Date;
}

export interface ExternalCommentThread {
  externalThreadId: string;
  externalPostId: string;
  postCaption: string | null;
  postPermalink: string | null;
  postMediaUrl: string | null;
  postThumbnailUrl: string | null;
  postMediaType: string | null;
  postLikeCount: number | null;
  postCommentsCount: number | null;
  postPublishedAt: Date | null;
  participantName: string;
  participantUsername: string | null;
  messages: CommentMessageItem[];
  lastMessageAt: Date;
}

export type FetchCommentsResult =
  | { ok: true; threads: ExternalCommentThread[]; warnings: string[] }
  | { ok: false; error: NormalizedProviderError };

export type ReplyCommentResult =
  | { ok: true; replyId: string }
  | { ok: false; error: NormalizedProviderError };

export interface ValidationResult {
  valid: boolean;
  errors: NormalizedProviderError[];
}

export interface SocialPlatformAdapter {
  readonly provider: SocialProvider;
  getCapabilities(): PlatformCapabilities;
  validatePost(input: {
    caption: string;
    hashtags: string[];
    media: Array<{ mediaType: MediaType; sizeBytes: number; mimeType: string }>;
    gifUrl?: string | null;
    format?: 'image' | 'video' | 'carousel' | 'reel' | 'text_only' | null;
  }): ValidationResult;
  checkHealth(providerAccountId: string, credentials: SocialCredentials): Promise<AccountHealthResult>;
  publishPost(request: PublishRequest): Promise<PublishResult>;
  fetchAccountInsights(
    providerAccountId: string,
    credentials: SocialCredentials,
    periodStart: Date,
    periodEnd: Date
  ): Promise<InsightsResult>;
  fetchPostInsights(
    providerPostId: string,
    credentials: SocialCredentials
  ): Promise<InsightsResult>;
}

export const FACEBOOK_PAGE_CAPABILITIES: PlatformCapabilities = {
  supportedFormats: ['text_only', 'image', 'video', 'carousel'],
  supportsTextOnly: true,
  supportsCarousel: true,
  supportsVideo: true,
  supportsScheduling: true,
  supportsInsights: true,
  supportsComments: true,
  supportsDirectMessages: false,
  maxCaptionLength: 63206,
  maxHashtags: 30,
  maxCarouselItems: 10,
  maxImageBytes: 10 * 1024 * 1024,
  maxVideoBytes: 100 * 1024 * 1024,
  notes: 'Requires Facebook Page permissions (e.g., pages_manage_posts, pages_read_engagement, read_insights).',
};

export const INSTAGRAM_PROFESSIONAL_CAPABILITIES: PlatformCapabilities = {
  supportedFormats: ['image', 'video', 'carousel', 'reel'],
  supportsTextOnly: false,
  supportsCarousel: true,
  supportsVideo: true,
  supportsScheduling: true,
  supportsInsights: true,
  supportsComments: true,
  supportsDirectMessages: false,
  maxCaptionLength: 2200,
  maxHashtags: 30,
  maxCarouselItems: 10,
  maxImageBytes: 8 * 1024 * 1024,
  maxVideoBytes: 100 * 1024 * 1024,
  notes:
    'Requires eligible Instagram Business/Creator account linked to a Facebook Page, publicly reachable HTTPS media URLs, and approved IG publishing scopes.',
};

export function formatCaptionWithHashtags(caption: string, hashtags: string[]): string {
  const cleanCaption = caption.trim();
  const cleanTags = hashtags
    .map((h) => h.trim())
    .filter(Boolean)
    .map((h) => (h.startsWith('#') ? h : `#${h}`));
  if (cleanTags.length === 0) return cleanCaption;
  if (!cleanCaption) return cleanTags.join(' ');
  return `${cleanCaption}\n\n${cleanTags.join(' ')}`;
}

export function normalizeMetaError(
  httpStatus: number,
  payload: unknown,
  stage: 'pre_dispatch' | 'dispatch' = 'pre_dispatch'
): NormalizedProviderError {
  const errObj =
    payload && typeof payload === 'object' && 'error' in payload
      ? (payload as { error?: { code?: number; error_subcode?: number; message?: string; type?: string } }).error
      : undefined;

  const code = errObj?.code;
  const subcode = errObj?.error_subcode;
  const rawMessage = errObj?.message ?? `Meta Graph API request failed (HTTP ${httpStatus}).`;

  // Auth / expired / revoked token errors
  if (httpStatus === 401 || code === 190 || code === 102) {
    return {
      code: 'META_AUTH_ERROR',
      classification: 'auth_error',
      message: `Access token is invalid or expired. Please reconnect your account. (${rawMessage})`,
      providerCode: code,
      providerSubcode: subcode,
      httpStatus,
      retryable: false,
      requiresReconnect: true,
    };
  }

  // Permission errors
  if (httpStatus === 403 || code === 10 || code === 200 || (typeof code === 'number' && code >= 200 && code < 300)) {
    return {
      code: 'META_PERMISSION_ERROR',
      classification: 'permission_error',
      message: `Missing required Meta permission for this action. (${rawMessage})`,
      providerCode: code,
      providerSubcode: subcode,
      httpStatus,
      retryable: false,
      requiresReconnect: true,
    };
  }

  // Rate limits
  if (httpStatus === 429 || code === 4 || code === 17 || code === 32 || code === 613 || code === 80004) {
    return {
      code: 'META_RATE_LIMITED',
      classification: 'rate_limited',
      message: `Meta API rate limit reached. Will retry with backoff. (${rawMessage})`,
      providerCode: code,
      providerSubcode: subcode,
      httpStatus,
      retryable: true,
    };
  }

  // Transient server errors
  if (httpStatus >= 500 || code === 1 || code === 2) {
    return {
      code: 'META_TRANSIENT_ERROR',
      classification: stage === 'dispatch' ? 'ambiguous_timeout' : 'retryable_transient',
      message: `Meta API experienced a temporary issue. (${rawMessage})`,
      providerCode: code,
      providerSubcode: subcode,
      httpStatus,
      retryable: stage !== 'dispatch',
      ambiguous: stage === 'dispatch',
    };
  }

  return {
    code: 'META_API_ERROR',
    classification: 'permanent_error',
    message: rawMessage,
    providerCode: code,
    providerSubcode: subcode,
    httpStatus,
    retryable: false,
  };
}

export function normalizeFetchException(
  err: unknown,
  stage: 'pre_dispatch' | 'dispatch'
): NormalizedProviderError {
  const isAbort =
    err instanceof Error && (err.name === 'AbortError' || /timeout/i.test(err.message));
  const msg = err instanceof Error ? err.message : 'Network error calling Meta Graph API.';

  if (stage === 'dispatch') {
    return {
      code: isAbort ? 'META_DISPATCH_TIMEOUT' : 'META_DISPATCH_AMBIGUOUS',
      classification: 'ambiguous_timeout',
      message:
        'Network timeout or interruption occurred while publishing. Flagged for reconciliation to prevent duplicate posts.',
      retryable: false,
      ambiguous: true,
    };
  }

  return {
    code: 'META_NETWORK_ERROR',
    classification: 'retryable_transient',
    message: `Temporary network error contacting Meta: ${msg}`,
    retryable: true,
  };
}

export async function metaGraphFetch<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number; stage?: 'pre_dispatch' | 'dispatch' } = {}
): Promise<{ ok: true; data: T } | { ok: false; error: NormalizedProviderError }> {
  const { timeoutMs = 20000, stage = 'pre_dispatch', ...fetchInit } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { ...fetchInit, signal: controller.signal });
    const text = await response.text();
    let json: unknown = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { error: { message: text.slice(0, 300) } };
    }

    if (!response.ok) {
      return { ok: false, error: normalizeMetaError(response.status, json, stage) };
    }
    return { ok: true, data: json as T };
  } catch (err) {
    return { ok: false, error: normalizeFetchException(err, stage) };
  } finally {
    clearTimeout(timer);
  }
}

export function createNullMetrics(): AnalyticsMetricValues {
  return {
    reach: null,
    impressions: null,
    engagement: null,
    likes: null,
    comments: null,
    shares: null,
    saves: null,
    clicks: null,
    followers: null,
    profileVisits: null,
    videoViews: null,
  };
}
