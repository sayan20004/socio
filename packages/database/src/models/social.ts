import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type {
  EncryptedPayload,
  PlatformCapabilities,
  SocialAccountStatus,
  SocialProvider,
} from '@social-ai/types';

// --- Social Accounts ---
export interface ISocialAccount {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  provider: SocialProvider;
  providerAccountId: string;
  linkedPageId?: string | null;
  accountName: string;
  username?: string | null;
  avatarUrl?: string | null;
  accountType?: string | null; // e.g., page, business, creator
  encryptedCredentials?: EncryptedPayload;
  scopes: string[];
  capabilities: PlatformCapabilities;
  tokenExpiresAt?: Date | null;
  status: SocialAccountStatus;
  lastHealthCheckAt?: Date | null;
  lastError?: string | null;
  connectedByUserId?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const encryptedPayloadSchema = new Schema<EncryptedPayload>(
  {
    version: { type: Number, required: true, default: 1 },
    iv: { type: String, required: true },
    authTag: { type: String, required: true },
    ciphertext: { type: String, required: true },
  },
  { _id: false }
);

const socialAccountSchema = new Schema<ISocialAccount>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    provider: { type: String, enum: ['facebook', 'instagram'], required: true },
    providerAccountId: { type: String, required: true },
    linkedPageId: { type: String, default: null },
    accountName: { type: String, required: true, trim: true },
    username: { type: String, default: null },
    avatarUrl: { type: String, default: null },
    accountType: { type: String, default: null },
    encryptedCredentials: { type: encryptedPayloadSchema, select: false, required: false },
    scopes: { type: [String], default: [] },
    capabilities: { type: Schema.Types.Mixed, required: true },
    tokenExpiresAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ['connected', 'expiring_soon', 'expired', 'revoked', 'disconnected', 'error'],
      default: 'connected',
    },
    lastHealthCheckAt: { type: Date, default: null },
    lastError: { type: String, default: null },
    connectedByUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'social_accounts' }
);

socialAccountSchema.index({ workspaceId: 1, provider: 1, providerAccountId: 1 }, { unique: true });

// --- OAuth State (CSRF protection, single-use TTL) ---
export interface IOAuthState {
  _id: Types.ObjectId;
  stateHash: string;
  workspaceId: Types.ObjectId;
  userId: Types.ObjectId;
  provider: 'meta' | 'facebook' | 'instagram';
  returnTo: string;
  consumedAt?: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

const oauthStateSchema = new Schema<IOAuthState>(
  {
    stateHash: { type: String, required: true, unique: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    provider: { type: String, enum: ['meta', 'facebook', 'instagram'], required: true },
    returnTo: { type: String, default: '/accounts' },
    consumedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'oauth_states' }
);

oauthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// --- Webhook Events ---
export interface IWebhookEvent {
  _id: Types.ObjectId;
  provider: string;
  eventKey: string;
  objectType?: string | null;
  signatureVerified: boolean;
  payload: Record<string, unknown>;
  processingStatus: 'received' | 'processed' | 'ignored' | 'failed';
  errorMessage?: string | null;
  processedAt?: Date | null;
  createdAt: Date;
}

const webhookEventSchema = new Schema<IWebhookEvent>(
  {
    provider: { type: String, required: true },
    eventKey: { type: String, required: true },
    objectType: { type: String, default: null },
    signatureVerified: { type: Boolean, required: true, default: false },
    payload: { type: Schema.Types.Mixed, required: true },
    processingStatus: {
      type: String,
      enum: ['received', 'processed', 'ignored', 'failed'],
      default: 'received',
    },
    errorMessage: { type: String, default: null },
    processedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'webhook_events' }
);

webhookEventSchema.index({ provider: 1, eventKey: 1 }, { unique: true });

// --- Conversations (Social Inbox comments & DMs) ---
export interface IConversationMessage {
  externalId: string;
  authorName: string;
  authorUsername?: string | null;
  text: string;
  isReply: boolean;
  fromAccount: boolean;
  timestamp: Date;
}

export interface IConversation {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  socialAccountId: Types.ObjectId;
  provider: SocialProvider;
  externalThreadId: string;
  externalPostId?: string | null;
  postCaption?: string | null;
  postPermalink?: string | null;
  postMediaUrl?: string | null;
  postThumbnailUrl?: string | null;
  postMediaType?: string | null;
  postLikeCount?: number | null;
  postCommentsCount?: number | null;
  postPublishedAt?: Date | null;
  channel: 'comment' | 'dm';
  participantName?: string | null;
  participantUsername?: string | null;
  lastMessagePreview?: string | null;
  messages?: IConversationMessage[];
  sentiment?: 'positive' | 'neutral' | 'negative' | 'unknown';
  status: 'open' | 'pending' | 'resolved';
  assigneeUserId?: Types.ObjectId | null;
  lastMessageAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const conversationMessageSchema = new Schema<IConversationMessage>(
  {
    externalId: { type: String, required: true },
    authorName: { type: String, required: true },
    authorUsername: { type: String, default: null },
    text: { type: String, required: true },
    isReply: { type: Boolean, default: false },
    fromAccount: { type: Boolean, default: false },
    timestamp: { type: Date, required: true },
  },
  { _id: false }
);

const conversationSchema = new Schema<IConversation>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    socialAccountId: { type: Schema.Types.ObjectId, ref: 'SocialAccount', required: true },
    provider: { type: String, enum: ['facebook', 'instagram'], required: true },
    externalThreadId: { type: String, required: true },
    externalPostId: { type: String, default: null },
    postCaption: { type: String, default: null },
    postPermalink: { type: String, default: null },
    postMediaUrl: { type: String, default: null },
    postThumbnailUrl: { type: String, default: null },
    postMediaType: { type: String, default: null },
    postLikeCount: { type: Number, default: null },
    postCommentsCount: { type: Number, default: null },
    postPublishedAt: { type: Date, default: null },
    channel: { type: String, enum: ['comment', 'dm'], required: true },
    participantName: { type: String, default: null },
    participantUsername: { type: String, default: null },
    lastMessagePreview: { type: String, default: null },
    messages: { type: [conversationMessageSchema], default: [] },
    sentiment: {
      type: String,
      enum: ['positive', 'neutral', 'negative', 'unknown'],
      default: 'unknown',
    },
    status: { type: String, enum: ['open', 'pending', 'resolved'], default: 'open' },
    assigneeUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    lastMessageAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'conversations' }
);

conversationSchema.index({ workspaceId: 1, socialAccountId: 1, updatedAt: -1 });
conversationSchema.index({ socialAccountId: 1, externalThreadId: 1 }, { unique: true });

export const SocialAccount: Model<ISocialAccount> =
  mongoose.models.SocialAccount ??
  mongoose.model<ISocialAccount>('SocialAccount', socialAccountSchema);
export const OAuthState: Model<IOAuthState> =
  mongoose.models.OAuthState ?? mongoose.model<IOAuthState>('OAuthState', oauthStateSchema);
export const WebhookEvent: Model<IWebhookEvent> =
  mongoose.models.WebhookEvent ??
  mongoose.model<IWebhookEvent>('WebhookEvent', webhookEventSchema);
const existingConversation = mongoose.models.Conversation as Model<IConversation> | undefined;
if (
  existingConversation &&
  (!existingConversation.schema.path('postMediaUrl') ||
    !existingConversation.schema.path('postPublishedAt'))
) {
  mongoose.deleteModel('Conversation');
}
export const Conversation: Model<IConversation> =
  mongoose.models.Conversation ??
  mongoose.model<IConversation>('Conversation', conversationSchema);
