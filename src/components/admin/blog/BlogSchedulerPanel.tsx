'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Clock,
  Play,
  Plus,
  Trash2,
  Loader2,
  Calendar,
  CheckCircle2,
  Save,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import type { BlogSchedulerConfig, SchedulerInterval } from '@/lib/aiStorage';

interface BlogSchedulerPanelProps {
  allCategories: string[];
  onPublished: (message: string) => void;
  onError: (message: string) => void;
}

const INTERVAL_OPTIONS: { value: SchedulerInterval; label: string }[] = [
  { value: '6h', label: 'Every 6 Hours' },
  { value: '12h', label: 'Every 12 Hours' },
  { value: '24h', label: 'Every 24 Hours (Daily)' },
  { value: '48h', label: 'Every 48 Hours' },
  { value: 'daily_9am', label: 'Daily ~9:00 AM UTC' },
];

export default function BlogSchedulerPanel({
  allCategories,
  onPublished,
  onError,
}: BlogSchedulerPanelProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [addingQueue, setAddingQueue] = useState(false);

  const [config, setConfig] = useState<BlogSchedulerConfig | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [interval, setIntervalVal] = useState<SchedulerInterval>('24h');
  const [defaultCategory, setDefaultCategory] = useState('Business & Wealth');
  const [publishMode, setPublishMode] = useState<'publish' | 'draft'>('publish');
  const [topicsPoolText, setTopicsPoolText] = useState('');

  // New Queue Item Form
  const [queueTopic, setQueueTopic] = useState('');
  const [queueCategory, setQueueCategory] = useState('Business & Wealth');
  const [queueDate, setQueueDate] = useState('');
  const [queueInstructions, setQueueInstructions] = useState('');

  const hydrateConfig = (cfg: BlogSchedulerConfig) => {
    setConfig(cfg);
    setEnabled(Boolean(cfg.enabled));
    setIntervalVal(cfg.interval || '24h');
    setDefaultCategory(cfg.defaultCategory || 'Business & Wealth');
    setPublishMode(cfg.publishMode === 'draft' ? 'draft' : 'publish');
    setTopicsPoolText(
      Array.isArray(cfg.autoTopicsPool) ? cfg.autoTopicsPool.join('\n') : ''
    );
  };

  const loadScheduler = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/blogs/scheduler', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        hydrateConfig(json.data as BlogSchedulerConfig);
      }
    } catch {
      onError('Could not load Auto-Post Scheduler settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadScheduler();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveSettings = async (overrideEnabled?: boolean) => {
    setSaving(true);
    try {
      const pool = topicsPoolText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const res = await fetch('/api/admin/blogs/scheduler', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: typeof overrideEnabled === 'boolean' ? overrideEnabled : enabled,
          interval,
          defaultCategory,
          publishMode,
          autoTopicsPool: pool,
          queue: config?.queue || [],
        }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        hydrateConfig(json.data);
        onPublished(json.message || 'Auto-Post Scheduler settings saved.');
      } else {
        onError(json.message || 'Failed to update schedule settings.');
      }
    } catch {
      onError('Network error while saving schedule.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddQueue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queueTopic.trim()) {
      onError('Enter a topic to add to the scheduled queue.');
      return;
    }
    setAddingQueue(true);
    try {
      const scheduledForIso = queueDate ? new Date(queueDate).toISOString() : new Date().toISOString();
      const res = await fetch('/api/admin/blogs/scheduler', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_queue',
          topic: queueTopic.trim(),
          category: queueCategory,
          scheduledFor: scheduledForIso,
          instructions: queueInstructions.trim(),
          publishMode,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        hydrateConfig(json.data);
        setQueueTopic('');
        setQueueDate('');
        setQueueInstructions('');
        onPublished('Queued topic for scheduled publishing.');
      } else {
        onError(json.message || 'Could not queue topic.');
      }
    } catch {
      onError('Network error while queueing topic.');
    } finally {
      setAddingQueue(false);
    }
  };

  const handleRemoveQueue = async (id: string) => {
    try {
      const res = await fetch('/api/admin/blogs/scheduler', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'remove_queue', id }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        hydrateConfig(json.data);
      }
    } catch {
      onError('Could not remove queued topic.');
    }
  };

  const handleRunDueNow = async () => {
    setRunningNow(true);
    try {
      const res = await fetch('/api/admin/blogs/scheduler', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run_now' }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        await loadScheduler();
        onPublished(json.message || 'Auto-scheduler cycle completed.');
      } else {
        onError(json.message || 'Failed to run scheduled blog generation.');
      }
    } catch {
      onError('Network error running auto-scheduler.');
    } finally {
      setRunningNow(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-asymmetric border border-gray-200/80 shadow-sm py-16 text-center space-y-2">
        <Loader2 className="w-7 h-7 animate-spin text-[#059669] mx-auto" />
        <p className="text-xs text-gray-500">Loading Auto-Post Scheduler...</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Schedule Settings + Evergreen Pool */}
      <div className="lg:col-span-5 space-y-6">
        <div className="bg-white rounded-asymmetric border border-gray-200/80 shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#059669] bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 mb-1.5">
                <Clock className="w-3.5 h-3.5" />
                <span>Automated Publishing</span>
              </span>
              <h2 className="text-lg font-extrabold text-[#041614]">Auto-Post Scheduler</h2>
            </div>

            <button
              type="button"
              onClick={() => {
                const next = !enabled;
                setEnabled(next);
                handleSaveSettings(next);
              }}
              disabled={saving}
              className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-all cursor-pointer ${
                enabled
                  ? 'bg-[#059669] text-white shadow-md shadow-emerald-600/20'
                  : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
              }`}
            >
              {enabled ? 'ACTIVE: ON' : 'PAUSED: OFF'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs bg-[#F8FAFC] p-3.5 rounded-xl border border-gray-200/80">
            <div>
              <span className="text-[10px] font-bold text-gray-400 uppercase block">Last Auto-Post</span>
              <span className="font-semibold text-[#041614]">
                {config?.lastRunAt
                  ? new Date(config.lastRunAt).toLocaleString()
                  : 'Not run yet'}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold text-gray-400 uppercase block">Next Scheduled</span>
              <span className="font-semibold text-[#059669]">
                {enabled && config?.nextRunAt
                  ? new Date(config.nextRunAt).toLocaleString()
                  : 'Scheduler paused'}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                Posting Frequency
              </label>
              <select
                value={interval}
                onChange={(e) => setIntervalVal(e.target.value as SchedulerInterval)}
                className="w-full px-3 py-2 text-xs font-semibold border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669] bg-white"
              >
                {INTERVAL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                  Default Category
                </label>
                <select
                  value={defaultCategory}
                  onChange={(e) => setDefaultCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669] bg-white"
                >
                  {allCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                  Output Status
                </label>
                <select
                  value={publishMode}
                  onChange={(e) =>
                    setPublishMode(e.target.value === 'draft' ? 'draft' : 'publish')
                  }
                  className="w-full px-3 py-2 text-xs font-semibold border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669] bg-white"
                >
                  <option value="publish">Publish Live Automatically</option>
                  <option value="draft">Save as Draft for Review</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                Evergreen Auto-Topics Pool (1 Topic Per Line)
              </label>
              <textarea
                rows={5}
                value={topicsPoolText}
                onChange={(e) => setTopicsPoolText(e.target.value)}
                placeholder="Enter backup topics used when your specific date queue is empty..."
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669] leading-relaxed"
              />
            </div>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => handleSaveSettings()}
                disabled={saving}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#041614] hover:bg-[#0D2622] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Save Schedule</span>
              </button>

              <button
                type="button"
                onClick={handleRunDueNow}
                disabled={runningNow}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer disabled:opacity-50"
              >
                {runningNow ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                <span>Run Due Now</span>
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-gray-100 text-[11px] text-gray-500 space-y-2">
            <div>
              <p className="font-bold text-gray-700">24/7 Hands-Free Cron Endpoint:</p>
              <code className="block px-2.5 py-1.5 rounded-lg bg-gray-100 text-[#041614] font-mono text-[10px] break-all mt-1">
                https://dityagroup.com/api/cron/publish-scheduled
              </code>
            </div>
            <div>
              <p className="font-bold text-gray-700">Recommended Hostinger hPanel Cron Command (Custom):</p>
              <code className="block px-2.5 py-1.5 rounded-lg bg-gray-100 text-[#041614] font-mono text-[10px] break-all mt-1">
                /usr/bin/curl -sS -m 45 -X POST &quot;https://dityagroup.com/api/cron/publish-scheduled&quot; &gt; /dev/null 2&gt;&amp;1
              </code>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Scheduled Topic Queue */}
      <div className="lg:col-span-7 bg-white rounded-asymmetric border border-gray-200/80 shadow-sm p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-[#041614]">
              Future Topic Queue ({config?.queue?.length || 0})
            </h3>
            <p className="text-xs text-gray-500">
              Queue exact topics for upcoming dates. Due topics publish first before rotating into your evergreen pool.
            </p>
          </div>
          <button
            type="button"
            onClick={loadScheduler}
            className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-600 cursor-pointer"
            title="Refresh queue status"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Add Queue Form */}
        <form onSubmit={handleAddQueue} className="p-4 rounded-2xl bg-[#F8FAFC] border border-gray-200 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7">
              <label className="block text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                Topic to Schedule *
              </label>
              <input
                type="text"
                required
                value={queueTopic}
                onChange={(e) => setQueueTopic(e.target.value)}
                placeholder="e.g., Q3 Global Trading Discipline Checklist"
                className="w-full px-3 py-2 text-xs bg-white border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div className="sm:col-span-5">
              <label className="block text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                Target Date &amp; Time (Optional)
              </label>
              <input
                type="datetime-local"
                value={queueDate}
                onChange={(e) => setQueueDate(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div className="sm:col-span-5">
              <label className="block text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                Category
              </label>
              <select
                value={queueCategory}
                onChange={(e) => setQueueCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
              >
                {allCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-7">
              <label className="block text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                Optional Instructions
              </label>
              <input
                type="text"
                value={queueInstructions}
                onChange={(e) => setQueueInstructions(e.target.value)}
                placeholder="Optional editorial angle..."
                className="w-full px-3 py-2 text-xs bg-white border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={addingQueue}
              className="px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {addingQueue ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              <span>Add Topic to Queue</span>
            </button>
          </div>
        </form>

        {/* Queue Items */}
        {!config?.queue || config.queue.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-gray-200 rounded-2xl text-xs text-gray-500">
            No scheduled topics queued right now. If Auto-Scheduler is ON, it will rotate through your Evergreen Auto-Topics Pool automatically.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
            {config.queue.map((item) => (
              <div
                key={item.id}
                className="p-3.5 rounded-xl border border-gray-200 flex items-start justify-between gap-3 hover:border-emerald-200 transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                        item.status === 'PUBLISHED'
                          ? 'bg-emerald-100 text-[#059669]'
                          : item.status === 'FAILED'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {item.status}
                    </span>
                    <span className="text-[11px] font-semibold text-gray-500">{item.category}</span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
                      <Calendar className="w-3 h-3" />
                      {item.scheduledFor
                        ? new Date(item.scheduledFor).toLocaleString()
                        : 'Next scheduled run'}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-[#041614] truncate">{item.topic}</p>
                  {item.publishedSlug && (
                    <Link
                      href={`/blog/${item.publishedSlug}`}
                      target="_blank"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#059669] hover:underline"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>/blog/{item.publishedSlug}</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  )}
                  {item.error && (
                    <p className="text-[11px] text-red-600">{item.error}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleRemoveQueue(item.id)}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                  title="Remove item"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
