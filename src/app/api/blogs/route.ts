import { NextRequest, NextResponse } from 'next/server';
import { getAllPublishedBlogs, getBlogBySlug, getLatestBlogs } from '@/lib/getBlogs';
import { requireAdminSession } from '@/lib/adminAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const slug = req.nextUrl.searchParams.get('slug')?.trim() || '';
    const preview = req.nextUrl.searchParams.get('preview') === 'true';
    const limitParam = Number(req.nextUrl.searchParams.get('limit') || '0');

    if (slug) {
      const admin = preview ? await requireAdminSession(req) : null;
      const post = await getBlogBySlug(slug, Boolean(preview && admin));
      if (!post) {
        return NextResponse.json(
          { success: false, message: 'Blog article not found' },
          { status: 404 }
        );
      }
      const latest = await getLatestBlogs(4);
      const recentPosts = latest
        .filter((p) => p.slug !== slug)
        .slice(0, 3)
        .map((p) => ({
          id: p.id,
          title: p.title,
          slug: p.slug,
          date: p.date,
        }));
      return NextResponse.json({
        success: true,
        data: { post, recentPosts },
      });
    }

    if (limitParam > 0) {
      const list = await getLatestBlogs(limitParam);
      return NextResponse.json({ success: true, data: list });
    }

    const all = await getAllPublishedBlogs();
    return NextResponse.json({ success: true, data: all });
  } catch (error) {
    console.error('[Public Blogs GET] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to load blogs.' },
      { status: 500 }
    );
  }
}
