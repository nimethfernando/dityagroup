import { cache } from 'react';
import fs from 'fs';
import path from 'path';
import { prisma } from '@/lib/prisma';
import { BLOG_POSTS } from '@/lib/blogData';
import { BlogFaqItem, BlogNewsUpdateItem, getBlogExtendedMeta } from '@/lib/aiStorage';

function materializeStaticBlogImage(image: string | null | undefined, slug: string): string {
  const raw = (image || '').trim();
  if (!raw) return '/images/hero-banner-clean.jpg';

  // During static export, extract large inline base64 data URIs into real static image files
  // so HTML & RSC payloads stay lightweight (<50KB instead of megabytes).
  if (process.env.STATIC_EXPORT === 'true' && raw.startsWith('data:image/')) {
    const match = raw.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (match) {
      const extRaw = match[1].toLowerCase();
      const ext = extRaw === 'jpeg' ? 'jpg' : extRaw.replace(/[^a-z0-9]/g, '') || 'png';
      const safeSlug = (slug || 'blog').replace(/[^a-z0-9-_]/gi, '-').slice(0, 80);
      const fileName = `${safeSlug}.${ext}`;
      const exportDir = path.join(process.cwd(), 'public', 'images', 'exported-blogs');
      const filePath = path.join(exportDir, fileName);
      try {
        fs.mkdirSync(exportDir, { recursive: true });
        if (!fs.existsSync(filePath)) {
          fs.writeFileSync(filePath, Buffer.from(match[2], 'base64'));
        }
        return `/images/exported-blogs/${fileName}`;
      } catch {
        return raw;
      }
    }
  }

  return raw;
}

export interface CachedBlogItem {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  category: string;
  readTime: string;
  author: string;
  authorRole?: string;
  image: string;
  date: string;
  takeaways?: string[];
  faqs?: BlogFaqItem[];
  newsUpdates?: BlogNewsUpdateItem[];
  published?: boolean;
  featured?: boolean;
  content: string[];
}

export function parseTakeawaysColumn(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '').trim()).filter(Boolean);
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((x) => String(x || '').trim()).filter(Boolean);
    }
  } catch {
    // fallback newline split
  }
  return raw
    .split(/\r?\n/)
    .map((x) => x.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
}

interface CacheRecord<T> {
  data: T;
  expiry: number;
}

const memoryCache = new Map<string, CacheRecord<any>>();
const CACHE_TTL_MS = 1000 * 60 * 5; // 5 minutes cache

export function invalidateBlogCache(slug?: string) {
  if (slug) {
    memoryCache.delete(`blog_${slug}`);
  }
  memoryCache.delete('latest_blogs_3');
  memoryCache.delete('all_published_blogs');
}

const safeFormatDate = (dateVal: any): string => {
  if (!dateVal) return 'Recently';
  try {
    const d = typeof dateVal === 'string' || typeof dateVal === 'number' ? new Date(dateVal) : dateVal;
    if (!d || isNaN(d.getTime())) return 'Recently';
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return 'Recently';
  }
};

/**
 * Fetch latest 3 blogs for the homepage
 */
export async function getLatestBlogs(limit = 3): Promise<CachedBlogItem[]> {
  const cacheKey = `latest_blogs_${limit}`;
  const cached = memoryCache.get(cacheKey);
  if (cached && Date.now() < cached.expiry) {
    return cached.data;
  }

  if (process.env.DATABASE_URL) {
    try {
      const dbPromise = prisma.blog.findMany({
        where: { published: true },
        orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }],
        take: limit,
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('MariaDB query timeout')), 8000)
      );

      const posts = (await Promise.race([dbPromise, timeoutPromise])) as any[];

      if (posts && posts.length > 0) {
        const formatted: CachedBlogItem[] = posts.map((p) => ({
          id: p.id,
          title: p.title,
          slug: p.slug,
          excerpt: p.excerpt || '',
          category: p.category || 'General',
          readTime: p.readTime || '5 min read',
          author: p.authorName || 'Ditya Group',
          image: materializeStaticBlogImage(p.image, p.slug),
          date: safeFormatDate(p.createdAt),
          takeaways: parseTakeawaysColumn(p.takeaways),
          featured: Boolean(p.featured),
          content: (p.content || '').split('\n\n').filter(Boolean),
        }));

        memoryCache.set(cacheKey, { data: formatted, expiry: Date.now() + CACHE_TTL_MS });
        return formatted;
      }
    } catch (err) {
      console.error('Error fetching latest blogs from DB:', err);
    }
  }

  // Fallback to static BLOG_POSTS
  const fallback = BLOG_POSTS.slice(0, limit).map((p) => ({
    id: p.id,
    title: p.title,
    slug: p.slug,
    excerpt: p.excerpt,
    category: p.category,
    readTime: p.readTime,
    author: p.author,
    image: p.image || '/images/hero-banner-clean.jpg',
    date: p.date,
    content: p.content,
  }));

  memoryCache.set(cacheKey, { data: fallback, expiry: Date.now() + CACHE_TTL_MS });
  return fallback;
}

/**
 * Fetch all published blogs (combining DB and default presets)
 */
export async function getAllPublishedBlogs(): Promise<CachedBlogItem[]> {
  const cacheKey = 'all_published_blogs';
  const cached = memoryCache.get(cacheKey);
  if (cached && Date.now() < cached.expiry) {
    return cached.data;
  }

  let dbPosts: any[] = [];
  if (process.env.DATABASE_URL) {
    try {
      const dbPromise = prisma.blog.findMany({
        where: { published: true },
        orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }],
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('MariaDB query timeout')), 8000)
      );

      dbPosts = (await Promise.race([dbPromise, timeoutPromise])) as any[];
    } catch (err) {
      console.error('Error fetching all published blogs from DB:', err);
      dbPosts = [];
    }
  }

  const dbItems: CachedBlogItem[] = (dbPosts || [])
    .map((p) => ({
      id: p.id || String(Math.random()),
      title: p.title || 'Untitled Post',
      slug: p.slug || '',
      category: p.category || 'General',
      excerpt: p.excerpt || '',
      date: safeFormatDate(p.createdAt),
      readTime: p.readTime || '5 min read',
      author: p.authorName || 'Ditya Group',
      image: materializeStaticBlogImage(p.image, p.slug),
      takeaways: parseTakeawaysColumn(p.takeaways),
      featured: Boolean(p.featured),
      content: (p.content || '').split('\n\n').filter(Boolean),
    }))
    .filter((item) => Boolean(item.slug));

  const defaultItems: CachedBlogItem[] = BLOG_POSTS.filter(
    (bp) => !dbItems.some((dp) => dp.slug === bp.slug)
  ).map((bp) => ({
    id: bp.id,
    title: bp.title,
    slug: bp.slug,
    category: bp.category,
    excerpt: bp.excerpt,
    date: bp.date,
    readTime: bp.readTime,
    author: bp.author,
    image: bp.image || '/images/hero-banner-clean.jpg',
    content: bp.content,
  }));

  const combined = [...dbItems, ...defaultItems];
  memoryCache.set(cacheKey, { data: combined, expiry: Date.now() + CACHE_TTL_MS });
  return combined;
}

/**
 * Fetch a single blog by slug, cached with React cache() to deduplicate
 * generateMetadata and page component calls in the same request, plus in-memory cache across requests.
 */
export const getBlogBySlug = cache(async (slug: string, includeDraft = false): Promise<CachedBlogItem | null> => {
  const cacheKey = `blog_${slug}_${includeDraft ? 'draft' : 'pub'}`;
  const cached = memoryCache.get(cacheKey);
  if (cached && Date.now() < cached.expiry) {
    return cached.data;
  }

  let post: CachedBlogItem | null = null;

  if (process.env.DATABASE_URL) {
    try {
      const dbPromise = prisma.blog.findUnique({
        where: { slug },
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('MariaDB single post query timeout')), 8000)
      );

      const dbPost = (await Promise.race([dbPromise, timeoutPromise])) as any;

      if (dbPost && (dbPost.published || includeDraft)) {
        post = {
          id: dbPost.id,
          title: dbPost.title || 'Article',
          slug: dbPost.slug || slug,
          category: dbPost.category || 'Articles',
          author: dbPost.authorName || 'Ditya Group',
          date: safeFormatDate(dbPost.createdAt),
          readTime: dbPost.readTime || '5 min read',
          excerpt: dbPost.excerpt || '',
          image: materializeStaticBlogImage(dbPost.image, dbPost.slug || slug),
          takeaways: parseTakeawaysColumn(dbPost.takeaways),
          published: Boolean(dbPost.published),
          featured: Boolean(dbPost.featured),
          content: (dbPost.content || '').split('\n\n').filter(Boolean),
        };
      }
    } catch (err) {
      console.error(`Error querying DB for blog slug "${slug}":`, err);
    }
  }

  // Fallback to preset BLOG_POSTS with alias support
  if (!post) {
    const preset = BLOG_POSTS.find(
      (p) => p.slug === slug || p.aliases?.includes(slug)
    );
    if (preset) {
      post = {
        id: preset.id,
        title: preset.title,
        slug: preset.slug,
        category: preset.category,
        author: preset.author,
        date: preset.date,
        readTime: preset.readTime,
        excerpt: preset.excerpt,
        image: preset.image || '/images/hero-banner-clean.jpg',
        published: true,
        content: preset.content,
      };
    }
  }

  if (post) {
    try {
      const ext = await getBlogExtendedMeta(post.slug);
      if (Array.isArray(ext.faqs) && ext.faqs.length > 0) post.faqs = ext.faqs;
      if (Array.isArray(ext.newsUpdates) && ext.newsUpdates.length > 0) post.newsUpdates = ext.newsUpdates;
    } catch {
      // non-fatal
    }
    memoryCache.set(cacheKey, { data: post, expiry: Date.now() + CACHE_TTL_MS });
  }

  return post;
});
