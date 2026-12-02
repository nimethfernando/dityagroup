import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminAuth';
import { getGeneratedImage } from '@/lib/aiStorage';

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
    const record = await getGeneratedImage(id);

    if (!record || !record.base64) {
      return NextResponse.json(
        { success: false, message: 'Image not found.' },
        { status: 404 }
      );
    }

    const buffer = Buffer.from(record.base64, 'base64');
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': record.mimeType || 'image/png',
        'Cache-Control': 'private, max-age=31536000, immutable',
        'Content-Length': String(buffer.length),
      },
    });
  } catch (error) {
    console.error('[AI Image GET] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to serve AI image.' },
      { status: 500 }
    );
  }
}
