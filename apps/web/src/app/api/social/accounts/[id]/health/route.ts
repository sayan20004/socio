import type { NextRequest } from 'next/server';
import { decryptJson, NotFoundError } from '@social-ai/config';
import { SocialAccount } from '@social-ai/database';
import { getPlatformAdapter } from '@social-ai/integrations';
import type { SocialCredentials } from '@social-ai/types';
import { assertValidObjectId, handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    assertValidObjectId(id, 'account ID');
    const ctx = await requireWorkspace(req, 'social:manage');

    const account = await SocialAccount.findOne({
      _id: id,
      workspaceId: ctx.workspace._id,
    }).select('+encryptedCredentials');
    if (!account) throw new NotFoundError('Social account');

    if (!account.encryptedCredentials) {
      account.status = 'disconnected';
      account.lastHealthCheckAt = new Date();
      account.lastError = 'No stored credentials. Connect this account again.';
      await account.save();
      return jsonOk({ healthy: false, status: 'disconnected', message: account.lastError });
    }

    const credentials = decryptJson<SocialCredentials>(account.encryptedCredentials);
    const adapter = getPlatformAdapter(account.provider);
    const health = await adapter.checkHealth(account.providerAccountId, credentials);

    account.status = health.status;
    account.lastHealthCheckAt = new Date();
    account.lastError = health.healthy ? null : (health.message ?? 'Health check failed.');
    await account.save();

    return jsonOk(health);
  } catch (err) {
    return handleRouteError(err);
  }
}
