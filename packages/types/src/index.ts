export type WorkspaceRole = 'owner' | 'admin' | 'editor' | 'approver' | 'viewer';

export type MembershipStatus = 'active' | 'invited' | 'removed';

export type SocialProvider = 'facebook' | 'instagram';

export type SocialAccountStatus =
  | 'connected'
  | 'expiring_soon'
  | 'expired'
  | 'revoked'
  | 'disconnected'
  | 'error';

export type MediaType = 'image' | 'video';

export type PostAudienceType = 'public' | 'restricted';

export interface PostAudience {
  type: PostAudienceType;
  countries: string[];
}

export type MediaFormatSupport = 'image' | 'video' | 'carousel' | 'reel' | 'story' | 'text_only';

export interface PlatformCapabilities {
  supportedFormats: MediaFormatSupport[];
  supportsTextOnly: boolean;
  supportsCarousel: boolean;
  supportsVideo: boolean;
  supportsScheduling: boolean;
  supportsInsights: boolean;
  supportsComments: boolean;
  supportsDirectMessages: boolean;
  maxCaptionLength: number;
  maxHashtags: number;
  maxCarouselItems: number;
  maxImageBytes: number;
  maxVideoBytes: number;
  notes?: string;
}

export type PostApprovalStatus =
  | 'not_required'
  | 'pending_approval'
  | 'approved'
  | 'revision_requested'
  | 'rejected';

export type PostOverallStatus =
  | 'draft'
  | 'pending_approval'
  | 'scheduled'
  | 'publishing'
  | 'published'
  | 'partial_success'
  | 'failed'
  | 'cancelled'
  | 'needs_reconciliation';

export type TargetStatus =
  | 'draft'
  | 'pending_approval'
  | 'scheduled'
  | 'publishing'
  | 'published'
  | 'failed'
  | 'cancelled'
  | 'needs_reconciliation';

export type PublishJobStatus =
  | 'pending_enqueue'
  | 'queued'
  | 'publishing'
  | 'retry_scheduled'
  | 'published'
  | 'failed'
  | 'cancelled'
  | 'needs_reconciliation';

export type ErrorClassification =
  | 'retryable_transient'
  | 'rate_limited'
  | 'auth_error'
  | 'permission_error'
  | 'validation_error'
  | 'capability_unsupported'
  | 'ambiguous_timeout'
  | 'permanent_error';

export interface NormalizedProviderError {
  code: string;
  classification: ErrorClassification;
  message: string;
  providerCode?: string | number;
  providerSubcode?: string | number;
  httpStatus?: number;
  retryable: boolean;
  requiresReconnect?: boolean;
  ambiguous?: boolean;
}

export type ContentLanguage = 'en' | 'hi' | 'bn';

export type AIWorkflowType =
  | 'strategy'
  | 'content_plan'
  | 'caption'
  | 'hashtags'
  | 'creative'
  | 'analytics_insights'
  | 'engagement_reply';

export type AIProviderName = 'gemini' | 'local-template';

export type ApprovalDecision = 'pending' | 'approved' | 'revision_requested' | 'rejected';

export interface AnalyticsMetricValues {
  reach: number | null;
  impressions: number | null;
  engagement: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  clicks: number | null;
  followers: number | null;
  profileVisits: number | null;
  videoViews: number | null;
}

export interface SystemHealthStatus {
  database: { connected: boolean; status: string };
  queue: {
    mode: 'mongodb';
    status: string;
    workerOnline: boolean;
    workerLastSeenAt: string | null;
  };
  meta: {
    configured: boolean;
    graphApiVersion: string;
    webhookConfigured: boolean;
    redirectUri: string;
  };
  ai: {
    provider: 'gemini';
    geminiConfigured: boolean;
    liveAvailable: boolean;
    devTemplatesAllowed: boolean;
  };
  storage: {
    provider: 'local' | 's3';
    configured: boolean;
    publicUrlRequiredForMeta: boolean;
  };
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface EncryptedPayload {
  version: 1;
  iv: string;
  authTag: string;
  ciphertext: string;
}

export interface SocialCredentials {
  accessToken: string;
  refreshToken?: string;
  userAccessToken?: string;
  tokenType?: string;
  apiHost?: 'graph.facebook.com' | 'graph.instagram.com';
  issuedAt: string;
  expiresAt?: string | null;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  activeWorkspaceId: string | null;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  timezone: string;
  industry?: string | null;
  website?: string | null;
  description?: string | null;
  requireApproval: boolean;
  createdAt: string;
}

export interface PublishJobPayload {
  publishJobId: string;
  postTargetId: string;
  postId: string;
  workspaceId: string;
  revision: number;
  idempotencyKey: string;
}

export interface AnalyticsSyncPayload {
  workspaceId: string;
  socialAccountId?: string;
  triggeredByUserId?: string;
}
