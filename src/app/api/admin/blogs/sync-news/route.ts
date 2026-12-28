import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminAuth';
import { syncNewsToTrackedBlogs } from '@/lib/blogAiServer';
import { getBlogSchedulerConfig, saveBlogSchedulerConfig } from '@/lib/aiStorage';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const admin = await requireAdminSession(req);
    if (!admin) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const targetSlug =
      typeof body?.slug === 'string' && body.slug.trim() ? body.slug.trim() : undefined;

    const result = await syncNewsToTrackedBlogs(targetSlug);
    const sched = await getBlogSchedulerConfig(true);
    sched.lastNewsSyncAt = new Date().toISOString();
    await saveBlogSchedulerConfig(sched);

    return NextResponse.json({
      success: true,
      message: `Synced ${result.headlinesCount} headlines (${result.sourcesUsed.join(', ') || 'RSS'}) across ${result.syncedCount} tracked post(s).`,
      data: result,
    });
  } catch (error) {
    console.error('[Blog Sync News POST] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to sync market & news headlines.' },
      { status: 500 }
    );
  }
}
