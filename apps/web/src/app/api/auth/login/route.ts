import { NextResponse, type NextRequest } from 'next/server';
import {
  getSessionCookieOptions,
  listUserWorkspaces,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifyPassword,
  WORKSPACE_COOKIE_NAME,
} from '@social-ai/auth';
import { RateLimitError, UnauthorizedError } from '@social-ai/config';
import { connectToDatabase, Membership, User } from '@social-ai/database';
import { loginSchema } from '@social-ai/validation';
import { checkRateLimit, getClientIp, handleRouteError, parseJsonBody } from '@/lib/api';

export async function POST(req: NextRequest) {
  try {
    if (!checkRateLimit(`login:${getClientIp(req)}`, 25, 60_000)) {
      throw new RateLimitError('Too many login attempts. Please wait a minute.');
    }

    const input = await parseJsonBody(req, loginSchema);
    await connectToDatabase();

    const user = await User.findOne({ email: input.email }).select('+passwordHash');
    if (!user) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    const ok = await verifyPassword(input.password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    // Attach any newly matching pending invitations
    const pendingInvites = await Membership.find({
      invitedEmail: user.email,
      status: 'invited',
      userId: null,
    });
    for (const inv of pendingInvites) {
      inv.userId = user._id;
      inv.status = 'active';
      inv.joinedAt = new Date();
      await inv.save();
    }

    user.lastLoginAt = new Date();
    await user.save();

    const workspaces = await listUserWorkspaces(user._id.toString());
    const activeWorkspaceId =
      workspaces.find((w) => w.id === user.activeWorkspaceId?.toString())?.id ??
      workspaces[0]?.id ??
      null;

    const token = await signSessionToken({
      sub: user._id.toString(),
      email: user.email,
      name: user.name,
      wid: activeWorkspaceId,
    });

    const res = NextResponse.json({
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        activeWorkspaceId,
      },
      workspaces,
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
    if (activeWorkspaceId) {
      res.cookies.set(WORKSPACE_COOKIE_NAME, activeWorkspaceId, {
        ...getSessionCookieOptions(),
        httpOnly: false,
      });
    }
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
