import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminAuth';
import {
  ChatMessage,
  ChatSession,
  decryptSecret,
  getAIConfig,
  getChatSession,
  saveChatSession,
  saveGeneratedImage,
} from '@/lib/aiStorage';
import { generateAIImage } from '@/lib/aiClient';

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
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
    const attachToMessageId =
      typeof body.attachToMessageId === 'string' ? body.attachToMessageId.trim() : '';
    const rawAspect = String(body.aspectRatio || '16:9');
    const aspectRatio = (
      ['16:9', '1:1', '4:3', '9:16'].includes(rawAspect) ? rawAspect : '16:9'
    ) as '16:9' | '1:1' | '4:3' | '9:16';
    const style = typeof body.style === 'string' ? body.style.trim() : '';
    const requestedImageModel =
      typeof body.imageModel === 'string' && body.imageModel.trim()
        ? body.imageModel.trim()
        : config.imageModel;

    if (!prompt) {
      return NextResponse.json(
        { success: false, message: 'Please enter an image prompt.' },
        { status: 400 }
      );
    }

    const imgResult = await generateAIImage({
      provider: config.provider,
      apiKey,
      baseUrl: config.baseUrl,
      imageModel: requestedImageModel,
      availableImageModels: config.availableImageModels,
      prompt,
      aspectRatio,
      style,
    });

    const storedImage = await saveGeneratedImage({
      mimeType: imgResult.mimeType,
      base64: imgResult.base64,
      prompt,
    });

    const imageUrl = `/api/admin/ai/image/${storedImage.id}`;
    const now = new Date().toISOString();

    let chat: ChatSession | null = sessionId ? await getChatSession(sessionId) : null;
    if (!chat) {
      chat = {
        id: `chat_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        title: `Image: ${prompt.slice(0, 60)}`,
        messages: [],
        createdAt: now,
        updatedAt: now,
      };
    }

    // If generating a cover image for a specific blog draft in this session, attach it directly
    let attachedToBlogTitle = '';
    if (attachToMessageId) {
      const targetMsg = chat.messages.find((m) => m.id === attachToMessageId);
      if (targetMsg?.blogDraft) {
        targetMsg.blogDraft.imageUrl = imageUrl;
        attachedToBlogTitle = targetMsg.blogDraft.title;
      }
    }

    const userMessage: ChatMessage = {
      id: `msg_${Date.now()}_u_${crypto.randomBytes(3).toString('hex')}`,
      role: 'user',
      mode: 'image',
      text: attachedToBlogTitle
        ? `Generate cover image for "${attachedToBlogTitle}"`
        : prompt,
      imagePrompt: prompt,
      aspectRatio,
      createdAt: now,
    };

    const assistantMessage: ChatMessage = {
      id: `msg_${Date.now()}_a_${crypto.randomBytes(3).toString('hex')}`,
      role: 'assistant',
      mode: 'image',
      text: attachedToBlogTitle
        ? `Generated a custom ${aspectRatio} cover image and attached it to "${attachedToBlogTitle}".`
        : `Generated your ${aspectRatio} AI artwork using ${imgResult.usedModel}.`,
      imageUrl,
      imageId: storedImage.id,
      imagePrompt: prompt,
      aspectRatio,
      createdAt: new Date().toISOString(),
    };

    chat.messages.push(userMessage, assistantMessage);

    if (chat.messages.length <= 2 || chat.title === 'New AI Session') {
      chat.title = `Image: ${prompt.slice(0, 65)}`;
    }

    const summary = await saveChatSession(chat);

    return NextResponse.json({
      success: true,
      data: {
        session: chat,
        summary,
        imageId: storedImage.id,
        imageUrl,
        usedModel: imgResult.usedModel,
        userMessage,
        assistantMessage,
      },
    });
  } catch (error: unknown) {
    console.error('[AI Generate Image POST] Error:', error);
    const message =
      error instanceof Error
        ? error.message
        : 'AI image generation failed. Check that your API key supports image generation.';
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
