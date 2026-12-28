import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminAuth';
import {
  getBlogSchedulerConfig,
  saveBlogSchedulerConfig,
  SchedulerInterval,
} from '@/lib/aiStorage';
import {
  computeNextScheduleIso,
  processDueBlogScheduler,
} from '@/lib/blogAiServer';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const VALID_INTERVALS: SchedulerInterval[] = ['6h', '12h', '24h', '48h', 'daily_9am', 'custom'];

export async function GET(req: NextRequest) {
  try {
    const admin = await requireAdminSession(req);
    if (!admin) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }
    const cfg = await getBlogSchedulerConfig(true);
    return NextResponse.json({ success: true, data: cfg });
  } catch (error) {
    console.error('[Blog Scheduler GET] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to load scheduler configuration.' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const admin = await requireAdminSession(req);
    if (!admin) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const cur = await getBlogSchedulerConfig(true);

    const enabled =
      typeof body.enabled === 'boolean' ? body.enabled : cur.enabled;
    const interval = VALID_INTERVALS.includes(body.interval)
      ? (body.interval as SchedulerInterval)
      : cur.interval;
    const defaultCategory =
      typeof body.defaultCategory === 'string' && body.defaultCategory.trim()
        ? body.defaultCategory.trim()
        : cur.defaultCategory;
    const publishMode =
      body.publishMode === 'draft' ? 'draft' : body.publishMode === 'publish' ? 'publish' : cur.publishMode;

    const autoTopicsPool = Array.isArray(body.autoTopicsPool)
      ? body.autoTopicsPool.map((t: unknown) => String(t || '').trim()).filter(Boolean)
      : cur.autoTopicsPool;

    const queue = Array.isArray(body.queue) ? body.queue : cur.queue;

    const scheduleMode =
      body.scheduleMode === 'daily_times'
        ? 'daily_times'
        : body.scheduleMode === 'interval'
        ? 'interval'
        : cur.scheduleMode || 'interval';
    const rawMins = Number(body.intervalMinutes ?? cur.intervalMinutes ?? 1440);
    const intervalMinutes = Math.max(5, Math.min(10080, Number.isFinite(rawMins) ? Math.round(rawMins) : 1440));
    const dailyTimes = Array.isArray(body.dailyTimes)
      ? body.dailyTimes
          .map((t: unknown) => String(t || '').trim())
          .filter((t: string) => /^\d{1,2}:\d{2}$/.test(t))
      : cur.dailyTimes || ['09:00'];
    const rawTz = Number(body.timezoneOffsetMinutes ?? cur.timezoneOffsetMinutes ?? 330);
    const timezoneOffsetMinutes = Math.max(-720, Math.min(840, Number.isFinite(rawTz) ? Math.round(rawTz) : 330));
    const hourlyNewsSync =
      typeof body.hourlyNewsSync === 'boolean' ? body.hourlyNewsSync : cur.hourlyNewsSync !== false;

    const draftCfg = {
      ...cur,
      enabled,
      interval,
      scheduleMode,
      intervalMinutes,
      dailyTimes: dailyTimes.length > 0 ? dailyTimes : ['09:00'],
      timezoneOffsetMinutes,
      hourlyNewsSync,
      defaultCategory,
      publishMode,
      autoTopicsPool: autoTopicsPool.length > 0 ? autoTopicsPool : cur.autoTopicsPool,
      queue,
    };

    const saved = await saveBlogSchedulerConfig({
      ...draftCfg,
      nextRunAt: enabled ? computeNextScheduleIso(draftCfg) : null,
    });

    return NextResponse.json({
      success: true,
      message: 'Auto-post schedule updated successfully.',
      data: saved,
    });
  } catch (error) {
    console.error('[Blog Scheduler PUT] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to update schedule.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await requireAdminSession(req);
    if (!admin) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const action = String(body.action || '');
    const sched = await getBlogSchedulerConfig(true);

    if (action === 'add_queue') {
      const topic = String(body.topic || '').trim();
      if (!topic) {
        return NextResponse.json(
          { success: false, message: 'Topic is required for queue.' },
          { status: 400 }
        );
      }
      sched.queue.push({
        id: `sch_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        topic,
        instructions: String(body.instructions || '').trim(),
        category: String(body.category || '').trim() || sched.defaultCategory,
        scheduledFor: String(body.scheduledFor || '').trim() || new Date().toISOString(),
        status: 'PENDING',
        publishMode: body.publishMode === 'draft' ? 'draft' : sched.publishMode,
        createdAt: new Date().toISOString(),
      });
      const saved = await saveBlogSchedulerConfig(sched);
      return NextResponse.json({ success: true, message: 'Topic queued cleanly.', data: saved });
    }

    if (action === 'remove_queue') {
      const id = String(body.id || '');
      sched.queue = sched.queue.filter((q) => q.id !== id);
      const saved = await saveBlogSchedulerConfig(sched);
      return NextResponse.json({ success: true, data: saved });
    }

    if (action === 'run_now') {
      const res = await processDueBlogScheduler(true);
      return NextResponse.json({
        success: true,
        message:
          res.published > 0
            ? `Generated & ${res.items[0]?.published ? 'published' : 'drafted'} "${res.items[0]?.title}".`
            : 'No pending topics found to publish.',
        data: res,
      });
    }

    return NextResponse.json({ success: false, message: 'Unsupported scheduler action.' }, { status: 400 });
  } catch (error) {
    console.error('[Blog Scheduler POST] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Scheduler action failed.' },
      { status: 500 }
    );
  }
}
