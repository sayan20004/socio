import { z } from 'zod';

export const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'Must be a valid 24-character hex identifier.');

export const timezoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((tz) => {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Invalid IANA timezone.');

export const workspaceRoleSchema = z.enum(['owner', 'admin', 'editor', 'approver', 'viewer']);
export const socialProviderSchema = z.enum(['facebook', 'instagram']);
export const contentLanguageSchema = z.enum(['en', 'hi', 'bn']);
export const aiWorkflowSchema = z.enum([
  'strategy',
  'content_plan',
  'caption',
  'hashtags',
  'creative',
  'analytics_insights',
  'engagement_reply',
]);

// --- Auth ---
export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(100),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password is too long.'),
  workspaceName: z.string().trim().min(2).max(80).optional(),
  timezone: timezoneSchema.optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
});

// --- Workspaces ---
export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(80),
  timezone: timezoneSchema.default('UTC'),
  industry: z.string().trim().max(80).optional(),
  website: z.string().trim().url().or(z.literal('')).optional(),
  description: z.string().trim().max(500).optional(),
  requireApproval: z.boolean().default(false),
});

export const updateWorkspaceSchema = createWorkspaceSchema.partial();

export const switchWorkspaceSchema = z.object({
  workspaceId: objectIdSchema,
});

// --- Brand Profile ---
export const brandProfileSchema = z.object({
  brandName: z.string().trim().min(1).max(100).default(''),
  businessDescription: z.string().trim().max(2000).default(''),
  targetAudience: z.string().trim().max(1000).default(''),
  writingTone: z.string().trim().max(200).default('Friendly, clear, and trustworthy'),
  productsServices: z.string().trim().max(2000).default(''),
  goals: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  prohibitedClaims: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  stylePreferences: z.string().trim().max(1000).default(''),
  preferredLanguages: z.array(contentLanguageSchema).min(1).max(3).default(['en']),
  defaultCallToAction: z.string().trim().max(200).default(''),
  sampleHashtags: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
});

// --- Social ---
export const initiateSocialConnectionSchema = z.object({
  provider: z.enum(['meta', 'facebook', 'instagram']).default('meta'),
  returnTo: z.string().max(200).optional(),
});

export const connectMetaTokenSchema = z.object({
  accessToken: z.string().trim().min(20, 'Paste a valid Meta access token.'),
  provider: z.enum(['meta', 'facebook', 'instagram']).default('instagram'),
});

// --- Posts & Targets ---
export const postFormatSchema = z.enum(['image', 'video', 'carousel', 'reel', 'text_only']);

export const postAudienceSchema = z
  .object({
    type: z.enum(['public', 'restricted']).default('public'),
    countries: z
      .array(
        z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{2}$/, 'Use ISO 2-letter country codes (e.g. IN, US).')
      )
      .max(25)
      .default([]),
  })
  .superRefine((val, ctx) => {
    if (val.type === 'restricted' && val.countries.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['countries'],
        message: 'Select at least one country for a restricted audience.',
      });
    }
  });

export const gifUrlSchema = z
  .string()
  .trim()
  .url('Enter a valid GIF URL starting with https://')
  .max(2000)
  .refine(
    (u) => u.startsWith('https://') || u.startsWith('http://'),
    'GIF URL must use http:// or https://'
  );

export const targetInputSchema = z.object({
  socialAccountId: objectIdSchema,
  captionOverride: z.string().max(63206).optional().nullable(),
  hashtagsOverride: z.array(z.string().trim().min(1).max(60)).max(30).optional().nullable(),
  mediaAssetIdsOverride: z.array(objectIdSchema).max(10).optional().nullable(),
  format: postFormatSchema.optional(),
  scheduledAt: z.string().datetime({ offset: true }).optional().nullable(),
  timezone: timezoneSchema.optional(),
});

export const createPostSchema = z.object({
  title: z.string().trim().max(140).optional(),
  caption: z.string().max(63206).default(''),
  hashtags: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  mediaAssetIds: z.array(objectIdSchema).max(10).default([]),
  gifUrl: gifUrlSchema.optional().nullable(),
  backgroundStyle: z.string().trim().max(40).optional().nullable(),
  audience: postAudienceSchema.optional(),
  campaign: z.string().trim().max(120).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  format: postFormatSchema.optional(),
  targets: z.array(targetInputSchema).max(25).default([]),
});

export const updatePostSchema = createPostSchema.partial();

export const schedulePostSchema = z.object({
  scheduledAt: z.string().datetime({ offset: true }),
  timezone: timezoneSchema.optional(),
  targetIds: z.array(objectIdSchema).optional(),
});

export const rescheduleTargetSchema = z.object({
  scheduledAt: z.string().datetime({ offset: true }),
  timezone: timezoneSchema.optional(),
});

export const postActionTargetsSchema = z.object({
  targetIds: z.array(objectIdSchema).optional(),
});

// --- Team & Approvals ---
export const inviteMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  name: z.string().trim().min(1).max(100).optional(),
  role: z.enum(['admin', 'editor', 'approver', 'viewer']),
});

export const updateMemberSchema = z.object({
  role: z.enum(['admin', 'editor', 'approver', 'viewer']).optional(),
  status: z.enum(['active', 'removed']).optional(),
});

export const approvalDecisionSchema = z.object({
  postId: objectIdSchema,
  decision: z.enum(['approved', 'revision_requested', 'rejected']),
  notes: z.string().trim().max(1000).optional(),
});

// --- Media ---
export const updateMediaSchema = z.object({
  folder: z.string().trim().min(1).max(80).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  altText: z.string().trim().max(300).optional(),
});

// --- AI Studio ---
export const imageAspectRatioSchema = z.enum(['1:1', '4:5', '16:9', '9:16']).default('1:1');

export const aiGenerateRequestSchema = z.object({
  workflow: aiWorkflowSchema,
  prompt: z.string().trim().min(3, 'Describe what you want to create.').max(4000),
  platform: z.enum(['facebook', 'instagram', 'both']).default('both'),
  language: contentLanguageSchema.default('en'),
  tone: z.string().trim().max(200).optional(),
  count: z.number().int().min(1).max(14).default(3),
  provider: z.enum(['gemini']).optional(),
  allowDevTemplate: z.boolean().default(false),
  generateImage: z.boolean().default(false),
  imagePrompt: z.string().trim().max(2000).optional(),
  aspectRatio: imageAspectRatioSchema.optional(),
  campaignGoal: z.string().trim().max(500).optional(),
  calendarDays: z.number().int().min(3).max(30).default(7),
  existingComment: z.string().trim().max(1500).optional(),
});

export const aiImageRequestSchema = z.object({
  action: z.enum(['draft_prompt', 'generate']).default('generate'),
  topic: z.string().trim().min(3, 'Describe the topic or image you want.').max(2000),
  imagePrompt: z.string().trim().max(2000).optional(),
  platform: z.enum(['facebook', 'instagram', 'both']).default('both'),
  aspectRatio: imageAspectRatioSchema.optional(),
  tone: z.string().trim().max(200).optional(),
});

export const createHashtagSetSchema = z.object({
  name: z.string().trim().min(2).max(80),
  category: z.string().trim().max(60).optional(),
  hashtags: z.array(z.string().trim().min(1).max(60)).min(1).max(30),
});

// --- Analytics ---
export const analyticsQuerySchema = z.object({
  rangeDays: z.coerce.number().int().min(1).max(365).default(30),
  socialAccountId: objectIdSchema.optional(),
});

export const analyticsSyncSchema = z.object({
  socialAccountId: objectIdSchema.optional(),
});

// --- Social Inbox ---
export const inboxSyncSchema = z.object({
  socialAccountId: objectIdSchema.optional(),
});

export const inboxReplySchema = z.object({
  message: z.string().trim().min(1, 'Reply cannot be empty.').max(2000),
});

export const inboxUpdateSchema = z.object({
  status: z.enum(['open', 'pending', 'resolved']),
});

// --- Allowed MIME & size constraints ---
export const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);

export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VIDEO_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB

export function normalizeHashtag(raw: string): string {
  const cleaned = raw.trim().replace(/^#+/, '').replace(/\s+/g, '');
  return cleaned ? `#${cleaned}` : '';
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}
