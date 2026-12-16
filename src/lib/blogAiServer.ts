import { revalidatePath } from 'next/cache';
import { prisma } from './prisma';
import { invalidateBlogCache } from './getBlogs';
import { triggerHostingerDeploy } from './hostingerSync';
import {
  BlogSchedulerConfig,
  getAIConfig,
  getBlogSchedulerConfig,
  saveBlogSchedulerConfig,
} from './aiStorage';
import {
  buildThemedSvgCoverDataUrl,
  generateBlogWithSmartFallback,
  generateCoverWithSmartFallback,
} from './aiClient';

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

export function computeNextScheduleIso(interval: string, fromMs = Date.now()): string {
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
  const recentTitles = await getRecentBlogTitles(20);
  const gen = await generateBlogWithSmartFallback({
    config,
    prompt: topic,
    recentTitles,
    preferredCategory: category,
    instructions,
  });

  let finalImage = customImageUrl.trim();
  let usedSvgCover = false;
  if (!finalImage) {
    if (skipAiImage) {
      finalImage = buildThemedSvgCoverDataUrl(gen.draft.title, gen.draft.category);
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
        sched.nextRunAt = computeNextScheduleIso(sched.interval, nowMs);
        changed = true;
      }
    }
  } else if (changed && sched.enabled) {
    sched.nextRunAt = computeNextScheduleIso(sched.interval, nowMs);
  }

  const savedSched = changed ? await saveBlogSchedulerConfig(sched) : sched;
  return { published: publishedItems.length, items: publishedItems, scheduler: savedSched };
}
