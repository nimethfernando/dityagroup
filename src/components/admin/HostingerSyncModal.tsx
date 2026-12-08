'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  KeyRound,
  Rocket,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { PublicDeployConfig, WorkflowRunStatus } from '@/lib/hostingerSync';

interface HostingerSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStatusChange?: (configured: boolean, latestRun: WorkflowRunStatus | null) => void;
}

export default function HostingerSyncModal({
  isOpen,
  onClose,
  onStatusChange,
}: HostingerSyncModalProps) {
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<PublicDeployConfig | null>(null);
  const [latestRun, setLatestRun] = useState<WorkflowRunStatus | null>(null);
  const [actionsUrl, setActionsUrl] = useState('https://github.com/nimethfernando/dityagroup/actions');

  const [token, setToken] = useState('');
  const [repo, setRepo] = useState('nimethfernando/dityagroup');
  const [branch, setBranch] = useState('main');
  const [autoSync, setAutoSync] = useState(true);

  const [saving, setSaving] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/deploy-hostinger', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        const cfg = json.data.config as PublicDeployConfig;
        const run = (json.data.latestRun || null) as WorkflowRunStatus | null;
        setConfig(cfg);
        setLatestRun(run);
        if (json.data.actionsUrl) setActionsUrl(json.data.actionsUrl);
        setRepo(cfg.repo || 'nimethfernando/dityagroup');
        setBranch(cfg.branch || 'main');
        setAutoSync(cfg.autoSync !== false);
        onStatusChange?.(cfg.configured, run);
      }
    } catch {
      setMessage({ type: 'error', text: 'Failed to check Hostinger sync status.' });
    } finally {
      setLoading(false);
    }
  }, [onStatusChange]);

  useEffect(() => {
    if (isOpen) {
      setMessage(null);
      setToken('');
      fetchStatus();
    }
  }, [isOpen, fetchStatus]);

  if (!isOpen) return null;

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    if (!config?.configured && !token.trim()) {
      setMessage({
        type: 'error',
        text: 'Please paste a GitHub Personal Access Token with workflow permissions.',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/admin/deploy-hostinger', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: token.trim() || undefined,
          repo: repo.trim(),
          branch: branch.trim(),
          autoSync,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setToken('');
        setMessage({ type: 'success', text: json.message || 'Settings saved!' });
        await fetchStatus();
      } else {
        setMessage({ type: 'error', text: json.message || 'Failed to save settings.' });
      }
    } catch {
      setMessage({ type: 'error', text: 'Network error saving deploy settings.' });
    } finally {
      setSaving(false);
    }
  };

  const handleTriggerDeploy = async () => {
    setMessage(null);
    setTriggering(true);
    try {
      const res = await fetch('/api/admin/deploy-hostinger', { method: 'POST' });
      const json = await res.json();
      if (res.ok && json.success) {
        setMessage({
          type: 'success',
          text: json.message || 'Hostinger rebuild & FTP deploy started!',
        });
        setTimeout(() => {
          fetchStatus();
        }, 1800);
      } else {
        setMessage({ type: 'error', text: json.message || 'Could not start deploy.' });
      }
    } catch {
      setMessage({ type: 'error', text: 'Network error triggering Hostinger deploy.' });
    } finally {
      setTriggering(false);
    }
  };

  const handleClearToken = async () => {
    if (!confirm('Remove the saved GitHub deploy token from the Admin database?')) return;
    setSaving(true);
    try {
      await fetch('/api/admin/deploy-hostinger', { method: 'DELETE' });
      setMessage({ type: 'success', text: 'Deploy token removed.' });
      await fetchStatus();
    } finally {
      setSaving(false);
    }
  };

  const runBadge = latestRun
    ? latestRun.status === 'completed'
      ? latestRun.conclusion === 'success'
        ? { label: 'Live & Synced', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
        : { label: `Last Run: ${latestRun.conclusion || 'failed'}`, cls: 'bg-red-50 text-red-700 border-red-200' }
      : { label: 'Deploying to Hostinger...', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
      <div className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-[#061A17] rounded-2xl p-6 sm:p-7 shadow-2xl border border-gray-200 dark:border-white/10 text-gray-800 dark:text-gray-100">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 text-gray-400 hover:text-gray-700 dark:hover:text-white p-1 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center space-x-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 text-[#059669] dark:text-emerald-400 flex items-center justify-center">
            <Rocket className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#041614] dark:text-white">
              Hostinger Live Sync
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Publish blog & CMS updates automatically to dityagroup.com
            </p>
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center space-y-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#059669] mx-auto" />
            <p className="text-xs text-gray-500">Checking GitHub Actions status...</p>
          </div>
        ) : (
          <div className="space-y-5 text-xs">
            {message && (
              <div
                className={`p-3 rounded-xl border flex items-start space-x-2 font-semibold ${
                  message.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300'
                }`}
              >
                {message.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#059669]" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                )}
                <span>{message.text}</span>
              </div>
            )}

            {/* Status & Manual Sync Box */}
            <div className="p-4 rounded-xl bg-gray-50 dark:bg-[#030F0E] border border-gray-200 dark:border-white/10 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#041614] dark:text-white">
                  Deployment Status
                </span>
                {runBadge && (
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${runBadge.cls}`}>
                    {runBadge.label}
                  </span>
                )}
              </div>

              {latestRun && (
                <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
                  <span>
                    Updated:{' '}
                    {new Date(latestRun.updatedAt).toLocaleString()}
                  </span>
                  <a
                    href={latestRun.htmlUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#059669] dark:text-emerald-400 hover:underline inline-flex items-center space-x-1 font-semibold"
                  >
                    <span>View Log</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleTriggerDeploy}
                  disabled={triggering || !config?.configured}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold inline-flex items-center justify-center space-x-2 shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {triggering ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>{triggering ? 'Triggering Build...' : 'Publish & Sync to Hostinger Now'}</span>
                </button>

                <a
                  href={actionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2.5 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-[#061A17] hover:border-[#059669] font-bold text-gray-700 dark:text-gray-200 inline-flex items-center space-x-1"
                >
                  <span>Actions</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>

            {/* Settings Form */}
            <form onSubmit={handleSaveSettings} className="space-y-3.5 pt-2 border-t border-gray-100 dark:border-white/10">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#041614] dark:text-white uppercase tracking-wider text-[11px]">
                  Auto-Sync Configuration
                </span>
                {config?.configured && (
                  <span className="inline-flex items-center space-x-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {config.source === 'env'
                        ? 'Loaded from Vercel Env'
                        : `Saved (${config.tokenHint})`}
                    </span>
                  </span>
                )}
              </div>

              <div>
                <label className="block font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  GitHub Deploy Token (with Actions / workflow permission)
                </label>
                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder={
                      config?.configured
                        ? 'Leave blank to keep existing token...'
                        : 'github_pat_... or ghp_...'
                    }
                    className="w-full pl-9 pr-3 py-2 border border-gray-300 dark:border-white/15 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white rounded-xl font-mono focus:outline-none focus:border-[#059669]"
                  />
                </div>
                <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-1">
                  Encrypted at rest in DB (or set <code className="font-mono">GITHUB_DEPLOY_TOKEN</code> in Vercel Environment Variables).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 dark:text-gray-300 mb-1">
                    GitHub Repository
                  </label>
                  <input
                    type="text"
                    value={repo}
                    onChange={(e) => setRepo(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-white/15 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white rounded-xl font-mono focus:outline-none focus:border-[#059669]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 dark:text-gray-300 mb-1">
                    Branch
                  </label>
                  <input
                    type="text"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-white/15 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white rounded-xl font-mono focus:outline-none focus:border-[#059669]"
                  />
                </div>
              </div>

              <label className="flex items-center space-x-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={autoSync}
                  onChange={(e) => setAutoSync(e.target.checked)}
                  className="rounded border-gray-300 text-[#059669] focus:ring-[#059669]"
                />
                <span className="font-semibold text-gray-700 dark:text-gray-200">
                  Automatically rebuild & deploy Hostinger when blogs or pages change
                </span>
              </label>

              <div className="flex items-center justify-between pt-2">
                {config?.source === 'database' ? (
                  <button
                    type="button"
                    onClick={handleClearToken}
                    disabled={saving}
                    className="px-3 py-2 rounded-xl border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 font-bold inline-flex items-center space-x-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Token</span>
                  </button>
                ) : (
                  <div />
                )}

                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#041614] dark:bg-white/15 hover:opacity-90 text-white font-bold inline-flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Sync Settings</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
