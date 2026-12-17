import { NextResponse, type NextRequest } from 'next/server';
import {
  getSessionCookieOptions,
  hashPassword,
  SESSION_COOKIE_NAME,
  signSessionToken,
  WORKSPACE_COOKIE_NAME,
} from '@social-ai/auth';
import { AppError, ConflictError, getAuthSecret, logger, RateLimitError } from '@social-ai/config';
import {
  BrandProfile,
  connectToDatabase,
  Membership,
  recordAuditLog,
  Subscription,
  User,
  Workspace,
} from '@social-ai/database';
import { registerSchema, slugify } from '@social-ai/validation';
import { checkRateLimit, getClientIp, handleRouteError, parseJsonBody } from '@/lib/api';

export async function POST(req: NextRequest) {
  try {
    if (!checkRateLimit(`register:${getClientIp(req)}`, 15, 60_000)) {
      throw new RateLimitError('Too many registration attempts. Please wait a minute.');
    }

    const input = await parseJsonBody(req, registerSchema);
    getAuthSecret();
    try {
      await connectToDatabase();
    } catch (err) {
      logger.error('Registration database connection failed', {
        errorName: err instanceof Error ? err.name : 'UnknownError',
      });
      throw new AppError(
        'DATABASE_UNAVAILABLE',
        'Registration is temporarily unavailable. Please try again later.',
        503
      );
    }

    const existing = await User.findOne({ email: input.email }).lean();
    if (existing) {
      throw new ConflictError('An account with this email already exists.', 'EMAIL_EXISTS');
    }

    const passwordHash = await hashPassword(input.password);
    const user = await User.create({
      name: input.name,
      email: input.email,
      passwordHash,
      lastLoginAt: new Date(),
    });

    const wsName = input.workspaceName ?? `${input.name.split(' ')[0]}'s Workspace`;
    const baseSlug = slugify(wsName) || 'workspace';
    const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 7)}`;

    const workspace = await Workspace.create({
      name: wsName,
      slug,
      ownerId: user._id,
      timezone: input.timezone ?? 'UTC',
      requireApproval: false,
    });

    await Membership.create({
      workspaceId: workspace._id,
      userId: user._id,
      role: 'owner',
      status: 'active',
      joinedAt: new Date(),
    });

    await BrandProfile.create({
      workspaceId: workspace._id,
      brandName: wsName,
      preferredLanguages: ['en'],
    });

    await Subscription.create({
      workspaceId: workspace._id,
      planCode: 'free_mvp',
      status: 'active',
      billingProvider: 'none',
    });

    user.activeWorkspaceId = workspace._id;
    await user.save();

    // Activate any pending team invitations matching this email
    const pendingInvites = await Membership.find({
      invitedEmail: input.email,
      status: 'invited',
    });
    for (const inv of pendingInvites) {
      inv.userId = user._id;
      inv.status = 'active';
      inv.joinedAt = new Date();
      await inv.save();
    }

    await recordAuditLog({
      workspaceId: workspace._id,
      actorUserId: user._id,
      actorEmail: user.email,
      action: 'workspace.created',
      resourceType: 'workspace',
      resourceId: workspace._id.toString(),
      metadata: { source: 'registration' },
    });

    const token = await signSessionToken({
      sub: user._id.toString(),
      email: user.email,
      name: user.name,
      wid: workspace._id.toString(),
    });

    const res = NextResponse.json(
      {
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          activeWorkspaceId: workspace._id.toString(),
        },
        workspace: {
          id: workspace._id.toString(),
          name: workspace.name,
          slug: workspace.slug,
          role: 'owner',
          timezone: workspace.timezone,
        },
      },
      { status: 201 }
    );
    res.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
    res.cookies.set(WORKSPACE_COOKIE_NAME, workspace._id.toString(), {
      ...getSessionCookieOptions(),
      httpOnly: false,
    });
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
