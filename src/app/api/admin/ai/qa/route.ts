import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdminSession } from '@/lib/adminAuth';
import { prisma } from '@/lib/prisma';
import { getAIConfig, getIntegrationsConfig, saveBlogExtendedMeta } from '@/lib/aiStorage';
import {
  extractCleanBlogSubject,
  generateCoverWithSmartFallback,
  generateQaAnswerWithFallback,
  generateQaQuestionsWithFallback,
  interpolateBlogTokens,
} from '@/lib/aiClient';
import { deduplicateBlogSlug, encodeTakeaways } from '@/lib/blogAiServer';
import { invalidateBlogCache } from '@/lib/getBlogs';
import { triggerHostingerDeploy } from '@/lib/hostingerSync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface QaQueueInputItem {
  question: string;
  shortAnswer: string;
  detailedAnswer: string;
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
    const config = await getAIConfig();

    if (action === 'questions') {
      const subject = String(body.subject || '').trim();
      if (!subject) {
        return NextResponse.json(
          { success: false, message: 'Please choose or enter a subject.' },
          { status: 400 }
        );
      }
      const res = await generateQaQuestionsWithFallback(config, subject);
      return NextResponse.json({ success: true, data: res });
    }

    if (action === 'answer') {
      const subject = String(body.subject || '').trim();
      const question = String(body.question || '').trim();
      if (!subject || !question) {
        return NextResponse.json(
          { success: false, message: 'Subject and question are required.' },
          { status: 400 }
        );
      }
      const res = await generateQaAnswerWithFallback(config, subject, question);
      return NextResponse.json({ success: true, data: res });
    }

    if (action === 'build') {
      const subject = String(body.subject || 'Executive Advisory Guide').trim();
      const category = String(body.category || 'Business & Wealth').trim() || 'Business & Wealth';
      const qaItems: QaQueueInputItem[] = Array.isArray(body.qaItems) ? body.qaItems : [];
      const publishMode =
        body.publishMode === 'publish'
          ? 'publish'
          : body.publishMode === 'draft'
          ? 'draft'
          : 'preview';
      const customImageUrl =
        typeof body.customImageUrl === 'string' ? body.customImageUrl.trim() : '';

      if (qaItems.length === 0) {
        return NextResponse.json(
          { success: false, message: 'Add at least 1 question & answer to your queue before building.' },
          { status: 400 }
        );
      }

      const cleanSubject = extractCleanBlogSubject(subject);
      const title = `${cleanSubject}: Complete Executive Q&A Guide`.slice(0, 82);
      const intro = `Navigating ${cleanSubject} raises important strategic and practical questions for leaders and decision-makers. In this curated Ditya Group briefing, we bring together the top ${qaItems.length} questions asked by our clients—paired with concise summaries and actionable deep dives.`;

      const sections = [intro];
      const takeaways: string[] = [];

      qaItems.forEach((qa, idx) => {
        const q = String(qa.question || 'Question').trim();
        const short = String(qa.shortAnswer || '').trim();
        const detailed = String(qa.detailedAnswer || '').trim();
        sections.push(`${idx + 1}. ${q}\nQuick Takeaway: ${short}\n\n${detailed}`);
        if (takeaways.length < 5 && short) {
          takeaways.push(short);
        }
      });

      sections.push(
        `Need personalized 1-on-1 clarity around ${cleanSubject}? Contact our senior advisory team at groupditya@gmail.com to book your private consultation.`
      );

      const integrations = await getIntegrationsConfig();
      const rawContent = sections.join('\n\n');
      const content = interpolateBlogTokens(rawContent, integrations.tokens);
      const words = content.split(/\s+/).filter(Boolean).length;
      const readTime = `${Math.max(3, Math.min(15, Math.round(words / 180) || 5))} min read`;
      const excerpt = interpolateBlogTokens(
        `Practical client questions and clear answers on ${cleanSubject} curated into a single actionable guide by Ditya Group.`,
        integrations.tokens
      );
      const faqs = qaItems.map((qa) => ({
        question: interpolateBlogTokens(String(qa.question || '').trim(), integrations.tokens),
        answer: interpolateBlogTokens(
          [String(qa.shortAnswer || '').trim(), String(qa.detailedAnswer || '').trim()]
            .filter(Boolean)
            .join('\n\n'),
          integrations.tokens
        ),
      }));

      let image = customImageUrl;
      if (!image) {
        const cov = await generateCoverWithSmartFallback({
          config,
          title,
          category,
        });
        image = cov.dataUrl;
      }

      const baseSlug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '')
        .slice(0, 90);
      const uniqueSlug = await deduplicateBlogSlug(baseSlug || `ditya-qa-${Date.now()}`);

      if (publishMode === 'preview' || !process.env.DATABASE_URL) {
        return NextResponse.json({
          success: true,
          data: {
            title,
            slug: uniqueSlug,
            category,
            readTime,
            authorName: 'Ditya Group Editorial',
            excerpt,
            takeaways,
            faqs,
            content,
            image,
            published: false,
            featured: false,
          },
        });
      }

      const isPub = publishMode === 'publish';
      const created = await prisma.blog.create({
        data: {
          title,
          slug: uniqueSlug,
          excerpt,
          content,
          takeaways: encodeTakeaways(takeaways),
          category,
          readTime,
          authorName: 'Ditya Group Editorial',
          image,
          published: isPub,
          featured: false,
        },
      });

      await saveBlogExtendedMeta(created.slug, { faqs }).catch(() => {});

      if (isPub) {
        invalidateBlogCache(created.slug);
        try {
          revalidatePath('/');
          revalidatePath('/blog');
          revalidatePath(`/blog/${created.slug}`);
        } catch {
          // ignore
        }
        triggerHostingerDeploy(`blog:qa:${created.slug}`).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        message: isPub
          ? `Q&A Guide published live to /blog/${created.slug}!`
          : 'Q&A Guide saved to Drafts.',
        data: { ...created, takeaways, faqs },
      });
    }

    return NextResponse.json({ success: false, message: 'Invalid Q&A action.' }, { status: 400 });
  } catch (error) {
    console.error('[AI Q&A Studio] Error:', error);
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : 'Q&A Studio request failed.',
      },
      { status: 500 }
    );
  }
}
