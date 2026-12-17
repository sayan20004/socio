import { NextResponse } from 'next/server';
import { getDatabaseHealth } from '@social-ai/database';

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'pulsedeck-web',
    database: getDatabaseHealth(),
    timestamp: new Date().toISOString(),
  });
}
