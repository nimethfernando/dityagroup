import { NextResponse } from 'next/server';
import { processDueBlogScheduler } from '@/lib/blogAiServer';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function handleCron() {
  try {
    const result = await processDueBlogScheduler(false);
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    console.error('[Scheduled Blog Cron] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to process scheduled blogs.' },
      { status: 500 }
    );
  }
}

export async function GET() {
  return handleCron();
}

export async function POST() {
  return handleCron();
}
