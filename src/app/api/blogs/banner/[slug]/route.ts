import { NextRequest, NextResponse } from 'next/server';
import { getBlogBySlug } from '@/lib/getBlogs';
import { getBlogExtendedMeta, getGeneratedImage } from '@/lib/aiStorage';
import { BannerSentiment, buildThemedSvgRaw } from '@/lib/aiClient';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const cleanSlug = decodeURIComponent(slug || '').trim();
  const forceSvg = req.nextUrl.searchParams.get('fallback') === 'svg';

  const post = cleanSlug ? await getBlogBySlug(cleanSlug) : null;
  const extMeta = cleanSlug ? await getBlogExtendedMeta(cleanSlug) : {};
  const title = post?.title || cleanSlug.replace(/-/g, ' ') || 'Ditya Group Briefing';
  const category = post?.category || 'Ditya Group';
  const rawSentiment = req.nextUrl.searchParams.get('sentiment') || extMeta.sentiment || 'executive';
  const sentiment = (
    ['bullish', 'bearish', 'neutral', 'executive'].includes(rawSentiment)
      ? rawSentiment
      : 'executive'
  ) as BannerSentiment;

  if (!forceSvg && post?.image) {
    const img = post.image.trim();

    if (img.startsWith('data:image/')) {
      const m = img.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (m) {
        const mime = m[1].toLowerCase();
        const bytes = Buffer.from(m[2], 'base64');
        return new NextResponse(bytes, {
          status: 200,
          headers: {
            'Content-Type': mime,
            'Cache-Control': 'public, max-age=3600',
          },
        });
      }
    }

    if (img.startsWith('/api/admin/ai/image/')) {
      const imgId = img.slice('/api/admin/ai/image/'.length).trim();
      const stored = await getGeneratedImage(imgId);
      if (stored?.base64) {
        const bytes = Buffer.from(stored.base64, 'base64');
        return new NextResponse(bytes, {
          status: 200,
          headers: {
            'Content-Type': stored.mimeType || 'image/png',
            'Cache-Control': 'public, max-age=3600',
          },
        });
      }
    }

    if (img.startsWith('/')) {
      const targetUrl = new URL(img, req.nextUrl.origin);
      return NextResponse.redirect(targetUrl, { status: 302 });
    }

    if (img.startsWith('http://') || img.startsWith('https://')) {
      return NextResponse.redirect(img, { status: 302 });
    }
  }

  const svg = buildThemedSvgRaw(title, category, sentiment);
  return new NextResponse(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
