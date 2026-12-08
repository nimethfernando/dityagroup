import fs from 'fs';
import os from 'os';
import path from 'path';
import { prisma } from '@/lib/prisma';
import { decryptSecret, encryptSecret, maskApiKey } from '@/lib/aiStorage';

export const DEPLOY_CONFIG_SLUG = 'admin_deploy_config';
const DEFAULT_REPO = 'nimethfernando/dityagroup';
const DEFAULT_BRANCH = 'main';
const WORKFLOW_FILE = 'deploy-hostinger.yml';
const FALLBACK_FILE = path.join(os.tmpdir(), 'ditya_deploy_config.json');

export interface DeployConfigRecord {
  encryptedToken: string;
  tokenHint: string;
  repo: string;
  branch: string;
  autoSync: boolean;
  updatedAt: string;
}

export interface PublicDeployConfig {
  configured: boolean;
  source: 'env' | 'database' | 'none';
  tokenHint: string;
  repo: string;
  branch: string;
  autoSync: boolean;
  updatedAt: string | null;
}

export interface DeployTriggerResult {
  triggered: boolean;
  skipped?: boolean;
  reason?: string;
  message: string;
}

export interface WorkflowRunStatus {
  id: number;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
}

let memConfig: DeployConfigRecord | null = null;

async function readDeployRecord(forceRefresh = false): Promise<DeployConfigRecord | null> {
  if (!forceRefresh && memConfig) return memConfig;

  if (process.env.DATABASE_URL) {
    try {
      const dbPromise = prisma.pageContent.findUnique({
        where: { slug: DEPLOY_CONFIG_SLUG },
      });
      const timeoutPromise = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), 5000)
      );
      const row = await Promise.race([dbPromise, timeoutPromise]);
      if (row?.data) {
        const parsed = JSON.parse(row.data) as DeployConfigRecord;
        memConfig = parsed;
        try {
          fs.writeFileSync(FALLBACK_FILE, row.data, 'utf8');
        } catch {
          // ignore
        }
        return parsed;
      }
    } catch (err) {
      console.warn('[HostingerSync] DB read failed:', err);
    }
  }

  try {
    if (fs.existsSync(FALLBACK_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FALLBACK_FILE, 'utf8')) as DeployConfigRecord;
      memConfig = parsed;
      return parsed;
    }
  } catch {
    // ignore
  }

  return null;
}

async function resolveEffectiveCredentials(): Promise<{
  token: string;
  repo: string;
  branch: string;
  autoSync: boolean;
  source: 'env' | 'database' | 'none';
  tokenHint: string;
  updatedAt: string | null;
}> {
  const envToken = (process.env.GITHUB_DEPLOY_TOKEN || '').trim();
  const envRepo = (process.env.GITHUB_DEPLOY_REPO || '').trim();
  const envBranch = (process.env.GITHUB_DEPLOY_BRANCH || '').trim();

  const dbRecord = await readDeployRecord();

  if (envToken) {
    return {
      token: envToken,
      repo: envRepo || dbRecord?.repo || DEFAULT_REPO,
      branch: envBranch || dbRecord?.branch || DEFAULT_BRANCH,
      autoSync: dbRecord ? dbRecord.autoSync !== false : true,
      source: 'env',
      tokenHint: maskApiKey(envToken),
      updatedAt: dbRecord?.updatedAt || null,
    };
  }

  if (dbRecord?.encryptedToken) {
    const decrypted = decryptSecret(dbRecord.encryptedToken);
    if (decrypted) {
      return {
        token: decrypted,
        repo: dbRecord.repo || DEFAULT_REPO,
        branch: dbRecord.branch || DEFAULT_BRANCH,
        autoSync: dbRecord.autoSync !== false,
        source: 'database',
        tokenHint: dbRecord.tokenHint || maskApiKey(decrypted),
        updatedAt: dbRecord.updatedAt || null,
      };
    }
  }

  return {
    token: '',
    repo: envRepo || dbRecord?.repo || DEFAULT_REPO,
    branch: envBranch || dbRecord?.branch || DEFAULT_BRANCH,
    autoSync: true,
    source: 'none',
    tokenHint: '',
    updatedAt: null,
  };
}

export async function getPublicDeployConfig(): Promise<PublicDeployConfig> {
  const creds = await resolveEffectiveCredentials();
  return {
    configured: Boolean(creds.token),
    source: creds.source,
    tokenHint: creds.tokenHint,
    repo: creds.repo,
    branch: creds.branch,
    autoSync: creds.autoSync,
    updatedAt: creds.updatedAt,
  };
}

export async function saveDeployConfig(params: {
  token?: string;
  repo?: string;
  branch?: string;
  autoSync?: boolean;
}): Promise<PublicDeployConfig> {
  const existing = await readDeployRecord(true);
  const cleanToken = (params.token || '').trim();
  let encryptedToken = existing?.encryptedToken || '';
  let tokenHint = existing?.tokenHint || '';

  if (cleanToken) {
    encryptedToken = encryptSecret(cleanToken);
    tokenHint = maskApiKey(cleanToken);
  }

  const record: DeployConfigRecord = {
    encryptedToken,
    tokenHint,
    repo: (params.repo || existing?.repo || DEFAULT_REPO).trim(),
    branch: (params.branch || existing?.branch || DEFAULT_BRANCH).trim(),
    autoSync: params.autoSync !== undefined ? params.autoSync : existing?.autoSync ?? true,
    updatedAt: new Date().toISOString(),
  };

  memConfig = record;
  const jsonStr = JSON.stringify(record);

  try {
    fs.writeFileSync(FALLBACK_FILE, jsonStr, 'utf8');
  } catch {
    // ignore
  }

  if (process.env.DATABASE_URL) {
    await prisma.pageContent.upsert({
      where: { slug: DEPLOY_CONFIG_SLUG },
      create: {
        slug: DEPLOY_CONFIG_SLUG,
        title: 'Admin Hostinger Sync Configuration',
        data: jsonStr,
      },
      update: {
        data: jsonStr,
      },
    });
  }

  return getPublicDeployConfig();
}

export async function clearDeployConfig(): Promise<void> {
  memConfig = null;
  try {
    if (fs.existsSync(FALLBACK_FILE)) fs.unlinkSync(FALLBACK_FILE);
  } catch {
    // ignore
  }
  if (process.env.DATABASE_URL) {
    try {
      await prisma.pageContent.delete({ where: { slug: DEPLOY_CONFIG_SLUG } });
    } catch {
      // ignore
    }
  }
}

/**
 * Trigger the GitHub Actions workflow (`deploy-hostinger.yml`) so Hostinger rebuilds
 * and deploys fresh static HTML with the latest MariaDB blogs and CMS content.
 */
export async function triggerHostingerDeploy(
  reason = 'manual',
  options?: { force?: boolean }
): Promise<DeployTriggerResult> {
  try {
    const creds = await resolveEffectiveCredentials();
    if (!creds.token) {
      return {
        triggered: false,
        skipped: true,
        reason: 'missing_token',
        message: 'Auto-sync is not configured yet (no GITHUB_DEPLOY_TOKEN saved).',
      };
    }

    if (!options?.force && !creds.autoSync) {
      return {
        triggered: false,
        skipped: true,
        reason: 'auto_sync_disabled',
        message: 'Automatic Hostinger sync on edit is paused.',
      };
    }

    const endpoint = `https://api.github.com/repos/${creds.repo}/actions/workflows/${WORKFLOW_FILE}/dispatches`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
          'User-Agent': 'DityaGroup-Admin-Portal',
        },
        body: JSON.stringify({ ref: creds.branch }),
        signal: controller.signal,
        cache: 'no-store',
      });

      if (res.status === 204 || res.ok) {
        console.log(`[HostingerSync] Triggered GitHub Actions deploy (${reason})`);
        return {
          triggered: true,
          message: 'Hostinger static rebuild & deploy started on GitHub Actions (~45s to go live).',
        };
      }

      const errData = await res.json().catch(() => ({}));
      const errMsg = errData?.message || `GitHub API returned HTTP ${res.status}`;
      console.warn(`[HostingerSync] Dispatch failed (${reason}):`, errMsg);
      return {
        triggered: false,
        message: `Could not trigger GitHub Actions deploy: ${errMsg}`,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.warn(`[HostingerSync] Error triggering deploy (${reason}):`, err);
    return {
      triggered: false,
      message: 'Failed to reach GitHub Actions API.',
    };
  }
}

export async function getHostingerDeployStatus(): Promise<{
  config: PublicDeployConfig;
  latestRun: WorkflowRunStatus | null;
  actionsUrl: string;
}> {
  const creds = await resolveEffectiveCredentials();
  const config: PublicDeployConfig = {
    configured: Boolean(creds.token),
    source: creds.source,
    tokenHint: creds.tokenHint,
    repo: creds.repo,
    branch: creds.branch,
    autoSync: creds.autoSync,
    updatedAt: creds.updatedAt,
  };
  const actionsUrl = `https://github.com/${creds.repo}/actions/workflows/${WORKFLOW_FILE}`;

  if (!creds.token) {
    return { config, latestRun: null, actionsUrl };
  }

  try {
    const res = await fetch(
      `https://api.github.com/repos/${creds.repo}/actions/workflows/${WORKFLOW_FILE}/runs?per_page=1`,
      {
        headers: {
          Authorization: `Bearer ${creds.token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'DityaGroup-Admin-Portal',
        },
        cache: 'no-store',
      }
    );

    if (!res.ok) {
      return { config, latestRun: null, actionsUrl };
    }

    const json = await res.json();
    const run = Array.isArray(json?.workflow_runs) ? json.workflow_runs[0] : null;
    if (!run) {
      return { config, latestRun: null, actionsUrl };
    }

    return {
      config,
      actionsUrl,
      latestRun: {
        id: run.id,
        status: run.status,
        conclusion: run.conclusion || null,
        htmlUrl: run.html_url || actionsUrl,
        createdAt: run.created_at,
        updatedAt: run.updated_at,
      },
    };
  } catch {
    return { config, latestRun: null, actionsUrl };
  }
}
