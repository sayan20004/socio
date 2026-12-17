import os from 'node:os';
import { getEnv, logger } from '@social-ai/config';
import { connectToDatabase, disconnectDatabase } from '@social-ai/database';
import { checkExpiringTokens } from './notifications/checker';
import { runRecoverySweep } from './recovery/sweeper';

async function main() {
  const env = getEnv();
  const workerId = `${os.hostname()}-${process.pid}`;

  logger.info('Starting PulseDeck persistent worker (MongoDB durable queue)', {
    workerId,
    pollIntervalMs: env.WORKER_POLL_INTERVAL_MS,
  });

  await connectToDatabase();
  logger.info('Worker connected to MongoDB');

  let running = true;
  let sweeping = false;

  const sweep = async () => {
    if (!running || sweeping) return;
    sweeping = true;
    try {
      const result = await runRecoverySweep(workerId);
      if (result.jobsProcessed > 0 || result.staleLeasesFlagged > 0) {
        logger.info('Job sweep completed', { ...result });
      }
    } catch (err) {
      logger.error('Job sweep error', {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      sweeping = false;
    }
  };

  // Initial sweep + periodic durable MongoDB polling
  await sweep();
  const pollTimer = setInterval(sweep, env.WORKER_POLL_INTERVAL_MS);

  // Hourly token expiration check
  const tokenCheckTimer = setInterval(() => {
    checkExpiringTokens().catch((err) => {
      logger.error('Token expiration check failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, 60 * 60 * 1000);

  const shutdown = async (signal: string) => {
    logger.info('Shutting down worker gracefully', { signal });
    running = false;
    clearInterval(pollTimer);
    clearInterval(tokenCheckTimer);
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error('Fatal worker startup error', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
