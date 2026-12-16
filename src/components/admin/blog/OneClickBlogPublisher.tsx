'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Zap,
  Sparkles,
  CheckCircle2,
  Loader2,
  Eye,
  ExternalLink,
  Image as ImageIcon,
  Upload,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import AdminImageUpload from '@/components/admin/AdminImageUpload';
import {
  BLOG_IMAGE_PRESETS,
  ONE_CLICK_PRESETS,
} from './blogConstants';
import type { BlogDraftSeed } from './BlogEditorPreviewModal';

interface OneClickBlogPublisherProps {
  allCategories: string[];
  onPublished: (message: string) => void;
  onDeleted?: (message: string) => void;
  onOpenPreviewModal: (draft: BlogDraftSeed) => void;
  onError: (message: string) => void;
}

interface OneClickResult {
  id?: string;
  title: string;
  slug: string;
  category: string;
  excerpt: string;
  content: string;
  takeaways?: string[];
  readTime: string;
  authorName: string;
  image: string;
  published: boolean;
  usedModel?: string;
  usedFallback?: boolean;
  usedSvgCover?: boolean;
}

const PROGRESS_STEPS = [
  'Checking recent published articles to prevent duplicates...',
  'Extracting headline subject & writing clean human-style article...',
  'Generating widescreen cover artwork (with automatic fallback)...',
  'Assigning clean URL link, reading time & SEO key takeaways...',
];

export default function OneClickBlogPublisher({
  allCategories,
  onPublished,
  onDeleted,
  onOpenPreviewModal,
  onError,
}: OneClickBlogPublisherProps) {
  const [topic, setTopic] = useState('');
  const [instructions, setInstructions] = useState('');
  const [category, setCategory] = useState('Business & Wealth');
  const [showCustomCover, setShowCustomCover] = useState(false);
  const [customImageUrl, setCustomImageUrl] = useState('');
  const [skipAiImage, setSkipAiImage] = useState(false);

  const [runningMode, setRunningMode] = useState<'publish' | 'preview' | null>(null);
  const [deletingLast, setDeletingLast] = useState(false);
  const [progressStep, setProgressStep] = useState(0);
  const [lastResult, setLastResult] = useState<OneClickResult | null>(null);

  useEffect(() => {
    if (!runningMode) {
      setProgressStep(0);
      return;
    }
    setProgressStep(0);
    const t1 = setTimeout(() => setProgressStep(1), 850);
    const t2 = setTimeout(() => setProgressStep(2), 2100);
    const t3 = setTimeout(() => setProgressStep(3), 3600);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [runningMode]);

  const runOneClick = async (mode: 'publish' | 'preview') => {
    if (!topic.trim()) {
      onError('Type a blog topic or click one of the suggestions below first.');
      return;
    }

    setRunningMode(mode);
    setLastResult(null);

    try {
      const res = await fetch('/api/admin/ai/one-click', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim(),
          instructions: instructions.trim(),
          category,
          mode,
          customImageUrl: showCustomCover && customImageUrl.trim() ? customImageUrl.trim() : '',
          skipAiImage,
        }),
      });
      const json = await res.json();

      if (!res.ok || !json.success || !json.data) {
        onError(json.message || 'Could not generate blog article.');
        return;
      }

      const d = json.data as OneClickResult;

      if (mode === 'preview') {
        onOpenPreviewModal({
          title: d.title,
          slug: d.slug,
          excerpt: d.excerpt,
          content: d.content,
          takeaways: d.takeaways || [],
          category: d.category || category,
          readTime: d.readTime || '5 min read',
          authorName: d.authorName || 'Ditya Editorial Team',
          image: d.image,
          published: false,
          featured: false,
        });
        return;
      }

      setLastResult(d);
      setTopic('');
      setInstructions('');
      onPublished(json.message || `Published "${d.title}" live!`);
    } catch {
      onError('Network error while running 1-Click Publisher.');
    } finally {
      setRunningMode(null);
    }
  };

  const handleDeleteLastGenerated = async () => {
    if (!lastResult) return;
    if (!confirm(`Delete "${lastResult.title}" permanently from the website?`)) return;
    setDeletingLast(true);
    try {
      const res = await fetch('/api/admin/blogs', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: lastResult.id || undefined,
          slug: lastResult.slug || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        const deletedTitle = lastResult.title;
        setLastResult(null);
        (onDeleted || onPublished)(`Deleted "${deletedTitle}" from your blog.`);
      } else {
        onError(json?.message || 'Failed to delete generated blog.');
      }
    } catch {
      onError('Network error while deleting generated blog.');
    } finally {
      setDeletingLast(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Main 1-Click Generator Form */}
      <div className="lg:col-span-8 bg-white rounded-asymmetric border border-gray-200/80 shadow-sm p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#059669] bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 mb-2">
              <Zap className="w-3.5 h-3.5" />
              <span>Option A — Fast 1-Click Publishing</span>
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-[#041614]">
              Type a Topic &amp; Press Enter to Publish Live
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              Works even with casual prompts like &ldquo;Write a blog about Vedic wealth timing&rdquo;. Primary AI + Backup AI + built-in writer ensure zero crashes.
            </p>
          </div>
        </div>

        {/* One-Box Input + Enter Key */}
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
              Blog Topic or Short Request *
            </label>
            <input
              type="text"
              value={topic}
              disabled={Boolean(runningMode)}
              onChange={(e) => setTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  runOneClick('publish');
                }
              }}
              placeholder='e.g., Write a blog about expanding Ditya businesses internationally (press Enter to publish)'
              className="w-full px-4 py-3 text-sm font-medium border-2 border-gray-200 focus:border-[#059669] rounded-xl focus:outline-none transition-colors"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                Target Category
              </label>
              <select
                value={category}
                disabled={Boolean(runningMode)}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs font-semibold border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669] bg-white"
              >
                {allCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                Optional Tone / Extra Instructions
              </label>
              <input
                type="text"
                value={instructions}
                disabled={Boolean(runningMode)}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="e.g., Focus on practical steps for founders..."
                className="w-full px-3.5 py-2.5 text-xs border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
              />
            </div>
          </div>

          {/* Clickable Preset Suggestions */}
          <div>
            <span className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-2">
              Ready-Made Topic Suggestions (Click to Fill)
            </span>
            <div className="flex flex-wrap gap-2">
              {ONE_CLICK_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={Boolean(runningMode)}
                  onClick={() => {
                    setTopic(preset.topic);
                    setCategory(preset.category);
                    setInstructions(preset.instructions || '');
                  }}
                  className="px-3 py-1.5 rounded-full bg-emerald-50/70 hover:bg-emerald-100 text-[#041614] border border-emerald-200/80 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  + {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Cover Artwork Controls */}
          <div className="pt-2 border-t border-gray-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setShowCustomCover((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#059669] hover:underline cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {showCustomCover ? 'Hide Custom Cover Upload' : 'Optional: Upload Custom Image Instead of AI Artwork'}
                </span>
              </button>

              <label className="inline-flex items-center gap-2 text-xs text-gray-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={skipAiImage}
                  onChange={(e) => setSkipAiImage(e.target.checked)}
                  className="accent-[#059669] rounded cursor-pointer"
                />
                <span>Use fast SVG graphic banner (skip AI image call)</span>
              </label>
            </div>

            {showCustomCover && (
              <AdminImageUpload
                label="Custom Cover Override (Optional)"
                value={customImageUrl}
                onChange={setCustomImageUrl}
                aspectHint="16:9 Landscape"
                presets={BLOG_IMAGE_PRESETS}
                previewHeight="h-32"
              />
            )}
          </div>

          {/* Live Step-by-Step Progress Indicator */}
          {runningMode && (
            <div className="rounded-2xl bg-[#041614] text-white p-5 space-y-3 border border-emerald-500/30">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-400 uppercase tracking-wider">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Preparing Human-Edited Blog Post...</span>
              </div>
              <div className="space-y-2">
                {PROGRESS_STEPS.map((label, idx) => {
                  const done = idx < progressStep;
                  const active = idx === progressStep;
                  return (
                    <div
                      key={label}
                      className={`flex items-center gap-2.5 text-xs transition-opacity ${
                        idx <= progressStep ? 'opacity-100' : 'opacity-40'
                      }`}
                    >
                      {done ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : active ? (
                        <Loader2 className="w-4 h-4 text-emerald-300 animate-spin shrink-0" />
                      ) : (
                        <span className="w-4 h-4 rounded-full border border-white/30 shrink-0" />
                      )}
                      <span className={active ? 'font-bold text-white' : 'text-gray-300'}>
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={Boolean(runningMode) || !topic.trim()}
              onClick={() => runOneClick('preview')}
              className="px-4 py-2.5 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Eye className="w-4 h-4" />
              <span>Generate Draft &amp; Preview</span>
            </button>

            <button
              type="button"
              disabled={Boolean(runningMode) || !topic.trim()}
              onClick={() => runOneClick('publish')}
              className="px-6 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-md shadow-emerald-600/20 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>Generate &amp; Publish Blog</span>
            </button>
          </div>
        </div>

        {/* Last Published Result Card */}
        {lastResult && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row gap-4 items-start">
            <div className="w-full sm:w-36 aspect-[16/9] rounded-xl overflow-hidden border border-emerald-200 bg-white shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lastResult.image || '/images/hero-banner-clean.jpg'}
                alt={lastResult.title}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#059669] text-white">
                  Published Live
                </span>
                {lastResult.usedModel && (
                  <span className="text-[10px] font-mono text-gray-600 bg-white px-2 py-0.5 rounded border border-gray-200">
                    {lastResult.usedModel}
                  </span>
                )}
                {lastResult.usedSvgCover && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-white px-2 py-0.5 rounded border border-emerald-200">
                    <ImageIcon className="w-3 h-3" />
                    SVG Banner Fallback
                  </span>
                )}
              </div>
              <h3 className="text-sm font-extrabold text-[#041614] truncate">
                {lastResult.title}
              </h3>
              <p className="text-xs text-gray-600 line-clamp-2">{lastResult.excerpt}</p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={`/blog/${lastResult.slug}`}
                  target="_blank"
                  className="text-xs font-bold text-[#059669] hover:underline inline-flex items-center gap-1"
                >
                  <span>View Live Article</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
                <button
                  type="button"
                  onClick={() =>
                    onOpenPreviewModal({
                      id: lastResult.id,
                      title: lastResult.title,
                      slug: lastResult.slug,
                      excerpt: lastResult.excerpt,
                      content: lastResult.content,
                      takeaways: lastResult.takeaways || [],
                      category: lastResult.category,
                      readTime: lastResult.readTime,
                      authorName: lastResult.authorName,
                      image: lastResult.image,
                      published: lastResult.published,
                      featured: false,
                    })
                  }
                  className="text-xs font-bold text-[#041614] hover:underline cursor-pointer"
                >
                  Open in Editor / Preview
                </button>
                <button
                  type="button"
                  disabled={deletingLast}
                  onClick={handleDeleteLastGenerated}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-600 text-red-600 hover:text-white border border-red-200 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {deletingLast ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Trash2 className="w-3 h-3" />
                  )}
                  <span>Delete Blog</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Automatic Quality Guarantees Sidebar */}
      <div className="lg:col-span-4 space-y-4">
        <div className="bg-[#041614] text-white rounded-asymmetric p-5 space-y-4 border border-emerald-500/20">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
            <span>5 Automatic Quality Checks</span>
          </div>

          <ul className="space-y-3 text-xs text-gray-300 leading-relaxed">
            <li>
              <strong className="text-white block">1. Anti-Duplication Memory</strong>
              Checks your last 20 published titles before writing and automatically appends `-2`, `-3` if URL slugs ever collide.
            </li>
            <li>
              <strong className="text-white block">2. Human-Edited Cleanup</strong>
              Automatically strips robotic `**bold stars**`, markdown headings `#`, and code clutter—keeping clean sections &amp; bullets.
            </li>
            <li>
              <strong className="text-white block">3. Dual-AI + Built-In Fallback</strong>
              Automatically fails over from Primary AI to Backup AI, or uses the built-in Ditya writer if keys are exhausted or unset.
            </li>
            <li>
              <strong className="text-white block">4. Permanent Cover Artwork</strong>
              Saves text-free widescreen cover images into the database—and falls back to a crisp themed SVG banner so no card is ever broken.
            </li>
            <li>
              <strong className="text-white block">5. SEO Metadata &amp; Takeaways</strong>
              Computes realistic reading time, highlights Key Takeaways for readers &amp; search engines, and saves clean URLs.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
