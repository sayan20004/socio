import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type {
  AIProviderName,
  AIWorkflowType,
  AnalyticsMetricValues,
  ApprovalDecision,
  ContentLanguage,
  MediaType,
  NormalizedProviderError,
  PostApprovalStatus,
  PostAudience,
  PostOverallStatus,
  PublishJobStatus,
  SocialProvider,
  TargetStatus,
} from '@social-ai/types';

// --- Media Assets ---
export interface IMediaAsset {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  uploadedByUserId: Types.ObjectId;
  storageProvider: 'local' | 's3';
  storageKey: string;
  originalName: string;
  mimeType: string;
  mediaType: MediaType;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
  folder: string;
  tags: string[];
  altText?: string | null;
  source: 'upload' | 'ai';
  aiGenerationId?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const mediaAssetSchema = new Schema<IMediaAsset>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    uploadedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    storageProvider: { type: String, enum: ['local', 's3'], required: true },
    storageKey: { type: String, required: true, unique: true },
    originalName: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true },
    mediaType: { type: String, enum: ['image', 'video'], required: true },
    sizeBytes: { type: Number, required: true },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    durationSec: { type: Number, default: null },
    folder: { type: String, default: 'general', trim: true },
    tags: { type: [String], default: [] },
    altText: { type: String, default: null },
    source: { type: String, enum: ['upload', 'ai'], default: 'upload' },
    aiGenerationId: { type: Schema.Types.ObjectId, ref: 'AIGeneration', default: null },
  },
  { timestamps: true, collection: 'media_assets' }
);
mediaAssetSchema.index({ workspaceId: 1, folder: 1, createdAt: -1 });
mediaAssetSchema.index({ workspaceId: 1, tags: 1 });

// --- Posts ---
export interface IPost {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  authorUserId: Types.ObjectId;
  title?: string | null;
  caption: string;
  hashtags: string[];
  mediaAssetIds: Types.ObjectId[];
  gifUrl?: string | null;
  backgroundStyle?: string | null;
  audience: PostAudience;
  campaign?: string | null;
  tags: string[];
  format?: 'image' | 'video' | 'carousel' | 'reel' | 'text_only' | null;
  approvalStatus: PostApprovalStatus;
  overallStatus: PostOverallStatus;
  revision: number;
  aiGenerationId?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const postSchema = new Schema<IPost>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    authorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, default: null, trim: true },
    caption: { type: String, default: '' },
    hashtags: { type: [String], default: [] },
    mediaAssetIds: [{ type: Schema.Types.ObjectId, ref: 'MediaAsset' }],
    gifUrl: { type: String, default: null, trim: true },
    backgroundStyle: { type: String, default: null, trim: true },
    audience: {
      type: {
        type: String,
        enum: ['public', 'restricted'],
        default: 'public',
      },
      countries: { type: [String], default: [] },
    },
    campaign: { type: String, default: null, trim: true },
    tags: { type: [String], default: [] },
    format: {
      type: String,
      enum: ['image', 'video', 'carousel', 'reel', 'text_only'],
      default: null,
    },
    approvalStatus: {
      type: String,
      enum: ['not_required', 'pending_approval', 'approved', 'revision_requested', 'rejected'],
      default: 'not_required',
    },
    overallStatus: {
      type: String,
      enum: [
        'draft',
        'pending_approval',
        'scheduled',
        'publishing',
        'published',
        'partial_success',
        'failed',
        'cancelled',
        'needs_reconciliation',
      ],
      default: 'draft',
    },
    revision: { type: Number, default: 1 },
    aiGenerationId: { type: Schema.Types.ObjectId, ref: 'AIGeneration', default: null },
  },
  { timestamps: true, collection: 'posts' }
);
postSchema.index({ workspaceId: 1, overallStatus: 1, updatedAt: -1 });

// --- Post Targets (Independent status per social account) ---
export interface IPostTarget {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  postId: Types.ObjectId;
  socialAccountId: Types.ObjectId;
  provider: SocialProvider;
  captionOverride?: string | null;
  hashtagsOverride?: string[] | null;
  mediaAssetIdsOverride?: Types.ObjectId[] | null;
  format?: 'image' | 'video' | 'carousel' | 'reel' | 'text_only' | null;
  scheduledAt?: Date | null;
  timezone: string;
  status: TargetStatus;
  revision: number;
  providerPostId?: string | null;
  providerPermalink?: string | null;
  publishedAt?: Date | null;
  attemptCount: number;
  normalizedError?: NormalizedProviderError | null;
  lastAttemptAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const postTargetSchema = new Schema<IPostTarget>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    postId: { type: Schema.Types.ObjectId, ref: 'Post', required: true, index: true },
    socialAccountId: { type: Schema.Types.ObjectId, ref: 'SocialAccount', required: true },
    provider: { type: String, enum: ['facebook', 'instagram'], required: true },
    captionOverride: { type: String, default: null },
    hashtagsOverride: { type: [String], default: null },
    mediaAssetIdsOverride: { type: [Schema.Types.ObjectId], ref: 'MediaAsset', default: null },
    format: {
      type: String,
      enum: ['image', 'video', 'carousel', 'reel', 'text_only'],
      default: null,
    },
    scheduledAt: { type: Date, default: null },
    timezone: { type: String, default: 'UTC' },
    status: {
      type: String,
      enum: [
        'draft',
        'pending_approval',
        'scheduled',
        'publishing',
        'published',
        'failed',
        'cancelled',
        'needs_reconciliation',
      ],
      default: 'draft',
    },
    revision: { type: Number, default: 1 },
    providerPostId: { type: String, default: null },
    providerPermalink: { type: String, default: null },
    publishedAt: { type: Date, default: null },
    attemptCount: { type: Number, default: 0 },
    normalizedError: { type: Schema.Types.Mixed, default: null },
    lastAttemptAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'post_targets' }
);
postTargetSchema.index({ workspaceId: 1, scheduledAt: 1, status: 1 });
postTargetSchema.index({ postId: 1, socialAccountId: 1 }, { unique: true });

// --- Publish Jobs (Durable source of truth for worker) ---
export interface IPublishJob {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  postId: Types.ObjectId;
  postTargetId: Types.ObjectId;
  socialAccountId: Types.ObjectId;
  idempotencyKey: string;
  revision: number;
  queueName: string;
  queueJobId?: string | null;
  plannedAt: Date;
  status: PublishJobStatus;
  attemptCount: number;
  maxAttempts: number;
  nextAttemptAt?: Date | null;
  leaseOwner?: string | null;
  leaseExpiresAt?: Date | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
  errorClass?: string | null;
  lastError?: NormalizedProviderError | null;
  resultProviderPostId?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const publishJobSchema = new Schema<IPublishJob>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    postId: { type: Schema.Types.ObjectId, ref: 'Post', required: true },
    postTargetId: { type: Schema.Types.ObjectId, ref: 'PostTarget', required: true, index: true },
    socialAccountId: { type: Schema.Types.ObjectId, ref: 'SocialAccount', required: true },
    idempotencyKey: { type: String, required: true, unique: true },
    revision: { type: Number, required: true },
    queueName: { type: String, default: 'mongodb' },
    queueJobId: { type: String, default: null },
    plannedAt: { type: Date, required: true },
    status: {
      type: String,
      enum: [
        'pending_enqueue',
        'queued',
        'publishing',
        'retry_scheduled',
        'published',
        'failed',
        'cancelled',
        'needs_reconciliation',
      ],
      default: 'pending_enqueue',
    },
    attemptCount: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    nextAttemptAt: { type: Date, default: null },
    leaseOwner: { type: String, default: null },
    leaseExpiresAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    errorClass: { type: String, default: null },
    lastError: { type: Schema.Types.Mixed, default: null },
    resultProviderPostId: { type: String, default: null },
  },
  { timestamps: true, collection: 'publish_jobs' }
);
publishJobSchema.index({ status: 1, plannedAt: 1 });
publishJobSchema.index({ status: 1, nextAttemptAt: 1 });
publishJobSchema.index({ status: 1, leaseExpiresAt: 1 });

// --- Approvals ---
export interface IApproval {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  postId: Types.ObjectId;
  postRevision: number;
  requestedByUserId: Types.ObjectId;
  reviewerUserId?: Types.ObjectId | null;
  decision: ApprovalDecision;
  notes?: string | null;
  decidedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const approvalSchema = new Schema<IApproval>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    postId: { type: Schema.Types.ObjectId, ref: 'Post', required: true },
    postRevision: { type: Number, required: true },
    requestedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reviewerUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    decision: {
      type: String,
      enum: ['pending', 'approved', 'revision_requested', 'rejected'],
      default: 'pending',
    },
    notes: { type: String, default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'approvals' }
);
approvalSchema.index({ workspaceId: 1, postId: 1, createdAt: -1 });
approvalSchema.index({ workspaceId: 1, decision: 1 });

// --- Analytics Snapshots (null = unavailable, 0 = verified zero) ---
export interface IAnalyticsSnapshot {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  socialAccountId: Types.ObjectId;
  postId?: Types.ObjectId | null;
  postTargetId?: Types.ObjectId | null;
  externalPostId?: string | null;
  externalTitle?: string | null;
  externalPermalink?: string | null;
  publishedAt?: Date | null;
  provider: SocialProvider;
  scope: 'account' | 'post';
  metrics: AnalyticsMetricValues;
  periodStart: Date;
  periodEnd: Date;
  collectedAt: Date;
  source: 'meta_api';
  rawAvailabilityNotes?: string | null;
  createdAt: Date;
}

const analyticsSnapshotSchema = new Schema<IAnalyticsSnapshot>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    socialAccountId: { type: Schema.Types.ObjectId, ref: 'SocialAccount', required: true },
    postId: { type: Schema.Types.ObjectId, ref: 'Post', default: null },
    postTargetId: { type: Schema.Types.ObjectId, ref: 'PostTarget', default: null },
    externalPostId: { type: String, default: null },
    externalTitle: { type: String, default: null },
    externalPermalink: { type: String, default: null },
    publishedAt: { type: Date, default: null },
    provider: { type: String, enum: ['facebook', 'instagram'], required: true },
    scope: { type: String, enum: ['account', 'post'], required: true },
    metrics: {
      reach: { type: Number, default: null },
      impressions: { type: Number, default: null },
      engagement: { type: Number, default: null },
      likes: { type: Number, default: null },
      comments: { type: Number, default: null },
      shares: { type: Number, default: null },
      saves: { type: Number, default: null },
      clicks: { type: Number, default: null },
      followers: { type: Number, default: null },
      profileVisits: { type: Number, default: null },
      videoViews: { type: Number, default: null },
    },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    collectedAt: { type: Date, required: true, default: Date.now },
    source: { type: String, enum: ['meta_api'], default: 'meta_api' },
    rawAvailabilityNotes: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'analytics_snapshots' }
);
analyticsSnapshotSchema.index({ workspaceId: 1, socialAccountId: 1, postId: 1, collectedAt: -1 });

// --- AI Generations ---
export interface IAIGeneration {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  userId: Types.ObjectId;
  workflow: AIWorkflowType;
  provider: AIProviderName;
  model: string;
  promptVersion: string;
  language: ContentLanguage;
  platform: 'facebook' | 'instagram' | 'both';
  inputPrompt: string;
  output: Record<string, unknown>;
  tokenUsage?: {
    promptTokens?: number | null;
    completionTokens?: number | null;
    totalTokens?: number | null;
  };
  latencyMs: number;
  isDevelopmentTemplate: boolean;
  createdAt: Date;
}

const aiGenerationSchema = new Schema<IAIGeneration>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    workflow: {
      type: String,
      enum: [
        'strategy',
        'content_plan',
        'caption',
        'hashtags',
        'creative',
        'analytics_insights',
        'engagement_reply',
      ],
      required: true,
    },
    provider: { type: String, enum: ['gemini', 'local-template'], required: true },
    model: { type: String, required: true },
    promptVersion: { type: String, required: true },
    language: { type: String, enum: ['en', 'hi', 'bn'], default: 'en' },
    platform: { type: String, enum: ['facebook', 'instagram', 'both'], default: 'both' },
    inputPrompt: { type: String, required: true },
    output: { type: Schema.Types.Mixed, required: true },
    tokenUsage: {
      promptTokens: { type: Number, default: null },
      completionTokens: { type: Number, default: null },
      totalTokens: { type: Number, default: null },
    },
    latencyMs: { type: Number, default: 0 },
    isDevelopmentTemplate: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'ai_generations' }
);
aiGenerationSchema.index({ workspaceId: 1, workflow: 1, createdAt: -1 });

// --- Reusable Hashtag Sets ---
export interface IHashtagSet {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  category?: string | null;
  hashtags: string[];
  createdByUserId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const hashtagSetSchema = new Schema<IHashtagSet>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, default: null, trim: true },
    hashtags: { type: [String], required: true, default: [] },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, collection: 'hashtag_sets' }
);
hashtagSetSchema.index({ workspaceId: 1, name: 1 });

// --- Worker Heartbeats (live liveness tracking for independent apps/worker) ---
export interface IWorkerHeartbeat {
  _id: Types.ObjectId;
  workerId: string;
  lastSeenAt: Date;
  pollIntervalMs: number;
  lastJobsProcessed: number;
  lastError?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const workerHeartbeatSchema = new Schema<IWorkerHeartbeat>(
  {
    workerId: { type: String, required: true, unique: true, trim: true },
    lastSeenAt: { type: Date, required: true, default: Date.now },
    pollIntervalMs: { type: Number, required: true, default: 5000 },
    lastJobsProcessed: { type: Number, default: 0 },
    lastError: { type: String, default: null },
  },
  { timestamps: true, collection: 'worker_heartbeats' }
);
workerHeartbeatSchema.index({ lastSeenAt: -1 });

export const MediaAsset: Model<IMediaAsset> =
  mongoose.models.MediaAsset ?? mongoose.model<IMediaAsset>('MediaAsset', mediaAssetSchema);
const existingPost = mongoose.models.Post as Model<IPost> | undefined;
if (
  existingPost &&
  (!existingPost.schema.path('audience') ||
    !existingPost.schema.path('gifUrl') ||
    !existingPost.schema.path('backgroundStyle'))
) {
  mongoose.deleteModel('Post');
}
export const Post: Model<IPost> =
  mongoose.models.Post ?? mongoose.model<IPost>('Post', postSchema);
export const PostTarget: Model<IPostTarget> =
  mongoose.models.PostTarget ?? mongoose.model<IPostTarget>('PostTarget', postTargetSchema);
export const PublishJob: Model<IPublishJob> =
  mongoose.models.PublishJob ?? mongoose.model<IPublishJob>('PublishJob', publishJobSchema);
export const Approval: Model<IApproval> =
  mongoose.models.Approval ?? mongoose.model<IApproval>('Approval', approvalSchema);
const existingSnapshot = mongoose.models.AnalyticsSnapshot as Model<IAnalyticsSnapshot> | undefined;
if (existingSnapshot && !existingSnapshot.schema.path('externalPostId')) {
  mongoose.deleteModel('AnalyticsSnapshot');
}
export const AnalyticsSnapshot: Model<IAnalyticsSnapshot> =
  mongoose.models.AnalyticsSnapshot ??
  mongoose.model<IAnalyticsSnapshot>('AnalyticsSnapshot', analyticsSnapshotSchema);
export const AIGeneration: Model<IAIGeneration> =
  mongoose.models.AIGeneration ??
  mongoose.model<IAIGeneration>('AIGeneration', aiGenerationSchema);
export const HashtagSet: Model<IHashtagSet> =
  mongoose.models.HashtagSet ?? mongoose.model<IHashtagSet>('HashtagSet', hashtagSetSchema);
export const WorkerHeartbeat: Model<IWorkerHeartbeat> =
  mongoose.models.WorkerHeartbeat ??
  mongoose.model<IWorkerHeartbeat>('WorkerHeartbeat', workerHeartbeatSchema);
