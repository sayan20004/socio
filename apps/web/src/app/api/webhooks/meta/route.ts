import { NextResponse, type NextRequest } from 'next/server';
import { logger, redactValue, sha256Hex } from '@social-ai/config';
import { connectToDatabase, WebhookEvent } from '@social-ai/database';
import { verifyMetaWebhookChallenge, verifyMetaWebhookSignature } from '@social-ai/integrations';

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const challenge = verifyMetaWebhookChallenge(
    sp.get('hub.mode'),
    sp.get('hub.verify_token'),
    sp.get('hub.challenge')
  );

  if (!challenge) {
    return NextResponse.json({ error: 'Webhook verification failed.' }, { status: 403 });
  }
  return new NextResponse(challenge, { status: 200 });
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get('x-hub-signature-256');
  const verified = verifyMetaWebhookSignature(rawBody, signature);

  if (!verified) {
    logger.warn('Rejected Meta webhook with invalid signature');
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const eventKey = sha256Hex(rawBody);
    const objectType = typeof payload.object === 'string' ? payload.object : null;

    await WebhookEvent.updateOne(
      { provider: 'meta', eventKey },
      {
        $setOnInsert: {
          provider: 'meta',
          eventKey,
          objectType,
          signatureVerified: true,
          payload: redactValue(payload) as Record<string, unknown>,
          processingStatus: 'received',
        },
      },
      { upsert: true }
    );

    return NextResponse.json({ received: true }, { status: 200 });
  } catch (err) {
    logger.error('Failed to persist Meta webhook event', { err });
    return NextResponse.json({ error: 'Webhook persistence error.' }, { status: 500 });
  }
}
