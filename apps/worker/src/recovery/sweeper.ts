import { logger } from '@social-ai/config';
import {
  notifyWorkspaceRoles,
  PostTarget,
  PublishJob,
  recomputePostOverallStatus,
} from '@social-ai/database';
import { processPublishJob } from '../publishing/processor';

/**
 * Durable recovery sweeper:
 * 1) Finds expired `publishing` leases and moves them to `needs_reconciliation` (never blindly double-posts!).
 * 2) Picks up due jobs stuck in `pending_enqueue`, `queued`, or `retry_scheduled`.
 */
export async function runRecoverySweep(workerId: string, batchSize = 20): Promise<{
  staleLeasesFlagged: number;
  jobsProcessed: number;
}> {
  const now = new Date();

  // 1) Detect expired publishing leases (worker crashed mid-dispatch)
  const stuckJobs = await PublishJob.find({
    status: 'publishing',
    leaseExpiresAt: { $lt: now },
  }).limit(batchSize);

  let staleLeasesFlagged = 0;
  for (const job of stuckJobs) {
    const updated = await PublishJob.findOneAndUpdate(
      { _id: job._id, status: 'publishing', leaseExpiresAt: { $lt: now } },
      {
        $set: {
          status: 'needs_reconciliation',
          leaseOwner: null,
          leaseExpiresAt: null,
          completedAt: now,
          errorClass: 'ambiguous_timeout',
          lastError: {
            code: 'WORKER_LEASE_EXPIRED',
            classification: 'ambiguous_timeout',
            message:
              'Worker lease expired during publishing. Verify on Facebook/Instagram before retrying to avoid duplicate posts.',
            retryable: false,
            ambiguous: true,
          },
        },
      }
    );

    if (updated) {
      await PostTarget.updateOne(
        { _id: job.postTargetId, revision: job.revision },
        {
          $set: {
            status: 'needs_reconciliation',
            normalizedError: {
              code: 'WORKER_LEASE_EXPIRED',
              classification: 'ambiguous_timeout',
              message:
                'Worker lease expired during publishing. Verify on platform before retrying.',
              retryable: false,
              ambiguous: true,
            },
          },
        }
      );
      await recomputePostOverallStatus(job.postId);
      await notifyWorkspaceRoles({
        workspaceId: job.workspaceId,
        roles: ['owner', 'admin', 'editor'],
        type: 'publish_failed',
        title: 'Publishing job needs reconciliation',
        message: 'A worker timed out during dispatch. Review the queue before retrying.',
        link: '/queue',
      });
      staleLeasesFlagged += 1;
    }
  }

  // 2) Process due jobs directly from the durable MongoDB queue
  const dueJobs = await PublishJob.find({
    $or: [
      { status: { $in: ['pending_enqueue', 'queued'] }, plannedAt: { $lte: now } },
      { status: 'retry_scheduled', nextAttemptAt: { $lte: now } },
    ],
  })
    .sort({ plannedAt: 1 })
    .limit(batchSize)
    .lean();

  let jobsProcessed = 0;
  for (const job of dueJobs) {
    try {
      const res = await processPublishJob(job._id.toString(), workerId);
      if (res.outcome !== 'already_claimed') jobsProcessed += 1;
    } catch (err) {
      logger.error('Recovery sweep failed processing job', {
        publishJobId: job._id.toString(),
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { staleLeasesFlagged, jobsProcessed };
}
