import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminAuth';
import {
  encryptSecret,
  getIntegrationsConfig,
  getPublicIntegrationsConfig,
  maskApiKey,
  saveIntegrationsConfig,
} from '@/lib/aiStorage';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const admin = await requireAdminSession(req);
    if (!admin) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }
    const pub = await getPublicIntegrationsConfig(true);
    return NextResponse.json({ success: true, data: pub });
  } catch (error) {
    console.error('[AI Integrations GET] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to load integrations settings.' },
      { status: 500 }
    );
  }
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
    const cur = await getIntegrationsConfig(true);

    if (body.clearFinnhub) {
      delete cur.encryptedFinnhubKey;
      delete cur.finnhubKeyHint;
    } else if (typeof body.finnhubApiKey === 'string' && body.finnhubApiKey.trim()) {
      const k = body.finnhubApiKey.trim();
      cur.encryptedFinnhubKey = encryptSecret(k);
      cur.finnhubKeyHint = maskApiKey(k);
    }

    if (body.clearAlphaVantage) {
      delete cur.encryptedAlphaVantageKey;
      delete cur.alphaVantageKeyHint;
    } else if (
      typeof body.alphaVantageApiKey === 'string' &&
      body.alphaVantageApiKey.trim()
    ) {
      const k = body.alphaVantageApiKey.trim();
      cur.encryptedAlphaVantageKey = encryptSecret(k);
      cur.alphaVantageKeyHint = maskApiKey(k);
    }

    if (Array.isArray(body.rssFeedUrls)) {
      const cleanedFeeds = body.rssFeedUrls
        .map((u: unknown) => String(u || '').trim())
        .filter(Boolean);
      if (cleanedFeeds.length > 0) cur.rssFeedUrls = cleanedFeeds;
    }

    if (typeof body.enableNewsContextInAi === 'boolean') {
      cur.enableNewsContextInAi = body.enableNewsContextInAi;
    }

    if (body.tokens && typeof body.tokens === 'object' && !Array.isArray(body.tokens)) {
      const cleanTokens: Record<string, string> = {};
      for (const [k, v] of Object.entries(body.tokens as Record<string, unknown>)) {
        const key = String(k || '')
          .trim()
          .replace(/[^a-zA-Z0-9_.-]/g, '_')
          .toLowerCase();
        if (key && v !== null && v !== undefined) {
          cleanTokens[key] = String(v).trim();
        }
      }
      cur.tokens = cleanTokens;
    }

    await saveIntegrationsConfig(cur);
    return NextResponse.json({
      success: true,
      message: 'Market providers, RSS feeds, and dynamic {{tokens}} saved!',
      data: await getPublicIntegrationsConfig(true),
    });
  } catch (error) {
    console.error('[AI Integrations POST] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to save integration settings.' },
      { status: 500 }
    );
  }
}
