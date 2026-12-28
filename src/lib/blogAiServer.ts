import { revalidatePath } from 'next/cache';
import { prisma } from './prisma';
import { invalidateBlogCache } from './getBlogs';
import { triggerHostingerDeploy } from './hostingerSync';
import {
  BlogNewsUpdateItem,
  BlogSchedulerConfig,
  decryptSecret,
  getAIConfig,
  getBlogSchedulerConfig,
  getIntegrationsConfig,
  saveBlogExtendedMeta,
  saveBlogSchedulerConfig,
  saveIntegrationsConfig,
} from './aiStorage';
import {
  buildThemedSvgCoverDataUrl,
  generateBlogWithSmartFallback,
  generateCoverWithSmartFallback,
} from './aiClient';
import { fetchLiveMarketAndNews } from './marketNews';

export async function getRecentBlogTitles(limit = 20): Promise<string[]> {
  if (!process.env.DATABASE_URL) return [];
  try {
    const rows = await prisma.blog.findMany({
      select: { title: true },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((r) => r.title).filter(Boolean);
  } catch {
    return [];
  }
}

export async function deduplicateBlogSlug(
  rawSlug: string,
  excludeId?: string
): Promise<string> {
  const clean =
    rawSlug
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '')
      .slice(0, 90) || `ditya-blog-${Date.now()}`;

  if (!process.env.DATABASE_URL) return clean;

  let candidate = clean;
  let counter = 2;
  while (counter < 50) {
    const existing = await prisma.blog.findFirst({
      where: excludeId
        ? { slug: candidate, id: { not: excludeId } }
        : { slug: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
    candidate = `${clean.slice(0, 82)}-${counter}`;
    counter++;
  }
  return `${clean.slice(0, 75)}-${Date.now()}`;
}

export function encodeTakeaways(raw: unknown): string {
  if (Array.isArray(raw)) {
    return JSON.stringify(raw.map((x) => String(x || '').trim()).filter(Boolean));
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return JSON.stringify(parsed);
    } catch {
      return JSON.stringify(
        raw
          .split(/\r?\n/)
          .map((x) => x.replace(/^\s*[-•*]\s*/, '').trim())
          .filter(Boolean)
      );
    }
  }
  return '[]';
}

export function computeNextScheduleIso(
  cfgOrInterval: string | Partial<BlogSchedulerConfig>,
  fromMs = Date.now()
): string {
  if (typeof cfgOrInterval === 'object' && cfgOrInterval) {
    const mode = cfgOrInterval.scheduleMode;
    if (mode === 'daily_times' && Array.isArray(cfgOrInterval.dailyTimes) && cfgOrInterval.dailyTimes.length > 0) {
      const offsetMins =
        typeof cfgOrInterval.timezoneOffsetMinutes === 'number'
          ? cfgOrInterval.timezoneOffsetMinutes
          : 330;
      const offsetMs = offsetMins * 60 * 1000;
      const localNow = new Date(fromMs + offsetMs);
      let earliest = Infinity;

      for (const rawTime of cfgOrInterval.dailyTimes) {
        const m = String(rawTime || '').trim().match(/^(\d{1,2}):(\d{2})$/);
        if (!m) continue;
        const hh = Math.min(23, Math.max(0, Number(m[1])));
        const mm = Math.min(59, Math.max(0, Number(m[2])));
        let candMs =
          Date.UTC(
            localNow.getUTCFullYear(),
            localNow.getUTCMonth(),
            localNow.getUTCDate(),
            hh,
            mm,
            0,
            0
          ) - offsetMs;
        if (candMs <= fromMs) {
          candMs += 86400 * 1000;
        }
        if (candMs < earliest) earliest = candMs;
      }
      if (Number.isFinite(earliest)) {
        return new Date(earliest).toISOString();
      }
    }

    const customMins = Number(cfgOrInterval.intervalMinutes || 0);
    if (customMins >= 5 && customMins <= 10080) {
      return new Date(fromMs + customMins * 60 * 1000).toISOString();
    }
    cfgOrInterval = String(cfgOrInterval.interval || '24h');
  }

  const interval = String(cfgOrInterval || '24h');
  if (interval === '6h') return new Date(fromMs + 6 * 3600 * 1000).toISOString();
  if (interval === '12h') return new Date(fromMs + 12 * 3600 * 1000).toISOString();
  if (interval === '48h') return new Date(fromMs + 48 * 3600 * 1000).toISOString();
  if (interval === 'daily_9am') {
    const next = new Date(fromMs + 24 * 3600 * 1000);
    next.setUTCHours(3, 30, 0, 0);
    if (next.getTime() <= fromMs) next.setUTCDate(next.getUTCDate() + 1);
    return next.toISOString();
  }
  return new Date(fromMs + 24 * 3600 * 1000).toISOString();
}

export async function syncNewsToTrackedBlogs(targetSlug?: string): Promise<{
  syncedCount: number;
  headlinesCount: number;
  sourcesUsed: string[];
  updatedTokens: Record<string, string>;
}> {
  const integrations = await getIntegrationsConfig(true);
  const finnhubKey = integrations.encryptedFinnhubKey
    ? decryptSecret(integrations.encryptedFinnhubKey)
    : '';
  const alphaVantageKey = integrations.encryptedAlphaVantageKey
    ? decryptSecret(integrations.encryptedAlphaVantageKey)
    : '';

  const newsRes = await fetchLiveMarketAndNews({
    finnhubKey,
    alphaVantageKey,
    rssFeedUrls: integrations.rssFeedUrls,
  });

  if (Object.keys(newsRes.liveTokens).length > 0) {
    await saveIntegrationsConfig({
      ...integrations,
      tokens: {
        ...integrations.tokens,
        ...newsRes.liveTokens,
      },
    });
  }

  let syncedCount = 0;
  if (process.env.DATABASE_URL && newsRes.headlines.length > 0) {
    try {
      const targetBlogs = targetSlug
        ? await prisma.blog.findMany({ where: { slug: targetSlug }, take: 1 })
        : await prisma.blog.findMany({
            where: { published: true },
            orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }],
            take: 3,
          });

      for (const b of targetBlogs) {
        const primarySent = newsRes.headlines[0]?.sentiment;
        const bannerSentiment =
          primarySent === 'positive'
            ? 'bullish'
            : primarySent === 'caution'
            ? 'bearish'
            : 'executive';
        await saveBlogExtendedMeta(b.slug, {
          newsUpdates: newsRes.headlines.slice(0, 5),
          sentiment: bannerSentiment,
        });
        invalidateBlogCache(b.slug);
        syncedCount++;
      }
    } catch {
      // non-fatal
    }
  }

  return {
    syncedCount,
    headlinesCount: newsRes.headlines.length,
    sourcesUsed: newsRes.sourcesUsed,
    updatedTokens: newsRes.liveTokens,
  };
}

export async function publishTopicWithSmartAI(params: {
  topic: string;
  category?: string;
  instructions?: string;
  publishMode: 'publish' | 'draft';
  customImageUrl?: string;
  skipAiImage?: boolean;
}) {
  const {
    topic,
    category = 'Business & Wealth',
    instructions = '',
    publishMode,
    customImageUrl = '',
    skipAiImage = false,
  } = params;

  const config = await getAIConfig();
  const integrations = await getIntegrationsConfig();
  let newsContext: BlogNewsUpdateItem[] = [];
  if (integrations.enableNewsContextInAi) {
    try {
      const fhKey = integrations.encryptedFinnhubKey
        ? decryptSecret(integrations.encryptedFinnhubKey)
        : '';
      const avKey = integrations.encryptedAlphaVantageKey
        ? decryptSecret(integrations.encryptedAlphaVantageKey)
        : '';
      const fetched = await fetchLiveMarketAndNews({
        finnhubKey: fhKey,
        alphaVantageKey: avKey,
        rssFeedUrls: integrations.rssFeedUrls,
      });
      newsContext = fetched.headlines;
    } catch {
      newsContext = [];
    }
  }

  const recentTitles = await getRecentBlogTitles(20);
  const gen = await generateBlogWithSmartFallback({
    config,
    prompt: topic,
    recentTitles,
    preferredCategory: category,
    instructions,
    tokens: integrations.tokens,
    newsContext,
  });

  const primarySent = newsContext[0]?.sentiment;
  const sentimentTheme =
    primarySent === 'positive'
      ? 'bullish'
      : primarySent === 'caution'
      ? 'bearish'
      : 'executive';

  let finalImage = customImageUrl.trim();
  let usedSvgCover = false;
  if (!finalImage) {
    if (skipAiImage) {
      finalImage = buildThemedSvgCoverDataUrl(gen.draft.title, gen.draft.category, sentimentTheme);
      usedSvgCover = true;
    } else {
      const cov = await generateCoverWithSmartFallback({
        config,
        title: gen.draft.title,
        category: gen.draft.category,
        imagePrompt: gen.draft.imagePrompt,
      });
      finalImage = cov.dataUrl;
      usedSvgCover = cov.isSvgFallback;
    }
  }

  const uniqueSlug = await deduplicateBlogSlug(gen.draft.slug || gen.draft.title);
  const isPublished = publishMode === 'publish';

  const created = await prisma.blog.create({
    data: {
      title: gen.draft.title,
      slug: uniqueSlug,
      excerpt: gen.draft.excerpt,
      content: gen.draft.content,
      takeaways: encodeTakeaways(gen.draft.takeaways || []),
      category: gen.draft.category,
      readTime: gen.draft.readTime,
      authorName: gen.draft.authorName || 'Ditya Group Editorial',
      image: finalImage,
      published: isPublished,
      featured: false,
    },
  });

  if (newsContext.length > 0) {
    await saveBlogExtendedMeta(created.slug, {
      newsUpdates: newsContext.slice(0, 4),
      sentiment: sentimentTheme,
    }).catch(() => {});
  }

  if (isPublished) {
    invalidateBlogCache(created.slug);
    try {
      revalidatePath('/');
      revalidatePath('/blog');
      revalidatePath(`/blog/${created.slug}`);
    } catch {
      // ignore static context
    }
    triggerHostingerDeploy(`blog:ai:${created.slug}`).catch(() => {});
  }

  return {
    id: created.id,
    title: created.title,
    slug: created.slug,
    excerpt: created.excerpt,
    content: created.content,
    takeaways: gen.draft.takeaways || [],
    image: created.image,
    category: created.category,
    readTime: created.readTime,
    authorName: created.authorName,
    published: created.published,
    featured: created.featured,
    createdAt: created.createdAt.toISOString(),
    usedModel: gen.usedModel,
    usedFallback: gen.usedFallback,
    usedSvgCover,
  };
}

export async function processDueBlogScheduler(forceOne = false): Promise<{
  published: number;
  items: Awaited<ReturnType<typeof publishTopicWithSmartAI>>[];
  scheduler: BlogSchedulerConfig;
}> {
  const sched = await getBlogSchedulerConfig(true);
  const nowMs = Date.now();
  const publishedItems: Awaited<ReturnType<typeof publishTopicWithSmartAI>>[] = [];
  let changed = false;

  for (const item of sched.queue) {
    if (item.status !== 'PENDING') continue;
    const dueMs = item.scheduledFor ? new Date(item.scheduledFor).getTime() : nowMs;
    if (!forceOne && (Number.isNaN(dueMs) || dueMs > nowMs)) continue;

    try {
      const saved = await publishTopicWithSmartAI({
        topic: item.topic,
        category: item.category || sched.defaultCategory,
        instructions: item.instructions || '',
        publishMode: item.publishMode || sched.publishMode,
      });
      item.status = saved.published ? 'PUBLISHED' : 'DRAFTED';
      item.completedAt = new Date().toISOString();
      item.publishedSlug = saved.slug;
      item.error = undefined;
      publishedItems.push(saved);
      sched.lastRunAt = new Date().toISOString();
      changed = true;
      if (forceOne) break;
    } catch (err) {
      item.status = 'FAILED';
      item.error = err instanceof Error ? err.message : 'Generation error';
      changed = true;
    }
  }

  if (publishedItems.length === 0 && sched.enabled) {
    const nextMs = sched.nextRunAt ? new Date(sched.nextRunAt).getTime() : 0;
    if (forceOne || !nextMs || nextMs <= nowMs) {
      const pool = sched.autoTopicsPool || [];
      if (pool.length > 0) {
        const recent = await getRecentBlogTitles(30);
        const chosen =
          pool.find((cand) => !recent.some((r) => r.toLowerCase().includes(cand.slice(0, 28).toLowerCase()))) ||
          pool[Math.floor(Math.random() * pool.length)];
        const saved = await publishTopicWithSmartAI({
          topic: chosen,
          category: sched.defaultCategory,
          instructions: 'Write a fresh executive article for Ditya Group readers.',
          publishMode: sched.publishMode,
        });
        publishedItems.push(saved);
        sched.lastRunAt = new Date().toISOString();
        sched.nextRunAt = computeNextScheduleIso(sched, nowMs);
        changed = true;
      }
    }
  } else if (changed && sched.enabled) {
    sched.nextRunAt = computeNextScheduleIso(sched, nowMs);
  }

  // Hourly market & news wire sync onto tracked blog posts + live {{token}} variables
  if (sched.hourlyNewsSync !== false) {
    const lastNewsMs = sched.lastNewsSyncAt ? new Date(sched.lastNewsSyncAt).getTime() : 0;
    if (!lastNewsMs || nowMs - lastNewsMs >= 3600 * 1000) {
      try {
        await syncNewsToTrackedBlogs();
        sched.lastNewsSyncAt = new Date().toISOString();
        changed = true;
      } catch {
        // non-fatal
      }
    }
  }

  const savedSched = changed ? await saveBlogSchedulerConfig(sched) : sched;
  return { published: publishedItems.length, items: publishedItems, scheduler: savedSched };
}
