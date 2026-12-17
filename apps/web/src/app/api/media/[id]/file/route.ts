import { NextResponse, type NextRequest } from 'next/server';
import { verifyMediaToken } from '@social-ai/config';
import { connectToDatabase, MediaAsset, mongoose } from '@social-ai/database';
import { getStorageProvider } from '@social-ai/storage';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid media ID' }, { status: 400 });
  }

  const expParam = req.nextUrl.searchParams.get('exp');
  const sig = req.nextUrl.searchParams.get('sig');
  if (!expParam || !sig) {
    return NextResponse.json({ error: 'Missing signed URL parameters' }, { status: 401 });
  }

  const exp = Number(expParam);
  try {
    await connectToDatabase();
    const asset = await MediaAsset.findById(id).lean();
    if (!asset) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    if (!verifyMediaToken(asset._id.toString(), asset.workspaceId.toString(), exp, sig)) {
      return NextResponse.json({ error: 'Invalid or expired media signature' }, { status: 403 });
    }

    const storage = getStorageProvider(asset.storageProvider);
    const buffer = await storage.getBuffer(asset.storageKey);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': asset.mimeType,
        'Content-Length': String(buffer.length),
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Unable to serve media asset' }, { status: 500 });
  }
}
