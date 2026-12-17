import {
  getEnv,
  getMetaRedirectUri,
  isGeminiConfigured,
  isMetaConfigured,
  isS3Configured,
} from '@social-ai/config';
import { connectToDatabase, getDatabaseHealth } from '@social-ai/database';
import type { SystemHealthStatus } from '@social-ai/types';

export async function getSystemHealthStatus(): Promise<SystemHealthStatus> {
  const env = getEnv();
  try {
    await connectToDatabase();
  } catch {
    // Reported below via getDatabaseHealth()
  }

  const database = getDatabaseHealth();
  const queue = {
    mode: 'mongodb' as const,
    status: database.connected
      ? 'MongoDB durable job queue active (run worker via npm run dev:worker).'
      : 'MongoDB disconnected; job queue unavailable.',
  };

  return {
    database,
    queue,
    meta: {
      configured: isMetaConfigured(env),
      graphApiVersion: env.META_GRAPH_API_VERSION,
      webhookConfigured: Boolean(env.META_WEBHOOK_VERIFY_TOKEN && env.META_APP_SECRET),
      redirectUri: getMetaRedirectUri(env),
    },
    ai: {
      provider: 'gemini',
      geminiConfigured: isGeminiConfigured(env),
      liveAvailable: isGeminiConfigured(env),
      devTemplatesAllowed: env.ALLOW_AI_DEV_TEMPLATES,
    },
    storage: {
      provider: env.STORAGE_PROVIDER,
      configured: env.STORAGE_PROVIDER === 'local' ? true : isS3Configured(env),
      publicUrlRequiredForMeta: env.STORAGE_PROVIDER === 'local',
    },
  };
}
