'use client';

import React, { useEffect, useState } from 'react';
import {
  X,
  Eye,
  Edit3,
  Loader2,
  Star,
  Sparkles,
  CheckCircle2,
  FileText,
  Clock,
  Calendar,
  User,
  Wand2,
  Trash2,
  ExternalLink,
} from 'lucide-react';
import AdminImageUpload from '@/components/admin/AdminImageUpload';
import BlogArticleBody from '@/components/blog/BlogArticleBody';
import {
  AdminBlogItem,
  BLOG_IMAGE_PRESETS,
  toUrlSlug,
} from './blogConstants';

export interface BlogDraftSeed {
  id?: string | null;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  takeaways?: string[];
  faqs?: { question: string; answer: string }[];
  category: string;
  readTime: string;
  authorName: string;
  image: string;
  published: boolean;
  featured: boolean;
}

interface BlogEditorPreviewModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialTab?: 'edit' | 'preview';
  draft: BlogDraftSeed;
  allCategories: string[];
  onClose: () => void;
  onSaved: (message: string, savedItem?: AdminBlogItem) => void;
  onDeleted?: (message: string) => void;
  onError: (message: string) => void;
}

export default function BlogEditorPreviewModal({
  open,
  mode,
  initialTab = 'edit',
  draft,
  allCategories,
  onClose,
  onSaved,
  onDeleted,
  onError,
}: BlogEditorPreviewModalProps) {
  const [activeTab, setActiveTab] = useState<'edit' | 'preview'>(initialTab);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [generatingImg, setGeneratingImg] = useState(false);

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [category, setCategory] = useState('Business & Wealth');
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [customCategory, setCustomCategory] = useState('');
  const [readTime, setReadTime] = useState('5 min read');
  const [authorName, setAuthorName] = useState('Ditya Editorial Team');
  const [image, setImage] = useState('/images/hero-banner-clean.jpg');
  const [excerpt, setExcerpt] = useState('');
  const [takeawaysText, setTakeawaysText] = useState('');
  const [content, setContent] = useState('');
  const [published, setPublished] = useState(true);
  const [featured, setFeatured] = useState(false);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setTitle(draft.title || '');
    setSlug(draft.slug || '');
    setSlugTouched(Boolean(draft.slug));
    const cat = draft.category || 'Business & Wealth';
    if (allCategories.includes(cat)) {
      setCategory(cat);
      setIsCustomCategory(false);
      setCustomCategory('');
    } else if (cat) {
      setCategory(allCategories[0] || 'Business & Wealth');
      setIsCustomCategory(true);
      setCustomCategory(cat);
    }
    setReadTime(draft.readTime || '5 min read');
    setAuthorName(draft.authorName || 'Ditya Editorial Team');
    setImage(draft.image || '/images/hero-banner-clean.jpg');
    setExcerpt(draft.excerpt || '');
    setTakeawaysText(Array.isArray(draft.takeaways) ? draft.takeaways.join('\n') : '');
    setContent(draft.content || '');
    setPublished(draft.published ?? true);
    setFeatured(Boolean(draft.featured));
  }, [open, draft, initialTab, allCategories]);

  if (!open) return null;

  const parsedTakeaways = takeawaysText
    .split('\n')
    .map((line) => line.replace(/^[•\-*]\s*/, '').trim())
    .filter(Boolean);

  const finalCategory =
    isCustomCategory && customCategory.trim() ? customCategory.trim() : category;

  const previewParagraphs = content
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (mode === 'create' && !slugTouched) {
      setSlug(toUrlSlug(val));
    }
  };

  const handleAutoReadTime = () => {
    const words = `${excerpt} ${content}`.trim().split(/\s+/).filter(Boolean).length;
    const mins = Math.max(2, Math.min(18, Math.round(words / 185) || 4));
    setReadTime(`${mins} min read`);
  };

  const handleGenerateAiCover = async () => {
    const baseTopic = title.trim() || excerpt.trim() || finalCategory;
    setGeneratingImg(true);
    try {
      const res = await fetch('/api/admin/ai/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: `Widescreen luxury editorial photograph illustrating: ${baseTopic}. Emerald gold architectural light, clean composition, strictly no text overlays or watermarks.`,
          aspectRatio: '16:9',
        }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.data?.imageUrl) {
        setImage(json.data.imageUrl);
      } else {
        onError(
          json.message ||
            'AI image model unavailable right now — use Upload Image or pick a Ditya Preset below.'
        );
      }
    } catch {
      onError('Could not connect to AI image generator. You can upload an image or pick a preset.');
    } finally {
      setGeneratingImg(false);
    }
  };

  const submitArticle = async (targetPublished: boolean) => {
    if (!title.trim() || !content.trim()) {
      onError('Please enter both an article title and content before saving.');
      return;
    }

    setSubmitting(true);
    try {
      const isEditing = mode === 'edit' && Boolean(draft.id);
      const endpoint = '/api/admin/blogs';
      const payload = {
        ...(isEditing ? { id: draft.id } : { autoDedupeSlug: true }),
        title: title.trim(),
        slug: slug.trim() || toUrlSlug(title),
        excerpt: excerpt.trim() || content.trim().slice(0, 180),
        content: content.trim(),
        takeaways: parsedTakeaways,
        ...(Array.isArray(draft.faqs) && draft.faqs.length > 0 ? { faqs: draft.faqs } : {}),
        category: finalCategory,
        readTime: readTime.trim() || '5 min read',
        authorName: authorName.trim() || 'Ditya Editorial Team',
        image: image.trim() || '/images/hero-banner-clean.jpg',
        published: targetPublished,
        featured,
      };

      const res = await fetch(endpoint, {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        const msg = isEditing
          ? 'Article updated successfully!'
          : targetPublished
          ? `Published "${title.trim()}" live!`
          : `Saved "${title.trim()}" as a Draft.`;
        onSaved(msg, data.data);
        onClose();
      } else {
        onError(data.message || 'Failed to save blog article.');
      }
    } catch {
      onError('Network error while saving article.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteArticle = async () => {
    if (!draft.id && !(mode === 'edit' && draft.slug)) return;
    if (!confirm(`Are you sure you want to permanently delete "${title || draft.title}"?`)) {
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch('/api/admin/blogs', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: draft.id || undefined,
          slug: draft.slug || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        (onDeleted || onSaved)(`Deleted "${title || draft.title}".`);
        onClose();
      } else {
        onError(json?.message || 'Failed to delete article.');
      }
    } catch {
      onError('Network error while deleting article.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-hidden shadow-2xl border border-gray-200 flex flex-col">
        {/* Modal Top Header + Edit / Live Preview Switcher */}
        <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3 bg-[#041614] text-white shrink-0">
          <div className="flex items-center gap-2.5">
            {mode === 'edit' ? (
              <Edit3 className="w-4 h-4 text-emerald-400" />
            ) : (
              <Sparkles className="w-4 h-4 text-emerald-400" />
            )}
            <h2 className="text-sm sm:text-base font-bold tracking-tight">
              {mode === 'edit' ? 'Edit Article' : 'Create & Review Article'}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {/* Switcher */}
            <div className="inline-flex rounded-xl bg-white/10 p-1">
              <button
                type="button"
                onClick={() => setActiveTab('edit')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'edit'
                    ? 'bg-[#059669] text-white shadow-sm'
                    : 'text-gray-300 hover:text-white'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Content</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'preview'
                    ? 'bg-[#059669] text-white shadow-sm'
                    : 'text-gray-300 hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Live Visitor Preview</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {activeTab === 'edit' ? (
            <div className="space-y-4">
              {/* Quick Publish Status + Featured Pin Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200/80">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-[#041614]">
                    <input
                      type="checkbox"
                      checked={published}
                      onChange={(e) => setPublished(e.target.checked)}
                      className="w-4 h-4 accent-[#059669] rounded cursor-pointer"
                    />
                    <span>{published ? 'Published (Visible Live)' : 'Draft (Hidden from Public)'}</span>
                  </label>

                  <span className="text-gray-300">|</span>

                  <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-[#041614]">
                    <input
                      type="checkbox"
                      checked={featured}
                      onChange={(e) => setFeatured(e.target.checked)}
                      className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                    />
                    <Star className={`w-3.5 h-3.5 ${featured ? 'text-amber-500 fill-amber-500' : 'text-gray-400'}`} />
                    <span>Pin as Featured</span>
                  </label>
                </div>

                <span className="text-[11px] font-mono text-gray-500">
                  URL: /blog/{slug || 'auto-generated-url'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Article Headline *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => handleTitleChange(e.target.value)}
                    placeholder="e.g., How Vedic Numerology Shapes Strategic Business Timing"
                    className="w-full px-3.5 py-2.5 text-sm font-medium border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Web Link Slug {mode === 'create' && <span className="text-[10px] font-normal text-gray-400">(auto-deduped)</span>}
                  </label>
                  <input
                    type="text"
                    value={slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setSlug(toUrlSlug(e.target.value));
                    }}
                    placeholder="vedic-numerology-strategic-timing"
                    className="w-full px-3.5 py-2 text-xs font-mono border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Category
                  </label>
                  {isCustomCategory ? (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customCategory}
                        onChange={(e) => setCustomCategory(e.target.value)}
                        placeholder="Enter custom category..."
                        className="flex-1 px-3 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
                      />
                      <button
                        type="button"
                        onClick={() => setIsCustomCategory(false)}
                        className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-xl hover:bg-gray-50 cursor-pointer"
                      >
                        List
                      </button>
                    </div>
                  ) : (
                    <select
                      value={category}
                      onChange={(e) => {
                        if (e.target.value === '__CUSTOM__') {
                          setIsCustomCategory(true);
                        } else {
                          setCategory(e.target.value);
                        }
                      }}
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669] bg-white"
                    >
                      {allCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                      <option value="__CUSTOM__">+ Custom Category...</option>
                    </select>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                      Read Time
                    </label>
                    <button
                      type="button"
                      onClick={handleAutoReadTime}
                      className="text-[11px] font-semibold text-[#059669] hover:underline cursor-pointer"
                    >
                      Auto-Estimate
                    </button>
                  </div>
                  <input
                    type="text"
                    value={readTime}
                    onChange={(e) => setReadTime(e.target.value)}
                    placeholder="5 min read"
                    className="w-full px-3.5 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Author Name
                  </label>
                  <input
                    type="text"
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    placeholder="Ditya Editorial Team"
                    className="w-full px-3.5 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
                  />
                </div>
              </div>

              {/* Cover Artwork Upload / Preset / AI Cover */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-gray-500">
                    Upload your own image, pick a Ditya visual preset, or generate bespoke widescreen artwork with AI.
                  </span>
                  <button
                    type="button"
                    onClick={handleGenerateAiCover}
                    disabled={generatingImg || submitting}
                    className="px-3 py-1.5 rounded-lg bg-[#041614] hover:bg-[#0D2622] text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {generatingImg ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5" />
                    )}
                    <span>{generatingImg ? 'Generating Cover...' : 'Generate AI Cover'}</span>
                  </button>
                </div>

                <AdminImageUpload
                  label="Article Cover Artwork"
                  value={image}
                  onChange={setImage}
                  aspectHint="16:9 Landscape"
                  presets={BLOG_IMAGE_PRESETS}
                  defaultUrl="/images/hero-banner-clean.jpg"
                />
              </div>

              {/* Summary / Excerpt */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Executive Summary (Excerpt)
                </label>
                <textarea
                  rows={2}
                  value={excerpt}
                  onChange={(e) => setExcerpt(e.target.value)}
                  placeholder="Concise 1-2 sentence summary shown on blog cards and article intro..."
                  className="w-full px-3.5 py-2.5 text-xs border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
                />
              </div>

              {/* SEO Key Takeaways */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                    Key Takeaways (1 Bullet Per Line — Shown on Live Article &amp; SEO)
                  </label>
                  <span className="text-[11px] text-gray-400">
                    {parsedTakeaways.length} takeaways
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={takeawaysText}
                  onChange={(e) => setTakeawaysText(e.target.value)}
                  placeholder={'Align major initiatives with clear monthly milestones\nPair qualitative insight with structured risk checkpoints\nDocument actionable next steps for your leadership team'}
                  className="w-full px-3.5 py-2.5 text-xs border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
                />
              </div>

              {/* Main Body Content */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                    Full Article Content *
                  </label>
                  <span className="text-[11px] text-gray-400">
                    Separate sections with blank lines; use clean bullets (• ) for lists.
                  </span>
                </div>
                <textarea
                  rows={10}
                  required
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Write structured sections cleanly without **markdown stars**..."
                  className="w-full px-3.5 py-3 text-xs sm:text-sm border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669] leading-relaxed"
                />
              </div>
            </div>
          ) : (
            /* Live Visitor Preview Tab */
            <div className="rounded-2xl overflow-hidden border border-gray-200 bg-white shadow-sm">
              {/* Simulated Dark Hero Header */}
              <div className="bg-gradient-to-r from-[#020D0C] via-[#041614] to-[#0D2622] text-white p-6 sm:p-8 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center text-[10px] font-extrabold uppercase tracking-wider text-white bg-[#059669] px-3 py-1 rounded-full">
                    {finalCategory}
                  </span>
                  {featured && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-[#041614] bg-amber-300 px-2.5 py-1 rounded-full">
                      <Star className="w-3 h-3 fill-[#041614]" />
                      <span>Featured</span>
                    </span>
                  )}
                  {!published && (
                    <span className="inline-flex items-center text-[10px] font-bold uppercase tracking-wider text-amber-200 bg-white/10 px-2.5 py-1 rounded-full border border-white/15">
                      Draft Preview
                    </span>
                  )}
                </div>

                <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold leading-tight">
                  {title || 'Untitled Article Preview'}
                </h1>

                <div className="flex flex-wrap items-center gap-4 text-[11px] text-gray-300 pt-1">
                  <span className="inline-flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-emerald-400" />
                    {authorName || 'Ditya Editorial Team'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-400" />
                    Today
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-emerald-400" />
                    {readTime || '5 min read'}
                  </span>
                </div>
              </div>

              {/* Cover + Article Body Preview */}
              <div className="p-6 sm:p-8 space-y-6">
                {image && (
                  <div className="relative aspect-[16/9] w-full rounded-2xl overflow-hidden border border-gray-100 shadow-md bg-gray-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={image}
                      alt={title || 'Cover preview'}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = '/images/hero-banner-clean.jpg';
                      }}
                    />
                  </div>
                )}

                <BlogArticleBody
                  excerpt={excerpt}
                  takeaways={parsedTakeaways}
                  content={
                    previewParagraphs.length > 0
                      ? previewParagraphs
                      : ['Article body paragraphs will appear here once entered...']
                  }
                  compact
                />
              </div>
            </div>
          )}
        </div>

        {/* Sticky Modal Footer */}
        <div className="px-5 py-3.5 border-t border-gray-100 bg-gray-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {(draft.id || (mode === 'edit' && draft.slug)) && (
              <button
                type="button"
                disabled={deleting || submitting}
                onClick={handleDeleteArticle}
                className="px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-600 text-red-600 hover:text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                {deleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{deleting ? 'Deleting...' : 'Delete Blog'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 cursor-pointer"
            >
              Cancel
            </button>
            {draft.id && slug && (
              <a
                href={`/blog/${encodeURIComponent(slug)}${published ? '' : '?preview=true'}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-100 text-[11px] font-bold text-[#059669] inline-flex items-center gap-1"
                title={published ? 'Open live post' : 'Open shareable admin draft URL (?preview=true)'}
              >
                <span>{published ? 'View Live' : 'Draft URL (?preview=true)'}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitArticle(false)}
              className="px-4 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-100 text-xs font-bold text-gray-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Save as Draft</span>
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => submitArticle(true)}
              className="px-5 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>
                {submitting
                  ? 'Saving...'
                  : mode === 'edit'
                  ? 'Save & Publish Live'
                  : 'Publish Live'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
