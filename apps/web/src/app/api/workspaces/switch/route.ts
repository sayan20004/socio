import { NextResponse, type NextRequest } from 'next/server';
import {
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifyExplicitWorkspaceAccess,
  WORKSPACE_COOKIE_NAME,
} from '@social-ai/auth';
import { User } from '@social-ai/database';
import { switchWorkspaceSchema } from '@social-ai/validation';
import { handleRouteError, parseJsonBody, requireUser } from '@/lib/api';

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireUser(req);
    const input = await parseJsonBody(req, switchWorkspaceSchema);

    const { workspace, role } = await verifyExplicitWorkspaceAccess(
      user._id.toString(),
      input.workspaceId,
      'workspace:read'
    );

    await User.updateOne({ _id: user._id }, { $set: { activeWorkspaceId: workspace._id } });

    const token = await signSessionToken({
      sub: user._id.toString(),
      email: user.email,
      name: user.name,
      wid: workspace._id.toString(),
    });

    const res = NextResponse.json({
      workspace: {
        id: workspace._id.toString(),
        name: workspace.name,
        slug: workspace.slug,
        role,
        timezone: workspace.timezone,
        requireApproval: workspace.requireApproval,
      },
    });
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
