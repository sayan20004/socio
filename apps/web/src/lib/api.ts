import { NextResponse, type NextRequest } from 'next/server';
import type { z } from 'zod';
import {
  authenticateFromToken,
  authorizeWorkspace,
  extractCookieValue,
  SESSION_COOKIE_NAME,
  WORKSPACE_COOKIE_NAME,
  type AuthorizedWorkspaceContext,
  type PermissionAction,
} from '@social-ai/auth';
import { isAppError, logger, ValidationError } from '@social-ai/config';
import { mongoose } from '@social-ai/database';

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

export function jsonError(code: string, message: string, status = 400, details?: unknown): NextResponse {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    { status }
  );
}

export function handleRouteError(err: unknown): NextResponse {
  if (isAppError(err)) {
    return jsonError(err.code, err.message, err.statusCode, err.details);
  }
  if (err && typeof err === 'object' && 'code' in err && (err as { code?: number }).code === 11000) {
    return jsonError('DUPLICATE_RECORD', 'A record with this unique identifier already exists.', 409);
  }
  logger.error('Unhandled API route error', { err });
  return jsonError('INTERNAL_SERVER_ERROR', 'An unexpected server error occurred.', 500);
}

export async function parseJsonBody<T extends z.ZodTypeAny>(
  req: NextRequest,
  schema: T
): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new ValidationError('Invalid JSON request body.');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ValidationError('Request validation failed.', parsed.error.flatten().fieldErrors);
  }
  return parsed.data;
}

export function assertValidObjectId(id: string, label = 'identifier'): string {
  if (!mongoose.isValidObjectId(id)) {
    throw new ValidationError(`Invalid ${label}.`);
  }
  return id;
}

export async function requireUser(req: NextRequest) {
  const token = extractCookieValue(req.headers.get('cookie'), SESSION_COOKIE_NAME);
  return authenticateFromToken(token);
}

export async function requireWorkspace(
  req: NextRequest,
  permission?: PermissionAction
): Promise<AuthorizedWorkspaceContext> {
  const cookieHeader = req.headers.get('cookie');
  const token = extractCookieValue(cookieHeader, SESSION_COOKIE_NAME);
  const { user, workspaceHintId } = await authenticateFromToken(token);

  const headerWid = req.headers.get('x-workspace-id');
  const cookieWid = extractCookieValue(cookieHeader, WORKSPACE_COOKIE_NAME);
  const requestedWid = headerWid ?? cookieWid ?? workspaceHintId;

  return authorizeWorkspace({
    user,
    workspaceId: requestedWid && mongoose.isValidObjectId(requestedWid) ? requestedWid : null,
    permission,
  });
}

// Simple in-memory sliding window rate limiter for auth / AI endpoints (per-instance defense-in-depth).
const buckets = new Map<string, number[]>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = buckets.get(key) ?? [];
  const valid = existing.filter((t) => now - t < windowMs);
  if (valid.length >= maxRequests) {
    buckets.set(key, valid);
    return false;
  }
  valid.push(now);
  buckets.set(key, valid);
  return true;
}

export function getClientIp(req: NextRequest): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    req.headers.get('x-real-ip') ??
    'local'
  );
}
