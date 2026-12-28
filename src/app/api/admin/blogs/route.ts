import { NextRequest, NextResponse, after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { cookies } from 'next/headers';
import { verifyAdminToken, ADMIN_COOKIE_NAME } from '@/lib/auth';
import { BLOG_POSTS } from '@/lib/blogData';
import { invalidateBlogCache, parseTakeawaysColumn } from '@/lib/getBlogs';
import { triggerHostingerDeploy } from '@/lib/hostingerSync';
import { deduplicateBlogSlug, encodeTakeaways } from '@/lib/blogAiServer';
import { deleteBlogExtendedMeta, getIntegrationsConfig, saveBlogExtendedMeta } from '@/lib/aiStorage';
import { interpolateBlogTokens } from '@/lib/aiClient';

async function checkAdminAuth() {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return false;
  return Boolean(await verifyAdminToken(token));
}

export async function GET() {
  try {
    if (!(await checkAdminAuth())) {
      return NextResponse.json({ success: false, message: 'Authentication required' }, { status: 401 });
    }

    let dbBlogs = await prisma.blog.findMany({
      orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }],
    });

    // Auto-seed default 6 articles if database is empty
    if (dbBlogs.length === 0) {
      for (const p of BLOG_POSTS) {
        await prisma.blog.upsert({
          where: { slug: p.slug },
          update: {},
          create: {
            title: p.title,
            slug: p.slug,
            excerpt: p.excerpt,
            content: p.content.join('\n\n'),
            category: p.category,
            readTime: p.readTime,
            authorName: p.author,
            image: p.image || '/images/hero-banner.jpeg',
            published: true,
          },
        });
      }
      dbBlogs = await prisma.blog.findMany({
        orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }],
      });
    }

    const formatted = dbBlogs.map((b) => ({
      ...b,
      takeaways: parseTakeawaysColumn(b.takeaways),
    }));

    return NextResponse.json({ success: true, data: formatted });
  } catch (error) {
    console.error('Error fetching blogs:', error);
    // Fallback to in-memory BLOG_POSTS if database is unreachable
    const fallbackData = BLOG_POSTS.map((p) => ({
      id: p.id,
      title: p.title,
      slug: p.slug,
      excerpt: p.excerpt,
      content: p.content.join('\n\n'),
      category: p.category,
      readTime: p.readTime,
      authorName: p.author,
      image: p.image || '/images/hero-banner.jpeg',
      published: true,
      createdAt: new Date().toISOString(),
    }));
    return NextResponse.json({ success: true, data: fallbackData });
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!(await checkAdminAuth())) {
      return NextResponse.json({ success: false, message: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json();
    const {
      title,
      slug,
      excerpt,
      content,
      category,
      readTime,
      authorName,
      image,
      takeaways,
      published = true,
      featured = false,
      autoDedupeSlug = false,
    } = body;

    if (!title || !slug || !content) {
      return NextResponse.json({ success: false, message: 'Title, slug, and content are required' }, { status: 400 });
    }

    const finalSlug = autoDedupeSlug
      ? await deduplicateBlogSlug(String(slug))
      : String(slug).trim().toLowerCase();

    const integrations = await getIntegrationsConfig();
    const cleanTitle = interpolateBlogTokens(title.trim(), integrations.tokens);
    const cleanExcerpt = interpolateBlogTokens(excerpt?.trim() || '', integrations.tokens);
    const cleanContent = interpolateBlogTokens(content.trim(), integrations.tokens);
    const cleanTakeaways = Array.isArray(takeaways)
      ? takeaways.map((t: unknown) => interpolateBlogTokens(String(t || ''), integrations.tokens))
      : takeaways;

    const created = await prisma.blog.create({
      data: {
        title: cleanTitle,
        slug: finalSlug,
        excerpt: cleanExcerpt,
        content: cleanContent,
        takeaways: encodeTakeaways(cleanTakeaways),
        category: category?.trim() || 'Ditya Astroverse',
        readTime: readTime?.trim() || '5 min read',
        authorName: authorName?.trim() || 'Ditya Divine Code Team',
        image: image?.trim() || '/images/hero-banner.jpeg',
        published: Boolean(published),
        featured: Boolean(featured),
      },
    });

    if (Array.isArray(body.faqs) || Array.isArray(body.newsUpdates) || typeof body.sentiment === 'string') {
      await saveBlogExtendedMeta(created.slug, {
        ...(Array.isArray(body.faqs) ? { faqs: body.faqs } : {}),
        ...(Array.isArray(body.newsUpdates) ? { newsUpdates: body.newsUpdates } : {}),
        ...(typeof body.sentiment === 'string' ? { sentiment: body.sentiment as 'bullish' | 'bearish' | 'neutral' | 'executive' } : {}),
      }).catch(() => {});
    }

    invalidateBlogCache(created.slug);
    try {
      revalidatePath('/');
      revalidatePath('/blog');
      revalidatePath(`/blog/${created.slug}`);
    } catch {
      // ignore
    }
    after(async () => {
      await triggerHostingerDeploy(`blog:create:${created.slug}`);
    });
    return NextResponse.json({ success: true, data: created, message: 'Blog article published successfully!' });
  } catch (error: any) {
    console.error('Error creating blog:', error);
    if (error?.code === 'P2002') {
      return NextResponse.json({ success: false, message: 'An article with this URL slug already exists' }, { status: 400 });
    }
    return NextResponse.json({ success: false, message: 'Failed to publish blog' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    if (!(await checkAdminAuth())) {
      return NextResponse.json({ success: false, message: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json();
    const { id, title, slug, excerpt, content, category, readTime, authorName, image, published, featured, takeaways } = body;

    if (!id || !title || !slug || !content) {
      return NextResponse.json({ success: false, message: 'ID, title, slug, and content are required' }, { status: 400 });
    }

    const integrations = await getIntegrationsConfig();
    const cleanTitle = interpolateBlogTokens(title.trim(), integrations.tokens);
    const cleanExcerpt = interpolateBlogTokens(excerpt?.trim() || '', integrations.tokens);
    const cleanContent = interpolateBlogTokens(content.trim(), integrations.tokens);
    const cleanTakeaways =
      takeaways !== undefined && Array.isArray(takeaways)
        ? takeaways.map((t: unknown) => interpolateBlogTokens(String(t || ''), integrations.tokens))
        : takeaways;

    const updated = await prisma.blog.update({
      where: { id },
      data: {
        title: cleanTitle,
        slug: slug.trim().toLowerCase(),
        excerpt: cleanExcerpt,
        content: cleanContent,
        ...(takeaways !== undefined ? { takeaways: encodeTakeaways(cleanTakeaways) } : {}),
        category: category?.trim() || 'Ditya Astroverse',
        readTime: readTime?.trim() || '5 min read',
        authorName: authorName?.trim() || 'Ditya Divine Code Team',
        image: image?.trim() || '/images/hero-banner.jpeg',
        published: published !== undefined ? Boolean(published) : true,
        ...(featured !== undefined ? { featured: Boolean(featured) } : {}),
      },
    });

    if (Array.isArray(body.faqs) || Array.isArray(body.newsUpdates) || typeof body.sentiment === 'string') {
      await saveBlogExtendedMeta(updated.slug, {
        ...(Array.isArray(body.faqs) ? { faqs: body.faqs } : {}),
        ...(Array.isArray(body.newsUpdates) ? { newsUpdates: body.newsUpdates } : {}),
        ...(typeof body.sentiment === 'string' ? { sentiment: body.sentiment as 'bullish' | 'bearish' | 'neutral' | 'executive' } : {}),
      }).catch(() => {});
    }

    invalidateBlogCache(updated.slug);
    try {
      revalidatePath('/');
      revalidatePath('/blog');
      revalidatePath(`/blog/${updated.slug}`);
    } catch {
      // ignore
    }
    after(async () => {
      await triggerHostingerDeploy(`blog:update:${updated.slug}`);
    });
    return NextResponse.json({ success: true, data: updated, message: 'Article updated successfully!' });
  } catch (error: any) {
    console.error('Error updating blog:', error);
    if (error?.code === 'P2002') {
      return NextResponse.json({ success: false, message: 'An article with this URL slug already exists' }, { status: 400 });
    }
    return NextResponse.json({ success: false, message: 'Failed to update blog article' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    if (!(await checkAdminAuth())) {
      return NextResponse.json({ success: false, message: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json();
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    const slug = typeof body?.slug === 'string' ? body.slug.trim() : '';
    if (!id && !slug) {
      return NextResponse.json({ success: false, message: 'Blog ID or slug is required' }, { status: 400 });
    }

    const existing = await prisma.blog.findFirst({
      where: id ? (slug ? { OR: [{ id }, { slug }] } : { id }) : { slug },
    });

    if (!existing) {
      invalidateBlogCache(slug || undefined);
      try {
        revalidatePath('/');
        revalidatePath('/blog');
        if (slug) revalidatePath(`/blog/${slug}`);
      } catch {
        // ignore
      }
      return NextResponse.json({
        success: true,
        alreadyDeleted: true,
        message: 'Article removed.',
      });
    }

    const deleted = await prisma.blog.delete({
      where: { id: existing.id },
    });

    await deleteBlogExtendedMeta(deleted.slug).catch(() => {});
    invalidateBlogCache(deleted.slug);
    try {
      revalidatePath('/');
      revalidatePath('/blog');
      revalidatePath(`/blog/${deleted.slug}`);
    } catch {
      // ignore
    }
    after(async () => {
      await triggerHostingerDeploy(`blog:delete:${deleted.slug}`);
    });
    return NextResponse.json({ success: true, message: 'Article deleted successfully' });
  } catch (error) {
    console.error('Error deleting blog:', error);
    return NextResponse.json({ success: false, message: 'Failed to delete blog' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    if (!(await checkAdminAuth())) {
      return NextResponse.json({ success: false, message: 'Authentication required' }, { status: 401 });
    }
    const { id, published, featured } = await req.json();
    if (!id) {
      return NextResponse.json({ success: false, message: 'Blog ID is required' }, { status: 400 });
    }
    const updated = await prisma.blog.update({
      where: { id },
      data: {
        ...(published !== undefined ? { published: Boolean(published) } : {}),
        ...(featured !== undefined ? { featured: Boolean(featured) } : {}),
      },
    });
    invalidateBlogCache(updated.slug);
    try {
      revalidatePath('/');
      revalidatePath('/blog');
      revalidatePath(`/blog/${updated.slug}`);
    } catch {
      // ignore
    }
    after(async () => {
      await triggerHostingerDeploy(`blog:patch:${updated.slug}`);
    });
    return NextResponse.json({ success: true, message: 'Article status updated successfully!', data: updated });
  } catch (error) {
    console.error('Error patching blog:', error);
    return NextResponse.json({ success: false, message: 'Failed to update status' }, { status: 500 });
  }
}
