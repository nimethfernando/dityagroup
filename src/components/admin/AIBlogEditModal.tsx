'use client';

import React, { useEffect, useState } from 'react';
import {
  X,
  BookOpen,
  Save,
  Send,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import AdminImageUpload from './AdminImageUpload';
import type { GeneratedBlogDraft } from '@/lib/aiStorage';

interface AIBlogEditModalProps {
  isOpen: boolean;
  draft: GeneratedBlogDraft | null;
  onClose: () => void;
  onSaveDraft: (updated: GeneratedBlogDraft) => Promise<void>;
  onPublishBlog: (updated: GeneratedBlogDraft) => Promise<void>;
  onDeleteBlog?: (draft: GeneratedBlogDraft) => Promise<boolean>;
  publishing: boolean;
  deleting?: boolean;
}

const CATEGORIES = [
  'Ditya Astroverse',
  'Ancient Wisdom & Science',
  'Business & Wealth',
  'Vedic Mathematics',
  'Tech & Architecture',
  'Personal Growth & Mindset',
  'Global Expansion',
  'Leadership',
  'Networking & Trust',
];

export default function AIBlogEditModal({
  isOpen,
  draft,
  onClose,
  onSaveDraft,
  onPublishBlog,
  onDeleteBlog,
  publishing,
  deleting = false,
}: AIBlogEditModalProps) {
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [category, setCategory] = useState('Business & Wealth');
  const [customCategory, setCustomCategory] = useState('');
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [readTime, setReadTime] = useState('6 min read');
  const [authorName, setAuthorName] = useState('Ditya Group Editorial');
  const [excerpt, setExcerpt] = useState('');
  const [content, setContent] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);

  useEffect(() => {
    if (draft) {
      setTitle(draft.title || '');
      setSlug(draft.slug || '');
      if (CATEGORIES.includes(draft.category)) {
        setCategory(draft.category);
        setIsCustomCategory(false);
        setCustomCategory('');
      } else {
        setCategory('CUSTOM');
        setIsCustomCategory(true);
        setCustomCategory(draft.category || '');
      }
      setReadTime(draft.readTime || '6 min read');
      setAuthorName(draft.authorName || 'Ditya Group Editorial');
      setExcerpt(draft.excerpt || '');
      setContent(draft.content || '');
      setImageUrl(draft.imageUrl || '/images/hero-banner-clean.jpg');
    }
  }, [draft]);

  if (!isOpen || !draft) return null;

  const buildUpdatedDraft = (): GeneratedBlogDraft => ({
    ...draft,
    title: title.trim(),
    slug: slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/(^-|-$)+/g, ''),
    category:
      isCustomCategory && customCategory.trim() ? customCategory.trim() : category,
    readTime: readTime.trim() || '5 min read',
    authorName: authorName.trim() || 'Ditya Group Editorial',
    excerpt: excerpt.trim(),
    content: content.trim(),
    imageUrl: imageUrl.trim() || '/images/hero-banner-clean.jpg',
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDraft(true);
    try {
      await onSaveDraft(buildUpdatedDraft());
      onClose();
    } finally {
      setSavingDraft(false);
    }
  };

  const handlePublish = async () => {
    await onPublishBlog(buildUpdatedDraft());
    onClose();
  };

  const handleDelete = async () => {
    if (!onDeleteBlog || !draft) return;
    const deleted = await onDeleteBlog(buildUpdatedDraft());
    if (deleted) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="relative w-full max-w-3xl max-h-[92vh] overflow-y-auto bg-white dark:bg-[#061A17] rounded-2xl p-6 sm:p-8 shadow-2xl border border-gray-200 dark:border-white/10 text-gray-800 dark:text-gray-100">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 text-gray-400 hover:text-gray-700 dark:hover:text-white p-1 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center space-x-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 flex items-center justify-center text-[#059669] dark:text-emerald-400">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#041614] dark:text-white">
              Customize AI Blog Draft
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Review or fine-tune any field before saving or publishing live to `/blog`
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div>
            <label className="block text-gray-700 dark:text-gray-300 font-bold mb-1">
              Article Title *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-gray-300 dark:border-white/15 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white rounded-xl focus:outline-none focus:border-[#059669]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-gray-700 dark:text-gray-300 font-bold mb-1">
                URL Slug *
              </label>
              <input
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-gray-300 dark:border-white/15 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white rounded-xl font-mono focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div>
              <label className="block text-gray-700 dark:text-gray-300 font-bold mb-1">
                Category *
              </label>
              <select
                value={isCustomCategory ? 'CUSTOM' : category}
                onChange={(e) => {
                  if (e.target.value === 'CUSTOM') {
                    setIsCustomCategory(true);
                  } else {
                    setIsCustomCategory(false);
                    setCategory(e.target.value);
                  }
                }}
                className="w-full px-3.5 py-2.5 border border-gray-300 dark:border-white/15 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white rounded-xl focus:outline-none focus:border-[#059669]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="CUSTOM">+ Custom Category...</option>
              </select>
            </div>
          </div>

          {isCustomCategory && (
            <div>
              <label className="block text-gray-700 dark:text-gray-300 font-bold mb-1">
                Custom Category Name *
              </label>
              <input
                type="text"
                required
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="e.g. Vedic Astrology, Executive Strategy"
                className="w-full px-3.5 py-2.5 border border-[#059669] bg-emerald-50/40 dark:bg-emerald-500/10 text-[#041614] dark:text-white rounded-xl focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-gray-700 dark:text-gray-300 font-bold mb-1">
                Read Time
              </label>
              <input
                type="text"
                value={readTime}
                onChange={(e) => setReadTime(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-gray-300 dark:border-white/15 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white rounded-xl focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div>
              <label className="block text-gray-700 dark:text-gray-300 font-bold mb-1">
                Author Name
              </label>
              <input
                type="text"
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-gray-300 dark:border-white/15 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white rounded-xl focus:outline-none focus:border-[#059669]"
              />
            </div>
          </div>

          <AdminImageUpload
            label="Cover Image"
            value={imageUrl}
            onChange={setImageUrl}
            description="Keep your AI-generated cover image, upload a custom file, or paste a URL"
            defaultUrl="/images/hero-banner-clean.jpg"
          />

          <div>
            <label className="block text-gray-700 dark:text-gray-300 font-bold mb-1">
              Excerpt / SEO Summary
            </label>
            <textarea
              rows={2}
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-gray-300 dark:border-white/15 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white rounded-xl focus:outline-none focus:border-[#059669]"
            />
          </div>

          <div>
            <label className="block text-gray-700 dark:text-gray-300 font-bold mb-1">
              Full Article Body (separate paragraphs with blank lines) *
            </label>
            <textarea
              rows={12}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-gray-300 dark:border-white/15 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white rounded-xl focus:outline-none focus:border-[#059669] leading-relaxed"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-gray-200 dark:border-white/10">
            <div>
              {onDeleteBlog && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting || publishing || savingDraft}
                  className="px-4 py-2.5 rounded-xl bg-red-50 dark:bg-red-500/15 hover:bg-red-600 text-red-600 dark:text-red-400 hover:text-white border border-red-200 dark:border-red-500/30 font-bold inline-flex items-center space-x-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {deleting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>{deleting ? 'Deleting...' : 'Delete Blog'}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5 font-bold cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={savingDraft || publishing || deleting}
                className="px-4 py-2.5 rounded-xl bg-[#041614] dark:bg-white/10 hover:opacity-90 text-white font-bold inline-flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
              >
                {savingDraft ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>Save Changes to Draft</span>
              </button>

              <button
                type="button"
                onClick={handlePublish}
                disabled={publishing || savingDraft || deleting}
                className="px-5 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold inline-flex items-center space-x-1.5 shadow-md cursor-pointer disabled:opacity-50"
              >
                {publishing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>
                  {publishing
                    ? draft.publishedSlug
                      ? 'Updating...'
                      : 'Publishing...'
                    : draft.publishedSlug
                    ? 'Update Live Blog'
                    : 'Publish Live to Blog'}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
