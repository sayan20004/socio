import {
  getEnv,
  getMetaRedirectUri,
  isGeminiConfigured,
  isMetaConfigured,
  isS3Configured,
} from '@social-ai/config';
import { connectToDatabase, getDatabaseHealth, WorkerHeartbeat } from '@social-ai/database';
import type { SystemHealthStatus } from '@social-ai/types';

export interface WorkerHeartbeatStatus {
  online: boolean;
  lastSeenAt: string | null;
}

export async function getWorkerHeartbeatStatus(
  fallbackPollIntervalMs = getEnv().WORKER_POLL_INTERVAL_MS
): Promise<WorkerHeartbeatStatus> {
  try {
    const latest = await WorkerHeartbeat.findOne({})
      .sort({ lastSeenAt: -1 })
      .lean();
    if (!latest?.lastSeenAt) {
      return { online: false, lastSeenAt: null };
    }
    const maxAgeMs = Math.max((latest.pollIntervalMs || fallbackPollIntervalMs) * 3, 45_000);
    const online = Date.now() - new Date(latest.lastSeenAt).getTime() <= maxAgeMs;
    return {
      online,
      lastSeenAt: new Date(latest.lastSeenAt).toISOString(),
    };
  } catch {
    return { online: false, lastSeenAt: null };
  }
}

export async function getSystemHealthStatus(): Promise<SystemHealthStatus> {
  const env = getEnv();
  try {
    await connectToDatabase();
  } catch {
    // Reported below via getDatabaseHealth()
  }

  const database = getDatabaseHealth();
  const worker = database.connected
    ? await getWorkerHeartbeatStatus(env.WORKER_POLL_INTERVAL_MS)
    : { online: false, lastSeenAt: null };
  const queue = {
    mode: 'mongodb' as const,
    workerOnline: worker.online,
    workerLastSeenAt: worker.lastSeenAt,
    status: !database.connected
      ? 'MongoDB disconnected; job queue unavailable.'
      : worker.online
        ? 'Worker online — MongoDB durable job queue active.'
        : 'Worker offline — start apps/worker via npm run dev:worker (or restart npm run dev).',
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
