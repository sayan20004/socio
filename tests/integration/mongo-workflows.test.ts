import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptJson } from '@social-ai/config';
import { authorizeWorkspace, hashPassword } from '@social-ai/auth';
import {
  connectToDatabase,
  disconnectDatabase,
  Membership,
  Post,
  PostTarget,
  PublishJob,
  SocialAccount,
  syncAllIndexes,
  User,
  WebhookEvent,
  Workspace,
} from '@social-ai/database';
import { FACEBOOK_PAGE_CAPABILITIES } from '@social-ai/integrations';
import { claimPublishJob, processPublishJob } from '../../apps/worker/src/publishing/processor';
import { runRecoverySweep } from '../../apps/worker/src/recovery/sweeper';

const TEST_MONGO_URI = process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/social_ai_test';

let mongoAvailable = false;

beforeAll(async () => {
  try {
    await connectToDatabase(TEST_MONGO_URI);
    await syncAllIndexes();
    mongoAvailable = true;
  } catch (err) {
    if (process.env.REQUIRE_MONGO_TESTS === '1') {
      throw err;
    }
    console.warn(`[mongo-workflows.test] MongoDB unavailable at ${TEST_MONGO_URI}; skipping live DB assertions.`);
    mongoAvailable = false;
  }
});

afterAll(async () => {
  if (mongoAvailable) {
    await Promise.all([
      User.deleteMany({}),
      Workspace.deleteMany({}),
      Membership.deleteMany({}),
      SocialAccount.deleteMany({}),
      Post.deleteMany({}),
      PostTarget.deleteMany({}),
      PublishJob.deleteMany({}),
      WebhookEvent.deleteMany({}),
    ]);
  }
  await disconnectDatabase();
});

beforeEach(async () => {
  if (!mongoAvailable) return;
  await Promise.all([
    User.deleteMany({}),
    Workspace.deleteMany({}),
    Membership.deleteMany({}),
    SocialAccount.deleteMany({}),
    Post.deleteMany({}),
    PostTarget.deleteMany({}),
    PublishJob.deleteMany({}),
    WebhookEvent.deleteMany({}),
  ]);
  vi.restoreAllMocks();
});

async function seedWorkspaceAndAccount(name: string) {
  const user = await User.create({
    name,
    email: `${name.toLowerCase()}@example.com`,
    passwordHash: await hashPassword('Password123!'),
  });
  const workspace = await Workspace.create({
    name: `${name} Workspace`,
    slug: `${name.toLowerCase()}-${Math.random().toString(36).slice(2, 6)}`,
    ownerId: user._id,
    timezone: 'Asia/Kolkata',
  });
  await Membership.create({
    workspaceId: workspace._id,
    userId: user._id,
    role: 'owner',
    status: 'active',
    joinedAt: new Date(),
  });
  const account = await SocialAccount.create({
    workspaceId: workspace._id,
    provider: 'facebook',
    providerAccountId: `page_${name}`,
    accountName: `${name} Page`,
    encryptedCredentials: encryptJson({
      accessToken: 'EAATestPageToken123456',
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    }),
    scopes: ['pages_manage_posts'],
    capabilities: FACEBOOK_PAGE_CAPABILITIES,
    status: 'connected',
  });
  return { user, workspace, account };
}

describe('MongoDB Integration: Tenant Isolation, Duplicate Prevention & Worker', () => {
  it('enforces tenant isolation across workspaces', async () => {
    if (!mongoAvailable) return;
    const a = await seedWorkspaceAndAccount('Alpha');
    const b = await seedWorkspaceAndAccount('Beta');

    await expect(
      authorizeWorkspace({ user: a.user, workspaceId: b.workspace._id.toString() })
    ).rejects.toThrow(/access/i);

    const ok = await authorizeWorkspace({ user: a.user, workspaceId: a.workspace._id.toString() });
    expect(ok.workspace._id.toString()).toBe(a.workspace._id.toString());
  });

  it('prevents duplicate memberships, webhook events, and publish jobs', async () => {
    if (!mongoAvailable) return;
    const { user, workspace, account } = await seedWorkspaceAndAccount('Dup');

    await expect(
      Membership.create({
        workspaceId: workspace._id,
        userId: user._id,
        role: 'editor',
        status: 'active',
      })
    ).rejects.toThrow();

    await WebhookEvent.create({
      provider: 'meta',
      eventKey: 'evt-unique-1',
      signatureVerified: true,
      payload: { test: true },
    });
    await expect(
      WebhookEvent.create({
        provider: 'meta',
        eventKey: 'evt-unique-1',
        signatureVerified: true,
        payload: { test: true },
      })
    ).rejects.toThrow();

    const post = await Post.create({
      workspaceId: workspace._id,
      authorUserId: user._id,
      caption: 'Hello',
    });
    const target = await PostTarget.create({
      workspaceId: workspace._id,
      postId: post._id,
      socialAccountId: account._id,
      provider: 'facebook',
      status: 'scheduled',
      revision: 1,
    });

    await PublishJob.create({
      workspaceId: workspace._id,
      postId: post._id,
      postTargetId: target._id,
      socialAccountId: account._id,
      idempotencyKey: `${target._id.toString()}:rev1`,
      revision: 1,
      plannedAt: new Date(),
      status: 'queued',
    });
    await expect(
      PublishJob.create({
        workspaceId: workspace._id,
        postId: post._id,
        postTargetId: target._id,
        socialAccountId: account._id,
        idempotencyKey: `${target._id.toString()}:rev1`,
        revision: 1,
        plannedAt: new Date(),
        status: 'queued',
      })
    ).rejects.toThrow();
  });

  it('atomically claims jobs once across concurrent workers and publishes cleanly', async () => {
    if (!mongoAvailable) return;
    const { user, workspace, account } = await seedWorkspaceAndAccount('Worker');
    const post = await Post.create({
      workspaceId: workspace._id,
      authorUserId: user._id,
      caption: 'Real worker publish test',
    });
    const target = await PostTarget.create({
      workspaceId: workspace._id,
      postId: post._id,
      socialAccountId: account._id,
      provider: 'facebook',
      status: 'scheduled',
      scheduledAt: new Date(Date.now() - 1000),
      revision: 1,
    });
    const job = await PublishJob.create({
      workspaceId: workspace._id,
      postId: post._id,
      postTargetId: target._id,
      socialAccountId: account._id,
      idempotencyKey: `${target._id.toString()}:rev1`,
      revision: 1,
      plannedAt: new Date(Date.now() - 1000),
      status: 'queued',
    });

    // Two concurrent claims: exactly one succeeds!
    const [c1, c2] = await Promise.all([
      claimPublishJob(job._id.toString(), 'w-1'),
      claimPublishJob(job._id.toString(), 'w-2'),
    ]);
    expect([c1, c2].filter(Boolean)).toHaveLength(1);

    // Reset job and test full publish flow with mocked Meta Graph API response
    await PublishJob.updateOne(
      { _id: job._id },
      { $set: { status: 'queued', leaseOwner: null, leaseExpiresAt: null, attemptCount: 0 } }
    );

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ id: 'fb_post_998877' }),
      })
    );

    const res = await processPublishJob(job._id.toString(), 'w-1');
    expect(res.outcome).toBe('published');
    expect(res.providerPostId).toBe('fb_post_998877');

    const freshTarget = await PostTarget.findById(target._id).lean();
    expect(freshTarget?.status).toBe('published');
    expect(freshTarget?.providerPostId).toBe('fb_post_998877');
  });

  it('skips cancelled targets, retries rate-limits, and flags expired leases for reconciliation', async () => {
    if (!mongoAvailable) return;
    const { user, workspace, account } = await seedWorkspaceAndAccount('Retry');
    const post = await Post.create({
      workspaceId: workspace._id,
      authorUserId: user._id,
      caption: 'Cancel & retry test',
    });

    // 1. Cancelled target must never call fetch
    const cancelledTarget = await PostTarget.create({
      workspaceId: workspace._id,
      postId: post._id,
      socialAccountId: account._id,
      provider: 'facebook',
      status: 'cancelled',
      revision: 2,
    });
    const cancelledJob = await PublishJob.create({
      workspaceId: workspace._id,
      postId: post._id,
      postTargetId: cancelledTarget._id,
      socialAccountId: account._id,
      idempotencyKey: `${cancelledTarget._id.toString()}:rev1`,
      revision: 1,
      plannedAt: new Date(Date.now() - 1000),
      status: 'queued',
    });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const cancelRes = await processPublishJob(cancelledJob._id.toString(), 'w-1');
    expect(cancelRes.outcome).toBe('skipped_stale_or_cancelled');
    expect(fetchSpy).not.toHaveBeenCalled();

    // 2. Rate-limit error schedules retry with backoff
    const acc2 = await SocialAccount.create({
      workspaceId: workspace._id,
      provider: 'facebook',
      providerAccountId: 'page_retry_2',
      accountName: 'Retry Page 2',
      encryptedCredentials: encryptJson({
        accessToken: 'EAATest2',
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86400_000).toISOString(),
      }),
      scopes: ['pages_manage_posts'],
      capabilities: FACEBOOK_PAGE_CAPABILITIES,
      status: 'connected',
    });
    const rlTarget = await PostTarget.create({
      workspaceId: workspace._id,
      postId: post._id,
      socialAccountId: acc2._id,
      provider: 'facebook',
      status: 'scheduled',
      revision: 1,
    });
    const rlJob = await PublishJob.create({
      workspaceId: workspace._id,
      postId: post._id,
      postTargetId: rlTarget._id,
      socialAccountId: acc2._id,
      idempotencyKey: `${rlTarget._id.toString()}:rev1`,
      revision: 1,
      plannedAt: new Date(Date.now() - 1000),
      status: 'queued',
      maxAttempts: 3,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: async () => JSON.stringify({ error: { code: 17, message: 'User request limit reached' } }),
      })
    );
    const rlRes = await processPublishJob(rlJob._id.toString(), 'w-1');
    expect(rlRes.outcome).toBe('retry_scheduled');

    // 3. Expired publishing lease moves to needs_reconciliation (no blind duplicate!)
    await PublishJob.updateOne(
      { _id: rlJob._id },
      { $set: { status: 'publishing', leaseExpiresAt: new Date(Date.now() - 5000) } }
    );
    const sweep = await runRecoverySweep('w-sweeper');
    expect(sweep.staleLeasesFlagged).toBe(1);
    const afterSweep = await PublishJob.findById(rlJob._id).lean();
    expect(afterSweep?.status).toBe('needs_reconciliation');
  });
});
