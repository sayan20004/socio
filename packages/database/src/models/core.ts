import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { MembershipStatus, WorkspaceRole } from '@social-ai/types';

// --- User ---
export interface IUser {
  _id: Types.ObjectId;
  email: string;
  name: string;
  passwordHash: string;
  avatarUrl?: string | null;
  activeWorkspaceId?: Types.ObjectId | null;
  resetTokenHash?: string | null;
  resetTokenExpiresAt?: Date | null;
  lastLoginAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    avatarUrl: { type: String, default: null },
    activeWorkspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', default: null },
    resetTokenHash: { type: String, select: false, default: null },
    resetTokenExpiresAt: { type: Date, select: false, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'users' }
);

// --- Workspace ---
export interface IWorkspace {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  ownerId: Types.ObjectId;
  timezone: string;
  industry?: string | null;
  website?: string | null;
  description?: string | null;
  requireApproval: boolean;
  dataRetentionDays: number;
  createdAt: Date;
  updatedAt: Date;
}

const workspaceSchema = new Schema<IWorkspace>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    timezone: { type: String, required: true, default: 'UTC' },
    industry: { type: String, default: null },
    website: { type: String, default: null },
    description: { type: String, default: null },
    requireApproval: { type: Boolean, default: false },
    dataRetentionDays: { type: Number, default: 365 },
  },
  { timestamps: true, collection: 'workspaces' }
);

// --- Membership ---
export interface IMembership {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  userId?: Types.ObjectId | null;
  invitedEmail?: string | null;
  invitedName?: string | null;
  role: WorkspaceRole;
  status: MembershipStatus;
  invitedByUserId?: Types.ObjectId | null;
  joinedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const membershipSchema = new Schema<IMembership>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    invitedEmail: { type: String, lowercase: true, trim: true, default: null },
    invitedName: { type: String, trim: true, default: null },
    role: {
      type: String,
      enum: ['owner', 'admin', 'editor', 'approver', 'viewer'],
      required: true,
      default: 'viewer',
    },
    status: {
      type: String,
      enum: ['active', 'invited', 'removed'],
      required: true,
      default: 'active',
    },
    invitedByUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    joinedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'memberships' }
);

membershipSchema.index(
  { workspaceId: 1, userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } }
);
membershipSchema.index({ workspaceId: 1, invitedEmail: 1 });

// --- Brand Profile ---
export interface IBrandProfile {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  brandName: string;
  businessDescription: string;
  targetAudience: string;
  writingTone: string;
  productsServices: string;
  goals: string[];
  prohibitedClaims: string[];
  stylePreferences: string;
  preferredLanguages: ('en' | 'hi' | 'bn')[];
  defaultCallToAction: string;
  sampleHashtags: string[];
  createdAt: Date;
  updatedAt: Date;
}

const brandProfileSchema = new Schema<IBrandProfile>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, unique: true },
    brandName: { type: String, default: '', trim: true },
    businessDescription: { type: String, default: '' },
    targetAudience: { type: String, default: '' },
    writingTone: { type: String, default: 'Friendly, clear, and trustworthy' },
    productsServices: { type: String, default: '' },
    goals: { type: [String], default: [] },
    prohibitedClaims: { type: [String], default: [] },
    stylePreferences: { type: String, default: '' },
    preferredLanguages: {
      type: [String],
      enum: ['en', 'hi', 'bn'],
      default: ['en'],
    },
    defaultCallToAction: { type: String, default: '' },
    sampleHashtags: { type: [String], default: [] },
  },
  { timestamps: true, collection: 'brand_profiles' }
);

// --- Audit Logs ---
export interface IAuditLog {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  actorUserId?: Types.ObjectId | null;
  actorEmail?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorEmail: { type: String, default: null },
    action: { type: String, required: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'audit_logs' }
);
auditLogSchema.index({ workspaceId: 1, createdAt: -1 });

// --- Notifications ---
export interface INotification {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  recipientId: Types.ObjectId;
  type: 'publish_success' | 'publish_failed' | 'token_expiring' | 'approval_requested' | 'approval_decided' | 'team_invite' | 'system';
  title: string;
  message: string;
  link?: string | null;
  readAt?: Date | null;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    recipientId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: {
      type: String,
      enum: [
        'publish_success',
        'publish_failed',
        'token_expiring',
        'approval_requested',
        'approval_decided',
        'team_invite',
        'system',
      ],
      required: true,
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    link: { type: String, default: null },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'notifications' }
);
notificationSchema.index({ workspaceId: 1, recipientId: 1, readAt: 1, createdAt: -1 });

// --- Usage Records ---
export interface IUsageRecord {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  period: string; // YYYY-MM
  metric: 'ai_generations' | 'ai_tokens' | 'ai_images' | 'posts_published' | 'storage_bytes';
  quantity: number;
  createdAt: Date;
  updatedAt: Date;
}

const usageRecordSchema = new Schema<IUsageRecord>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    period: { type: String, required: true },
    metric: {
      type: String,
      enum: ['ai_generations', 'ai_tokens', 'ai_images', 'posts_published', 'storage_bytes'],
      required: true,
    },
    quantity: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, collection: 'usage_records' }
);
usageRecordSchema.index({ workspaceId: 1, period: 1, metric: 1 }, { unique: true });

// --- Subscriptions (Phase 8 foundation) ---
export interface ISubscription {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  planCode: 'free_mvp' | 'starter' | 'growth' | 'agency';
  status: 'active' | 'trialing' | 'past_due' | 'cancelled';
  billingProvider: 'none' | 'stripe' | 'razorpay';
  externalCustomerId?: string | null;
  externalSubscriptionId?: string | null;
  currentPeriodEnd?: Date | null;
  limits: {
    maxSocialAccounts: number;
    maxMonthlyAiGenerations: number;
    maxTeamMembers: number;
    maxStorageBytes: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

const subscriptionSchema = new Schema<ISubscription>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, unique: true },
    planCode: {
      type: String,
      enum: ['free_mvp', 'starter', 'growth', 'agency'],
      default: 'free_mvp',
    },
    status: {
      type: String,
      enum: ['active', 'trialing', 'past_due', 'cancelled'],
      default: 'active',
    },
    billingProvider: {
      type: String,
      enum: ['none', 'stripe', 'razorpay'],
      default: 'none',
    },
    externalCustomerId: { type: String, default: null },
    externalSubscriptionId: { type: String, default: null },
    currentPeriodEnd: { type: Date, default: null },
    limits: {
      maxSocialAccounts: { type: Number, default: 5 },
      maxMonthlyAiGenerations: { type: Number, default: 250 },
      maxTeamMembers: { type: Number, default: 5 },
      maxStorageBytes: { type: Number, default: 1024 * 1024 * 1024 },
    },
  },
  { timestamps: true, collection: 'subscriptions' }
);

export const User: Model<IUser> =
  mongoose.models.User ?? mongoose.model<IUser>('User', userSchema);
export const Workspace: Model<IWorkspace> =
  mongoose.models.Workspace ?? mongoose.model<IWorkspace>('Workspace', workspaceSchema);
export const Membership: Model<IMembership> =
  mongoose.models.Membership ?? mongoose.model<IMembership>('Membership', membershipSchema);
export const BrandProfile: Model<IBrandProfile> =
  mongoose.models.BrandProfile ?? mongoose.model<IBrandProfile>('BrandProfile', brandProfileSchema);
export const AuditLog: Model<IAuditLog> =
  mongoose.models.AuditLog ?? mongoose.model<IAuditLog>('AuditLog', auditLogSchema);
export const Notification: Model<INotification> =
  mongoose.models.Notification ?? mongoose.model<INotification>('Notification', notificationSchema);
export const UsageRecord: Model<IUsageRecord> =
  mongoose.models.UsageRecord ?? mongoose.model<IUsageRecord>('UsageRecord', usageRecordSchema);
export const Subscription: Model<ISubscription> =
  mongoose.models.Subscription ?? mongoose.model<ISubscription>('Subscription', subscriptionSchema);
