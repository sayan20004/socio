import { connectToDatabase, disconnectDatabase, syncAllIndexes } from '@social-ai/database';
import { logger } from '@social-ai/config';

async function main() {
  await connectToDatabase();
  await syncAllIndexes();
  logger.info('Synced all MongoDB indexes successfully');
  await disconnectDatabase();
}

main().catch((err) => {
  logger.error('Failed to sync indexes', { err });
  process.exit(1);
});
