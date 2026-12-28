import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminAuth';
import { getAIConfig, getIntegrationsConfig } from '@/lib/aiStorage';
import {
  buildThemedSvgCoverDataUrl,
  generateBlogWithSmartFallback,
  generateCoverWithSmartFallback,
} from '@/lib/aiClient';
import {
  deduplicateBlogSlug,
  getRecentBlogTitles,
  publishTopicWithSmartAI,
} from '@/lib/blogAiServer';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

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
    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    const instructions =
      typeof body.instructions === 'string' ? body.instructions.trim() : '';
    const category =
      typeof body.category === 'string' && body.category.trim()
        ? body.category.trim()
        : 'Business & Wealth';
    const mode = body.mode === 'draft' ? 'draft' : body.mode === 'preview' ? 'preview' : 'publish';
    const customImageUrl =
      typeof body.customImageUrl === 'string' ? body.customImageUrl.trim() : '';
    const skipAiImage = Boolean(body.skipAiImage);

    if (!topic) {
      return NextResponse.json(
        { success: false, message: 'Please enter a topic or short instruction.' },
        { status: 400 }
      );
    }

    if (mode === 'preview') {
      const config = await getAIConfig();
      const integrations = await getIntegrationsConfig();
      const recentTitles = await getRecentBlogTitles(20);
      const gen = await generateBlogWithSmartFallback({
        config,
        prompt: topic,
        recentTitles,
        preferredCategory: category,
        instructions,
        tokens: integrations.tokens,
      });

      let image = customImageUrl;
      let usedSvgCover = false;
      if (!image) {
        if (skipAiImage) {
          image = buildThemedSvgCoverDataUrl(gen.draft.title, gen.draft.category);
          usedSvgCover = true;
        } else {
          const cov = await generateCoverWithSmartFallback({
            config,
            title: gen.draft.title,
            category: gen.draft.category,
            imagePrompt: gen.draft.imagePrompt,
          });
          image = cov.dataUrl;
          usedSvgCover = cov.isSvgFallback;
        }
      }

      const uniqueSlug = await deduplicateBlogSlug(gen.draft.slug || gen.draft.title);
      return NextResponse.json({
        success: true,
        message: 'Draft preview ready.',
        data: {
          ...gen.draft,
          slug: uniqueSlug,
          image,
          published: false,
          featured: false,
          usedModel: gen.usedModel,
          usedFallback: gen.usedFallback,
          usedSvgCover,
        },
      });
    }

    const saved = await publishTopicWithSmartAI({
      topic,
      category,
      instructions,
      publishMode: mode,
      customImageUrl,
      skipAiImage,
    });

    return NextResponse.json({
      success: true,
      message: saved.published
        ? `Published "${saved.title}" live to /blog/${saved.slug}!`
        : `Saved draft "${saved.title}".`,
      data: saved,
    });
  } catch (error) {
    console.error('[AI One-Click Blog] Error:', error);
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to generate blog article.',
      },
      { status: 500 }
    );
  }
}
