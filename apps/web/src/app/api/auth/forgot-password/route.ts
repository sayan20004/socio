import type { NextRequest } from 'next/server';
import { randomTokenHex, sha256Hex } from '@social-ai/config';
import { connectToDatabase, User } from '@social-ai/database';
import { forgotPasswordSchema } from '@social-ai/validation';
import { handleRouteError, jsonOk, parseJsonBody } from '@/lib/api';

export async function POST(req: NextRequest) {
  try {
    const input = await parseJsonBody(req, forgotPasswordSchema);
    await connectToDatabase();

    const user = await User.findOne({ email: input.email });
    if (user) {
      const resetToken = randomTokenHex(24);
      user.resetTokenHash = sha256Hex(resetToken);
      user.resetTokenExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
      await user.save();
    }

    // Always return generic confirmation to prevent email enumeration.
    return jsonOk({
      ok: true,
      message:
        'If an account matches that email, a password reset request has been recorded. Configure an outbound SMTP provider in production to deliver reset links.',
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
