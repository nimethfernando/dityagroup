import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminAuth';
import {
  ChatMessage,
  ChatSession,
  decryptSecret,
  GeneratedBlogDraft,
  getAIConfig,
  getChatSession,
  saveChatSession,
} from '@/lib/aiStorage';
import { generateBlogWithSmartFallback, generateTextOrBlog } from '@/lib/aiClient';
import { getRecentBlogTitles } from '@/lib/blogAiServer';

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

    const config = await getAIConfig();
    const apiKey = config?.encryptedApiKey ? decryptSecret(config.encryptedApiKey) : '';

    if (!config || !apiKey) {
      return NextResponse.json(
        {
          success: false,
          needsSetup: true,
          redirectTo: '/admin/ai/setup',
          message: 'Please configure your AI API key first.',
        },
        { status: 400 }
      );
    }

    const body = await req.json();
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    const mode: 'blog' | 'chat' = body.mode === 'chat' ? 'chat' : 'blog';
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
    const requestedModel =
      typeof body.model === 'string' && body.model.trim()
        ? body.model.trim()
        : config.textModel;

    if (!prompt) {
      return NextResponse.json(
        { success: false, message: 'Please enter a prompt or blog topic.' },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    let chat: ChatSession | null = sessionId ? await getChatSession(sessionId) : null;

    if (!chat) {
      chat = {
        id: `chat_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        title: prompt.slice(0, 65),
        messages: [],
        createdAt: now,
        updatedAt: now,
      };
    }

    // Find the most recent blog draft in this session so follow-up prompts can refine it
    let latestBlogDraft: GeneratedBlogDraft | null = null;
    for (let i = chat.messages.length - 1; i >= 0; i--) {
      if (chat.messages[i].blogDraft) {
        latestBlogDraft = chat.messages[i].blogDraft || null;
        break;
      }
    }

    const userMessage: ChatMessage = {
      id: `msg_${Date.now()}_u_${crypto.randomBytes(3).toString('hex')}`,
      role: 'user',
      mode,
      text: prompt,
      createdAt: now,
    };

    const recentTitles = await getRecentBlogTitles(20);
    let result: { assistantText: string; blogDraft?: GeneratedBlogDraft; usedModel: string };
    if (mode === 'blog') {
      const smart = await generateBlogWithSmartFallback({
        config,
        prompt,
        history: chat.messages,
        activeBlogDraft: latestBlogDraft,
        recentTitles,
      });
      result = {
        assistantText: smart.usedFallback
          ? 'Generated using Ditya Editorial Fallback Engine because live AI models were temporarily unavailable. Feel free to customize and publish.'
          : `I have crafted your article "${smart.draft.title}" (checked against recent articles to avoid duplication).`,
        blogDraft: smart.draft,
        usedModel: smart.usedModel,
      };
    } else {
      result = await generateTextOrBlog({
        provider: config.provider,
        apiKey,
        baseUrl: config.baseUrl,
        textModel: requestedModel,
        availableTextModels: config.availableTextModels,
        mode,
        prompt,
        history: chat.messages,
        activeBlogDraft: latestBlogDraft,
        recentTitles,
      });
    }

    const assistantMessage: ChatMessage = {
      id: `msg_${Date.now()}_a_${crypto.randomBytes(3).toString('hex')}`,
      role: 'assistant',
      mode,
      text: result.assistantText,
      blogDraft: result.blogDraft,
      createdAt: new Date().toISOString(),
    };

    chat.messages.push(userMessage, assistantMessage);

    // Give the session a smart, readable title on the first exchange
    if (chat.messages.length <= 2 || chat.title === 'New AI Session') {
      chat.title = (result.blogDraft?.title || prompt).slice(0, 75);
    }

    const summary = await saveChatSession(chat);

    return NextResponse.json({
      success: true,
      data: {
        session: chat,
        summary,
        userMessage,
        assistantMessage,
        usedModel: result.usedModel,
      },
    });
  } catch (error: unknown) {
    console.error('[AI Chat POST] Error:', error);
    const message =
      error instanceof Error
        ? error.message
        : 'AI generation failed. Please verify your API key and quota.';
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
