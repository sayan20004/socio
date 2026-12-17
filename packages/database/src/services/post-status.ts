import type { PostOverallStatus, TargetStatus } from '@social-ai/types';
import type { Types } from 'mongoose';
import { Post, PostTarget } from '../models/content';

export function computeOverallPostStatus(targetStatuses: TargetStatus[]): PostOverallStatus {
  if (targetStatuses.length === 0) return 'draft';

  const set = new Set(targetStatuses);
  if (set.size === 1) {
    const only = targetStatuses[0]!;
    return only;
  }

  if (set.has('publishing')) return 'publishing';
  if (set.has('needs_reconciliation')) return 'needs_reconciliation';
  if (set.has('published') && (set.has('failed') || set.has('cancelled') || set.has('scheduled'))) {
    return 'partial_success';
  }
  if (set.has('scheduled')) return 'scheduled';
  if (set.has('pending_approval')) return 'pending_approval';
  if (set.has('failed')) return 'failed';
  if (set.has('cancelled')) return 'cancelled';
  return 'draft';
}

export async function recomputePostOverallStatus(
  postId: Types.ObjectId | string
): Promise<PostOverallStatus> {
  const targets = await PostTarget.find({ postId }, { status: 1 }).lean();
  const status = computeOverallPostStatus(targets.map((t) => t.status));
  await Post.updateOne({ _id: postId }, { $set: { overallStatus: status } });
  return status;
}
