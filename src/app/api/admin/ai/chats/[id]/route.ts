import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminAuth';
import {
  deleteChatSession,
  GeneratedBlogDraft,
  getChatSession,
  saveChatSession,
} from '@/lib/aiStorage';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdminSession(req);
    if (!admin) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    const { id } = await params;
    const chat = await getChatSession(id);
    if (!chat) {
      return NextResponse.json(
        { success: false, message: 'Chat session not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: chat });
  } catch (error) {
    console.error('[AI Chat ID GET] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to load chat session.' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdminSession(req);
    if (!admin) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    const { id } = await params;
    const chat = await getChatSession(id);
    if (!chat) {
      return NextResponse.json(
        { success: false, message: 'Chat session not found.' },
        { status: 404 }
      );
    }

    const body = await req.json();

    if (typeof body.title === 'string' && body.title.trim()) {
      chat.title = body.title.trim().slice(0, 100);
    }

    if (body.messageId && body.removeBlogDraft) {
      const targetMsg = chat.messages.find((m) => m.id === body.messageId);
      if (targetMsg) {
        const deletedTitle = targetMsg.blogDraft?.title;
        delete targetMsg.blogDraft;
        targetMsg.text = deletedTitle
          ? `Deleted generated article "${deletedTitle}". Enter a new prompt below to generate another version.`
          : 'Deleted generated article draft.';
      }
    } else if (body.messageId && body.blogDraftPatch && typeof body.blogDraftPatch === 'object') {
      const targetMsg = chat.messages.find((m) => m.id === body.messageId);
      if (targetMsg && targetMsg.blogDraft) {
        targetMsg.blogDraft = {
          ...targetMsg.blogDraft,
          ...(body.blogDraftPatch as Partial<GeneratedBlogDraft>),
        };
      }
    }

    const summary = await saveChatSession(chat);
    return NextResponse.json({
      success: true,
      data: { session: chat, summary },
    });
  } catch (error) {
    console.error('[AI Chat ID PATCH] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to update chat session.' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdminSession(req);
    if (!admin) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    const { id } = await params;
    await deleteChatSession(id);
    return NextResponse.json({
      success: true,
      message: 'Chat session deleted.',
    });
  } catch (error) {
    console.error('[AI Chat ID DELETE] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to delete chat session.' },
      { status: 500 }
    );
  }
}
