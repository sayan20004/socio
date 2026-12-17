import { NextResponse } from 'next/server';
import { getSessionCookieOptions, SESSION_COOKIE_NAME, WORKSPACE_COOKIE_NAME } from '@social-ai/auth';

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, '', getSessionCookieOptions(0));
  res.cookies.set(WORKSPACE_COOKIE_NAME, '', { ...getSessionCookieOptions(0), httpOnly: false });
  return res;
}
