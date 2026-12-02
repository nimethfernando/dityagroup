import { NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { verifyAdminToken, ADMIN_COOKIE_NAME } from '@/lib/auth';

export interface AdminSessionPayload {
  email?: string;
  role?: string;
}

export async function requireAdminSession(
  req?: NextRequest
): Promise<AdminSessionPayload | null> {
  try {
    let token = req?.cookies?.get(ADMIN_COOKIE_NAME)?.value;
    if (!token) {
      const cookieStore = await cookies();
      token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
    }
    if (!token) return null;
    const payload = await verifyAdminToken(token);
    if (!payload) return null;
    return {
      email: typeof payload.email === 'string' ? payload.email : undefined,
      role: typeof payload.role === 'string' ? payload.role : undefined,
    };
  } catch {
    return null;
  }
}
