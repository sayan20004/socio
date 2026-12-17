import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

let envLoaded = false;

function findMonorepoEnvPath(): string | null {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const isRoot =
      fs.existsSync(path.join(dir, 'apps')) && fs.existsSync(path.join(dir, 'packages'));
    if (isRoot) {
      const envCandidate = path.join(dir, '.env');
      return fs.existsSync(envCandidate) ? envCandidate : null;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export function loadRootEnv(): void {
  if (envLoaded) return;
  envLoaded = true;
  if (process.env.NODE_ENV === 'test' && process.env.LOAD_ENV_IN_TEST !== '1') return;

  const envPath = findMonorepoEnvPath();
  if (!envPath) return;

  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
    return;
  }

  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!key || key in process.env) continue;
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default('PulseDeck'),

  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/social_ai'),
  MONGODB_DB_NAME: z.string().min(1).default('social_ai'),

  AUTH_SECRET: z.string().optional(),
  TOKEN_ENCRYPTION_KEY: z.string().optional(),
  MEDIA_SIGNING_SECRET: z.string().optional(),

  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(15000),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
  WORKER_LEASE_DURATION_MS: z.coerce.number().int().min(15000).default(120000),

  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  LOCAL_STORAGE_DIR: z.string().default('.data/uploads'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('auto'),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_PUBLIC_BASE_URL: z.string().optional(),

  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_GRAPH_API_VERSION: z.string().default('v21.0'),
  META_OAUTH_REDIRECT_URI: z.string().optional(),
  META_WEBHOOK_VERIFY_TOKEN: z.string().optional(),
  META_FB_SCOPES: z
    .string()
    .default('pages_show_list,pages_read_engagement,pages_manage_posts,read_insights'),
  META_IG_SCOPES: z
    .string()
    .default('instagram_basic,instagram_content_publish,instagram_manage_insights'),
  META_IG_CONFIG_ID: z.string().optional(),

  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GEMINI_IMAGE_MODEL: z.string().default('gemini-3.1-flash-image'),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(5000).max(120000).default(45000),
  ALLOW_AI_DEV_TEMPLATES: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),

  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  SENTRY_DSN: z.string().optional(),

  BILLING_PROVIDER: z.enum(['none', 'stripe', 'razorpay']).default('none'),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

function cleanEmpty(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function getEnv(forceReload = false): AppEnv {
  loadRootEnv();
  if (cachedEnv && !forceReload) return cachedEnv;

  const raw: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) {
    raw[k] = cleanEmpty(v);
  }

  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const formatted = parsed.error.flatten().fieldErrors;
    throw new Error(`Invalid environment configuration: ${JSON.stringify(formatted)}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}

export function isMetaConfigured(env: AppEnv = getEnv()): boolean {
  return Boolean(env.META_APP_ID && env.META_APP_SECRET);
}

export function isGeminiConfigured(env: AppEnv = getEnv()): boolean {
  return Boolean(env.GEMINI_API_KEY);
}

export function isS3Configured(env: AppEnv = getEnv()): boolean {
  return Boolean(
    env.STORAGE_PROVIDER === 's3' &&
      env.S3_BUCKET &&
      env.S3_ACCESS_KEY_ID &&
      env.S3_SECRET_ACCESS_KEY
  );
}

export function getMetaRedirectUri(env: AppEnv = getEnv()): string {
  return env.META_OAUTH_REDIRECT_URI ?? `${env.NEXT_PUBLIC_APP_URL}/api/social/meta/callback`;
}

export function getAuthSecret(env: AppEnv = getEnv()): string {
  if (env.AUTH_SECRET && env.AUTH_SECRET.length >= 16) {
    return env.AUTH_SECRET;
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET must be set to a strong secret (>= 16 chars) in production.');
  }
  // Ephemeral deterministic fallback for local dev/test only. Never used in production.
  return 'dev-only-insecure-auth-secret-change-in-production-32b';
}
