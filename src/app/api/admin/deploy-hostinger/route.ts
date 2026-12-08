import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminAuth';
import {
  clearDeployConfig,
  getHostingerDeployStatus,
  saveDeployConfig,
  triggerHostingerDeploy,
} from '@/lib/hostingerSync';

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

    const status = await getHostingerDeployStatus();
    return NextResponse.json({ success: true, data: status });
  } catch (error) {
    console.error('[DeployHostinger GET] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to inspect Hostinger sync status.' },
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

    const result = await triggerHostingerDeploy('manual_admin', { force: true });
    if (!result.triggered) {
      return NextResponse.json(
        { success: false, needsSetup: result.reason === 'missing_token', message: result.message },
        { status: result.reason === 'missing_token' ? 400 : 502 }
      );
    }

    const status = await getHostingerDeployStatus();
    return NextResponse.json({
      success: true,
      message: result.message,
      data: status,
    });
  } catch (error) {
    console.error('[DeployHostinger POST] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to trigger Hostinger deploy.' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const admin = await requireAdminSession(req);
    if (!admin) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const repo = typeof body.repo === 'string' ? body.repo.trim() : undefined;
    const branch = typeof body.branch === 'string' ? body.branch.trim() : undefined;
    const autoSync = typeof body.autoSync === 'boolean' ? body.autoSync : undefined;

    if (repo && !/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(repo)) {
      return NextResponse.json(
        { success: false, message: 'Repository must be in owner/repo format (e.g. nimethfernando/dityagroup).' },
        { status: 400 }
      );
    }

    const saved = await saveDeployConfig({ token: token || undefined, repo, branch, autoSync });
    return NextResponse.json({
      success: true,
      message: 'Hostinger sync settings saved securely.',
      data: saved,
    });
  } catch (error) {
    console.error('[DeployHostinger PUT] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to save Hostinger sync settings.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await requireAdminSession(req);
    if (!admin) {
      return NextResponse.json(
        { success: false, message: 'Administrator authentication required.' },
        { status: 401 }
      );
    }

    await clearDeployConfig();
    return NextResponse.json({
      success: true,
      message: 'Saved GitHub deploy token removed.',
    });
  } catch (error) {
    console.error('[DeployHostinger DELETE] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to clear deploy settings.' },
      { status: 500 }
    );
  }
}
