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
    const existing = await getAIConfig();

    if (body.testTarget === 'backup' && body.testOnly) {
      const bProv = (String(body.backupProvider || 'openai').toLowerCase() as AIProvider);
      const validBProv = VALID_PROVIDERS.includes(bProv) ? bProv : 'openai';
      let bKey = typeof body.backupApiKey === 'string' ? body.backupApiKey.trim() : '';
      if (!bKey && existing?.backupProvider === validBProv && existing?.encryptedBackupApiKey) {
        bKey = decryptSecret(existing.encryptedBackupApiKey);
      }
      if (!bKey) {
        return NextResponse.json({ success: false, message: 'Please enter a backup AI API key to verify.' }, { status: 400 });
      }
      const bDisc = await validateAndDiscoverModels(validBProv, bKey, typeof body.backupBaseUrl === 'string' ? body.backupBaseUrl : existing?.backupBaseUrl);
      return NextResponse.json({ success: true, message: bDisc.message, data: bDisc });
    }

    if (body.clearBackup && existing) {
      const cleaned = { ...existing };
      delete cleaned.backupProvider;
      delete cleaned.encryptedBackupApiKey;
      delete cleaned.backupKeyHint;
      delete cleaned.backupBaseUrl;
      delete cleaned.backupTextModel;
      delete cleaned.backupImageModel;
      cleaned.updatedAt = new Date().toISOString();
      await saveAIConfig(cleaned);
      return NextResponse.json({ success: true, message: 'Backup AI provider removed.', data: await getPublicAIConfig() });
    }

    const rawProvider = String(body.provider || existing?.provider || 'gemini').toLowerCase() as AIProvider;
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

    const record: Record<string, unknown> = {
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

    const incomingBackupKey = typeof body.backupApiKey === 'string' ? body.backupApiKey.trim() : '';
    const backupProvRaw = String(body.backupProvider || existing?.backupProvider || '').toLowerCase() as AIProvider;
    if (incomingBackupKey && VALID_PROVIDERS.includes(backupProvRaw)) {
      const bBase = typeof body.backupBaseUrl === 'string' ? body.backupBaseUrl.trim() : '';
      const bDisc = await validateAndDiscoverModels(backupProvRaw, incomingBackupKey, bBase);
      record.backupProvider = backupProvRaw;
      record.encryptedBackupApiKey = encryptSecret(incomingBackupKey);
      record.backupKeyHint = maskApiKey(incomingBackupKey);
      record.backupBaseUrl = backupProvRaw === 'custom' ? bBase : backupProvRaw === 'openrouter' ? 'https://openrouter.ai/api/v1' : '';
      record.backupTextModel = (typeof body.backupTextModel === 'string' ? body.backupTextModel.trim() : '') || bDisc.recommendedTextModel;
      record.backupImageModel = (typeof body.backupImageModel === 'string' ? body.backupImageModel.trim() : '') || bDisc.recommendedImageModel;
    } else if (existing?.encryptedBackupApiKey) {
      record.backupProvider = VALID_PROVIDERS.includes(backupProvRaw) ? backupProvRaw : existing.backupProvider;
      record.encryptedBackupApiKey = existing.encryptedBackupApiKey;
      record.backupKeyHint = existing.backupKeyHint;
      record.backupBaseUrl = typeof body.backupBaseUrl === 'string' ? body.backupBaseUrl.trim() : existing.backupBaseUrl;
      record.backupTextModel = typeof body.backupTextModel === 'string' ? body.backupTextModel.trim() : existing.backupTextModel;
      record.backupImageModel = typeof body.backupImageModel === 'string' ? body.backupImageModel.trim() : existing.backupImageModel;
    }

    await saveAIConfig(record as unknown as Parameters<typeof saveAIConfig>[0]);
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
