'use client';

import React, { useEffect, useState } from 'react';
import {
  Newspaper,
  KeyRound,
  Save,
  Loader2,
  Plus,
  Trash2,
  RefreshCw,
  Tag,
  CheckCircle2,
} from 'lucide-react';
import type { PublicIntegrationsConfig } from '@/lib/aiStorage';

interface BlogIntegrationsTokensPanelProps {
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

export default function BlogIntegrationsTokensPanel({
  onSuccess,
  onError,
}: BlogIntegrationsTokensPanelProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [config, setConfig] = useState<PublicIntegrationsConfig | null>(null);
  const [finnhubKey, setFinnhubKey] = useState('');
  const [alphaVantageKey, setAlphaVantageKey] = useState('');
  const [rssFeedsText, setRssFeedsText] = useState('');
  const [enableNewsContext, setEnableNewsContext] = useState(true);

  const [tokenRows, setTokenRows] = useState<{ key: string; value: string }[]>([]);
  const [newTokenKey, setNewTokenKey] = useState('');
  const [newTokenVal, setNewTokenVal] = useState('');

  const hydrate = (d: PublicIntegrationsConfig) => {
    setConfig(d);
    setRssFeedsText(Array.isArray(d.rssFeedUrls) ? d.rssFeedUrls.join('\n') : '');
    setEnableNewsContext(d.enableNewsContextInAi !== false);
    const entries = Object.entries(d.tokens || {}).map(([key, value]) => ({
      key,
      value,
    }));
    setTokenRows(entries);
  };

  const loadConfig = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/ai/integrations', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        hydrate(json.data as PublicIntegrationsConfig);
      }
    } catch {
      onError('Could not load market integrations & dynamic tokens.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSave = async (extra?: Record<string, unknown>) => {
    setSaving(true);
    try {
      const tokensObj: Record<string, string> = {};
      for (const row of tokenRows) {
        const cleanK = row.key
          .trim()
          .replace(/[^a-zA-Z0-9_.-]/g, '_')
          .toLowerCase();
        if (cleanK) tokensObj[cleanK] = row.value.trim();
      }
      if (newTokenKey.trim()) {
        const ck = newTokenKey
          .trim()
          .replace(/[^a-zA-Z0-9_.-]/g, '_')
          .toLowerCase();
        if (ck) tokensObj[ck] = newTokenVal.trim();
      }

      const feeds = rssFeedsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/admin/ai/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          finnhubApiKey: finnhubKey.trim() || undefined,
          alphaVantageApiKey: alphaVantageKey.trim() || undefined,
          rssFeedUrls: feeds,
          enableNewsContextInAi: enableNewsContext,
          tokens: tokensObj,
          ...(extra || {}),
        }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setFinnhubKey('');
        setAlphaVantageKey('');
        setNewTokenKey('');
        setNewTokenVal('');
        hydrate(json.data as PublicIntegrationsConfig);
        onSuccess(json.message || 'Integrations and {{tokens}} saved.');
      } else {
        onError(json.message || 'Failed to save integrations.');
      }
    } catch {
      onError('Network error while saving integrations.');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncNewsNow = async () => {
    setSyncing(true);
    try {
      const res = await fetch('/api/admin/blogs/sync-news', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        await loadConfig();
        onSuccess(json.message || 'Synced live market news wire!');
      } else {
        onError(json.message || 'Failed to sync market news.');
      }
    } catch {
      onError('Network error during market news sync.');
    } finally {
      setSyncing(false);
    }
  };

  const handleAddToken = () => {
    const cleanKey = newTokenKey
      .trim()
      .replace(/[^a-zA-Z0-9_.-]/g, '_')
      .toLowerCase();
    if (!cleanKey) return;
    setTokenRows((prev) => {
      const exists = prev.findIndex((r) => r.key === cleanKey);
      if (exists >= 0) {
        const next = [...prev];
        next[exists] = { key: cleanKey, value: newTokenVal.trim() };
        return next;
      }
      return [...prev, { key: cleanKey, value: newTokenVal.trim() }];
    });
    setNewTokenKey('');
    setNewTokenVal('');
  };

  if (loading) {
    return (
      <div className="bg-white rounded-asymmetric border border-gray-200/80 shadow-sm py-16 text-center space-y-2">
        <Loader2 className="w-7 h-7 animate-spin text-[#059669] mx-auto" />
        <p className="text-xs text-gray-500">Loading News Providers &amp; Dynamic Tokens...</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Market & News Wire Providers */}
      <div className="lg:col-span-6 bg-white rounded-asymmetric border border-gray-200/80 shadow-sm p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#059669] bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 mb-2">
              <Newspaper className="w-3.5 h-3.5" />
              <span>Market Data &amp; RSS Wire</span>
            </span>
            <h2 className="text-lg font-extrabold text-[#041614]">
              Finnhub, Alpha Vantage &amp; RSS Feeds
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              Sync live financial headlines, market sentiment banners, and live index quotes onto tracked articles and AI context.
            </p>
          </div>
        </div>

        <div className="space-y-4">
          {/* Finnhub Key */}
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-gray-200 space-y-2">
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#041614]">
                <KeyRound className="w-3.5 h-3.5 text-[#059669]" />
                <span>Finnhub API Key (Optional)</span>
              </label>
              {config?.finnhubConfigured && (
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-[#059669] bg-emerald-100 px-2 py-0.5 rounded-full">
                    Saved ({config.finnhubKeyHint})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSave({ clearFinnhub: true })}
                    className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
            <input
              type="password"
              value={finnhubKey}
              onChange={(e) => setFinnhubKey(e.target.value)}
              placeholder={
                config?.finnhubConfigured
                  ? `Connected (${config.finnhubKeyHint}) — paste new key to replace`
                  : 'Enter Finnhub token (finnhub.io)...'
              }
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#059669]"
            />
          </div>

          {/* Alpha Vantage Key */}
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-gray-200 space-y-2">
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#041614]">
                <KeyRound className="w-3.5 h-3.5 text-[#059669]" />
                <span>Alpha Vantage API Key (Optional)</span>
              </label>
              {config?.alphaVantageConfigured && (
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-[#059669] bg-emerald-100 px-2 py-0.5 rounded-full">
                    Saved ({config.alphaVantageKeyHint})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSave({ clearAlphaVantage: true })}
                    className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
            <input
              type="password"
              value={alphaVantageKey}
              onChange={(e) => setAlphaVantageKey(e.target.value)}
              placeholder={
                config?.alphaVantageConfigured
                  ? `Connected (${config.alphaVantageKeyHint}) — paste new key to replace`
                  : 'Enter Alpha Vantage API key (alphavantage.co)...'
              }
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#059669]"
            />
          </div>

          {/* RSS Feed URLs */}
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Yahoo Finance &amp; Business RSS Feed URLs (1 Per Line — Works Without API Keys)
            </label>
            <textarea
              rows={3}
              value={rssFeedsText}
              onChange={(e) => setRssFeedsText(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-[#041614] cursor-pointer">
            <input
              type="checkbox"
              checked={enableNewsContext}
              onChange={(e) => setEnableNewsContext(e.target.checked)}
              className="w-4 h-4 accent-[#059669] rounded cursor-pointer"
            />
            <span>Include live market/RSS headlines as AI context &amp; sentiment banners</span>
          </label>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave()}
              className="flex-1 py-2.5 px-4 rounded-xl bg-[#041614] hover:bg-[#0D2622] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save Settings &amp; Tokens</span>
            </button>

            <button
              type="button"
              disabled={syncing}
              onClick={handleSyncNewsNow}
              className="flex-1 py-2.5 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer disabled:opacity-50"
            >
              {syncing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Sync Headlines Now</span>
            </button>
          </div>
        </div>
      </div>

      {/* Right: Dynamic {{token}} Interpolation Table */}
      <div className="lg:col-span-6 bg-white rounded-asymmetric border border-gray-200/80 shadow-sm p-6 space-y-5">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#059669] bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 mb-2">
            <Tag className="w-3.5 h-3.5" />
            <span>Dynamic {'{{Token}}'} Variables</span>
          </span>
          <h2 className="text-lg font-extrabold text-[#041614]">
            Platform {'{{token}}'} Interpolation
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            Any placeholder like <code className="bg-gray-100 px-1 rounded">{'{{company_name}}'}</code> or{' '}
            <code className="bg-gray-100 px-1 rounded">{'{{market_spy_price}}'}</code> inside articles or AI prompts is automatically replaced with live values before saving.
          </p>
        </div>

        <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
          {tokenRows.map((row, idx) => (
            <div key={row.key} className="grid grid-cols-12 gap-2 items-center">
              <div className="col-span-5 px-2.5 py-2 rounded-lg bg-emerald-50/70 border border-emerald-200 font-mono text-[11px] font-bold text-[#041614] truncate">
                {`{{${row.key}}}`}
              </div>
              <input
                type="text"
                value={row.value}
                onChange={(e) => {
                  const val = e.target.value;
                  setTokenRows((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, value: val } : item))
                  );
                }}
                className="col-span-6 px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-[#059669]"
              />
              <button
                type="button"
                onClick={() => setTokenRows((prev) => prev.filter((_, i) => i !== idx))}
                className="col-span-1 p-1.5 text-gray-400 hover:text-red-600 cursor-pointer flex justify-center"
                title="Remove token"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        {/* Add Custom Token */}
        <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-gray-200 space-y-2.5">
          <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block">
            Add New {'{{token}}'} Variable
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={newTokenKey}
              onChange={(e) => setNewTokenKey(e.target.value)}
              placeholder="token_key (e.g. gold_rate)"
              className="sm:col-span-5 px-3 py-2 text-xs font-mono bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#059669]"
            />
            <input
              type="text"
              value={newTokenVal}
              onChange={(e) => setNewTokenVal(e.target.value)}
              placeholder="Live replacement value..."
              className="sm:col-span-5 px-3 py-2 text-xs bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#059669]"
            />
            <button
              type="button"
              onClick={handleAddToken}
              className="sm:col-span-2 py-2 px-3 rounded-lg bg-[#041614] hover:bg-[#0D2622] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
          <p className="text-[11px] text-gray-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#059669] shrink-0" />
            <span>Remember to click Save Settings &amp; Tokens after adding tokens.</span>
          </p>
        </div>
      </div>
    </div>
  );
}
