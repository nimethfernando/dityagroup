import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminAuth';
import {
  AIProvider,
  clearAIConfig,
  decryptSecret,
  encryptSecret,
  getAIConfig,
  getPublicAIConfig,
  maskApiKey,
  saveAIConfig,
} from '@/lib/aiStorage';
import { validateAndDiscoverModels } from '@/lib/aiClient';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const VALID_PROVIDERS: AIProvider[] = ['gemini', 'openai', 'openrouter', 'custom'];

export async function GET(req: NextRequest) {
  try {
    const session = await requireAdminSession(req);
    if (!session) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    const publicConfig = await getPublicAIConfig();
    return NextResponse.json({ success: true, data: publicConfig });
  } catch (error) {
    console.error('[AI Config GET] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to load AI configuration.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireAdminSession(req);
    if (!session) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const rawProvider = String(body.provider || 'gemini').toLowerCase() as AIProvider;
    const provider: AIProvider = VALID_PROVIDERS.includes(rawProvider)
      ? rawProvider
      : 'gemini';

    const incomingKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : '';
    const requestedTextModel =
      typeof body.textModel === 'string' ? body.textModel.trim() : '';
    const requestedImageModel =
      typeof body.imageModel === 'string' ? body.imageModel.trim() : '';
    const testOnly = Boolean(body.testOnly);

    const existing = await getAIConfig();
    let effectiveApiKey = incomingKey;

    if (!effectiveApiKey) {
      if (existing && existing.provider === provider && existing.encryptedApiKey) {
        effectiveApiKey = decryptSecret(existing.encryptedApiKey);
      }
    }

    if (!effectiveApiKey) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid AI API key.' },
        { status: 400 }
      );
    }

    // Validate key against the provider and discover live supported models
    const discovery = await validateAndDiscoverModels(
      provider,
      effectiveApiKey,
      baseUrl || existing?.baseUrl
    );

    if (testOnly) {
      return NextResponse.json({
        success: true,
        message: discovery.message || 'API key verified successfully.',
        data: {
          provider,
          textModels: discovery.textModels,
          imageModels: discovery.imageModels,
          recommendedTextModel: discovery.recommendedTextModel,
          recommendedImageModel: discovery.recommendedImageModel,
        },
      });
    }

    const finalTextModel = requestedTextModel || discovery.recommendedTextModel;
    const finalImageModel = requestedImageModel || discovery.recommendedImageModel;

    const record = {
      provider,
      encryptedApiKey: encryptSecret(effectiveApiKey),
      keyHint: maskApiKey(effectiveApiKey),
      baseUrl: provider === 'custom' ? baseUrl : provider === 'openrouter' ? 'https://openrouter.ai/api/v1' : '',
      textModel: finalTextModel,
      imageModel: finalImageModel,
      availableTextModels: Array.from(new Set([finalTextModel, ...discovery.textModels])),
      availableImageModels: Array.from(new Set([finalImageModel, ...discovery.imageModels])),
      updatedAt: new Date().toISOString(),
      updatedBy: session.email || 'admin',
    };

    await saveAIConfig(record);
    const publicConfig = await getPublicAIConfig();

    return NextResponse.json({
      success: true,
      message: discovery.message || 'AI API key encrypted and saved. Redirecting to AI Studio...',
      redirectTo: '/admin/ai',
      data: publicConfig,
    });
  } catch (error: unknown) {
    console.error('[AI Config POST] Error:', error);
    const message =
      error instanceof Error
        ? error.message
        : 'Failed to validate or save AI configuration.';
    return NextResponse.json({ success: false, message }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await requireAdminSession(req);
    if (!session) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    await clearAIConfig();
    return NextResponse.json({
      success: true,
      message: 'AI API key removed successfully.',
      redirectTo: '/admin/ai/setup',
    });
  } catch (error) {
    console.error('[AI Config DELETE] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to remove AI configuration.' },
      { status: 500 }
    );
  }
}
