import type { NextRequest } from 'next/server';
import { handleRouteError, jsonOk, requireWorkspace } from '@/lib/api';
import { getSystemHealthStatus } from '@/lib/server-status';

export async function GET(req: NextRequest) {
  try {
    await requireWorkspace(req, 'workspace:read');
    const status = await getSystemHealthStatus();
    return jsonOk({ status });
  } catch (err) {
    return handleRouteError(err);
  }
}
