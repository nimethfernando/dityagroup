import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminAuth';
import {
  ChatSession,
  listChatSessions,
  saveChatSession,
} from '@/lib/aiStorage';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await requireAdminSession(req);
    if (!session) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    const sessions = await listChatSessions();
    return NextResponse.json({ success: true, data: sessions });
  } catch (error) {
    console.error('[AI Chats GET] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to load chat history.' },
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

    const body = await req.json().catch(() => ({}));
    const title =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 80)
        : 'New AI Session';

    const now = new Date().toISOString();
    const newSession: ChatSession = {
      id: `chat_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      title,
      messages: [],
      createdAt: now,
      updatedAt: now,
    };

    const summary = await saveChatSession(newSession);
    return NextResponse.json({
      success: true,
      data: { session: newSession, summary },
    });
  } catch (error) {
    console.error('[AI Chats POST] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to create chat session.' },
      { status: 500 }
    );
  }
}
