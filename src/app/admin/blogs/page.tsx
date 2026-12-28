'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import AdminHeader from '@/components/admin/AdminHeader';
import BlogEditorPreviewModal, {
  BlogDraftSeed,
} from '@/components/admin/blog/BlogEditorPreviewModal';
import OneClickBlogPublisher from '@/components/admin/blog/OneClickBlogPublisher';
import AiQaStudioPanel from '@/components/admin/blog/AiQaStudioPanel';
import BlogSchedulerPanel from '@/components/admin/blog/BlogSchedulerPanel';
import BlogIntegrationsTokensPanel from '@/components/admin/blog/BlogIntegrationsTokensPanel';
import {
  AdminBlogItem,
  DEFAULT_BLOG_CATEGORIES,
} from '@/components/admin/blog/blogConstants';
import {
  BookOpen,
  Plus,
  Trash2,
  Edit,
  ExternalLink,
  Eye,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Search,
  Filter,
  X,
  Sparkles,
  Zap,
  HelpCircle,
  Clock,
  Star,
  KeyRound,
  Globe,
  FileText,
  Newspaper,
} from 'lucide-react';

type StudioTab = 'library' | 'one-click' | 'qa' | 'scheduler' | 'integrations';
type StatusFilter = 'ALL' | 'PUBLISHED' | 'DRAFT' | 'FEATURED';

const EMPTY_DRAFT: BlogDraftSeed = {
  id: null,
  title: '',
  slug: '',
  excerpt: '',
  content: '',
  takeaways: [],
  category: 'Business & Wealth',
  readTime: '5 min read',
  authorName: 'Ditya Editorial Team',
  image: '/images/hero-banner-clean.jpg',
  published: true,
  featured: false,
};

export default function AdminBlogsPage() {
  const [activeTab, setActiveTab] = useState<StudioTab>('library');
  const [blogs, setBlogs] = useState<AdminBlogItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notification, setNotification] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Shared Create / Edit / Preview Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [modalInitialTab, setModalInitialTab] = useState<'edit' | 'preview'>('edit');
  const [modalDraft, setModalDraft] = useState<BlogDraftSeed>(EMPTY_DRAFT);

  const fetchBlogs = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/blogs', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.success) {
        setBlogs(data.data || []);
      } else {
        setNotification({
          type: 'error',
          message: data.message || 'Failed to load blog articles.',
        });
      }
    } catch {
      setNotification({
        type: 'error',
        message: 'Network error while fetching articles.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBlogs();
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (
        tabParam === 'one-click' ||
        tabParam === 'qa' ||
        tabParam === 'scheduler' ||
        tabParam === 'integrations'
      ) {
        setActiveTab(tabParam);
      }
    }
  }, []);

  const showSuccess = (message: string) => {
    setNotification({ type: 'success', message });
  };

  const showError = (message: string) => {
    setNotification({ type: 'error', message });
  };

  const openCreateModal = () => {
    setModalMode('create');
    setModalInitialTab('edit');
    setModalDraft(EMPTY_DRAFT);
    setModalOpen(true);
    setNotification(null);
  };

  const openEditModal = (blog: AdminBlogItem, initialTab: 'edit' | 'preview' = 'edit') => {
    setModalMode('edit');
    setModalInitialTab(initialTab);
    setModalDraft({
      id: blog.id,
      title: blog.title,
      slug: blog.slug,
      excerpt: blog.excerpt || '',
      content: blog.content || '',
      takeaways: Array.isArray(blog.takeaways) ? blog.takeaways : [],
      category: blog.category || 'Business & Wealth',
      readTime: blog.readTime || '5 min read',
      authorName: blog.authorName || 'Ditya Editorial Team',
      image: blog.image || '/images/hero-banner-clean.jpg',
      published: Boolean(blog.published),
      featured: Boolean(blog.featured),
    });
    setModalOpen(true);
    setNotification(null);
  };

  const openPreviewFromAi = (seed: BlogDraftSeed) => {
    setModalMode(seed.id ? 'edit' : 'create');
    setModalInitialTab('preview');
    setModalDraft(seed);
    setModalOpen(true);
  };

  const handleQuickPatch = async (
    blog: AdminBlogItem,
    patch: { published?: boolean; featured?: boolean }
  ) => {
    setTogglingId(blog.id);
    try {
      const res = await fetch('/api/admin/blogs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: blog.id, ...patch }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setBlogs((prev) =>
          prev.map((item) =>
            item.id === blog.id
              ? {
                  ...item,
                  published:
                    typeof patch.published === 'boolean' ? patch.published : item.published,
                  featured:
                    typeof patch.featured === 'boolean' ? patch.featured : item.featured,
                }
              : item
          )
        );
        if (typeof patch.published === 'boolean') {
          showSuccess(
            patch.published
              ? `"${blog.title}" is now Published live.`
              : `"${blog.title}" moved to Drafts.`
          );
        } else if (typeof patch.featured === 'boolean') {
          showSuccess(
            patch.featured
              ? `Pinned "${blog.title}" as a Featured article.`
              : `Unpinned "${blog.title}" from Featured.`
          );
        }
      } else {
        showError(json.message || 'Could not update article status.');
      }
    } catch {
      showError('Network error while updating article flag.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to permanently delete this blog article?')) {
      return;
    }

    setDeletingId(id);
    setNotification(null);

    try {
      const res = await fetch('/api/admin/blogs', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        showSuccess('Article deleted successfully.');
        setBlogs((prev) => prev.filter((b) => b.id !== id));
      } else {
        showError(data.message || 'Failed to delete article.');
      }
    } catch {
      showError('Network error while deleting article.');
    } finally {
      setDeletingId(null);
    }
  };

  const allCategories = useMemo(
    () =>
      Array.from(
        new Set([...DEFAULT_BLOG_CATEGORIES, ...blogs.map((b) => b.category).filter(Boolean)])
      ),
    [blogs]
  );

  const publishedCount = useMemo(() => blogs.filter((b) => b.published).length, [blogs]);
  const draftCount = useMemo(() => blogs.filter((b) => !b.published).length, [blogs]);
  const featuredCount = useMemo(() => blogs.filter((b) => b.featured).length, [blogs]);

  const filteredBlogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return blogs.filter((b) => {
      const matchesSearch =
        !q ||
        b.title.toLowerCase().includes(q) ||
        b.slug.toLowerCase().includes(q) ||
        (b.excerpt && b.excerpt.toLowerCase().includes(q));
      const matchesCategory =
        selectedCategoryFilter === 'ALL' || b.category === selectedCategoryFilter;
      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'PUBLISHED' && b.published) ||
        (statusFilter === 'DRAFT' && !b.published) ||
        (statusFilter === 'FEATURED' && Boolean(b.featured));
      return matchesSearch && matchesCategory && matchesStatus;
    });
  }, [blogs, searchTerm, selectedCategoryFilter, statusFilter]);

  return (
    <div className="min-h-screen bg-[#FBFBFB] pb-24">
      <AdminHeader />

      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 pt-10">
        {/* Page Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-7">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#059669] tracking-wider uppercase bg-emerald-50 px-2.5 py-1 rounded border border-emerald-200">
                Editorial &amp; AI Hub
              </span>
              <span className="text-xs text-gray-500 font-medium">
                {blogs.length} Total • {publishedCount} Live • {draftCount} Drafts • {featuredCount} Featured
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#041614] tracking-tight mt-1.5">
              Blog, AI Publisher &amp; Scheduler
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-1">
              Publish in one click, turn customer questions into guides, schedule hands-free posts, or edit articles with a Live Visitor Preview.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/ai/setup"
              className="px-3.5 py-2.5 bg-white border border-gray-200 hover:border-[#059669] rounded-asymmetric text-xs font-bold text-[#041614] flex items-center space-x-1.5 shadow-sm transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#059669]" />
              <span>AI Keys &amp; Backup</span>
            </Link>

            <Link
              href="/admin/ai"
              className="px-3.5 py-2.5 bg-[#041614] hover:bg-[#0D2622] text-emerald-300 border border-emerald-500/30 rounded-asymmetric text-xs font-bold flex items-center space-x-1.5 shadow-md transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              <span>AI Chat Studio</span>
            </Link>

            <Link
              href="/blog"
              target="_blank"
              className="px-3.5 py-2.5 bg-white border border-gray-200 hover:border-gray-400 rounded-asymmetric text-xs font-semibold text-gray-700 flex items-center space-x-1.5 shadow-sm transition-colors"
            >
              <span>Public Blog</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>

            <button
              type="button"
              onClick={openCreateModal}
              className="btn-ditya-orange text-xs py-2.5 px-4 font-bold flex items-center space-x-1.5 shadow-md cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Manual Article</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 mb-6 bg-white p-2 rounded-2xl border border-gray-200/80 shadow-sm">
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'library'
                ? 'bg-[#041614] text-white shadow-sm'
                : 'text-gray-600 hover:bg-gray-100'
            }`}
          >
            <BookOpen className="w-4 h-4 text-[#059669]" />
            <span>Articles Library ({blogs.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('one-click')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'one-click'
                ? 'bg-[#059669] text-white shadow-md shadow-emerald-600/20'
                : 'text-gray-600 hover:bg-emerald-50 hover:text-[#041614]'
            }`}
          >
            <Zap className="w-4 h-4" />
            <span>1-Click AI Publisher</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('qa')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'qa'
                ? 'bg-[#059669] text-white shadow-md shadow-emerald-600/20'
                : 'text-gray-600 hover:bg-emerald-50 hover:text-[#041614]'
            }`}
          >
            <HelpCircle className="w-4 h-4" />
            <span>AI Q&amp;A Studio</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('scheduler')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'scheduler'
                ? 'bg-[#059669] text-white shadow-md shadow-emerald-600/20'
                : 'text-gray-600 hover:bg-emerald-50 hover:text-[#041614]'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Auto-Post Scheduler</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('integrations')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'integrations'
                ? 'bg-[#059669] text-white shadow-md shadow-emerald-600/20'
                : 'text-gray-600 hover:bg-emerald-50 hover:text-[#041614]'
            }`}
          >
            <Newspaper className="w-4 h-4" />
            <span>News &amp; {'{{Tokens}}'}</span>
          </button>
        </div>

        {/* Notifications */}
        {notification && (
          <div
            className={`mb-6 p-4 rounded-asymmetric flex items-center justify-between text-xs font-semibold ${
              notification.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-red-50 text-red-800 border border-red-200'
            }`}
          >
            <div className="flex items-center space-x-2">
              {notification.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span>{notification.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotification(null)}
              className="text-gray-400 hover:text-gray-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* TAB 1: Articles Library */}
        {activeTab === 'library' && (
          <>
            {/* Search, Status Pills & Category Filter Dock */}
            <div className="bg-white p-4 sm:p-5 rounded-asymmetric border border-gray-200/80 shadow-sm mb-6 space-y-4">
              <div className="flex flex-col sm:flex-row gap-4 justify-between items-center">
                <div className="relative w-full sm:w-96">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search articles by title, keyword, or URL slug..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#059669]"
                  />
                </div>

                <div className="flex items-center space-x-2 w-full sm:w-auto">
                  <Filter className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                  <span className="text-xs text-gray-500 font-medium shrink-0">Category:</span>
                  <select
                    value={selectedCategoryFilter}
                    onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                    className="w-full sm:w-auto px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#059669] bg-white font-medium"
                  >
                    <option value="ALL">All Categories ({blogs.length})</option>
                    {allCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat} ({blogs.filter((b) => b.category === cat).length})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Status Filter Pills */}
              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-gray-100">
                <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mr-1">
                  Quick Filter:
                </span>
                {(
                  [
                    { key: 'ALL', label: `All (${blogs.length})` },
                    { key: 'PUBLISHED', label: `Published (${publishedCount})` },
                    { key: 'DRAFT', label: `Drafts (${draftCount})` },
                    { key: 'FEATURED', label: `Featured (${featuredCount})` },
                  ] as { key: StatusFilter; label: string }[]
                ).map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setStatusFilter(pill.key)}
                    className={`px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                      statusFilter === pill.key
                        ? 'bg-[#041614] text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Blog Table Card */}
            <div className="bg-white rounded-asymmetric border border-gray-200/80 shadow-sm overflow-hidden">
              {loading ? (
                <div className="py-24 text-center space-y-3">
                  <Loader2 className="w-8 h-8 animate-spin text-[#059669] mx-auto" />
                  <p className="text-xs text-gray-500">Loading blog library...</p>
                </div>
              ) : filteredBlogs.length === 0 ? (
                <div className="py-20 text-center space-y-3 px-4">
                  <BookOpen className="w-10 h-10 text-gray-300 mx-auto" />
                  <h3 className="text-sm font-bold text-gray-700">No Matching Articles</h3>
                  <p className="text-xs text-gray-500 max-w-sm mx-auto">
                    {searchTerm || selectedCategoryFilter !== 'ALL' || statusFilter !== 'ALL'
                      ? 'Try clearing your search or status filter.'
                      : 'Generate an article with 1-Click AI or create one manually.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('one-click')}
                    className="btn-ditya-orange text-xs py-2 px-4 inline-flex items-center space-x-1.5 cursor-pointer mt-2"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>Try 1-Click AI Publisher</span>
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#041614] text-white text-[11px] uppercase tracking-wider font-bold">
                        <th className="py-3.5 px-3 w-16">Cover</th>
                        <th className="py-3.5 px-3">Article &amp; Category</th>
                        <th className="py-3.5 px-3">Status &amp; Pin</th>
                        <th className="py-3.5 px-3 hidden xl:table-cell">URL Slug</th>
                        <th className="py-3.5 px-3">Read / Date</th>
                        <th className="py-3.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-xs text-gray-700">
                      {filteredBlogs.map((b) => (
                        <tr key={b.id} className="hover:bg-gray-50/70 transition-colors">
                          <td className="py-3 px-4 shrink-0">
                            <div className="w-16 h-10 rounded-lg overflow-hidden border border-gray-200 bg-gray-100 relative shadow-2xs">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={b.image || '/images/hero-banner-clean.jpg'}
                                alt={b.title}
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).src =
                                    '/images/hero-banner-clean.jpg';
                                }}
                              />
                            </div>
                          </td>

                          <td className="py-3.5 px-4 font-semibold text-[#041614] max-w-sm">
                            <div className="font-bold text-sm leading-snug line-clamp-2">
                              {b.title}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#059669] bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                {b.category}
                              </span>
                              {b.takeaways && b.takeaways.length > 0 && (
                                <span className="text-[10px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded">
                                  {b.takeaways.length} takeaways
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={togglingId === b.id}
                                onClick={() =>
                                  handleQuickPatch(b, { published: !b.published })
                                }
                                title="Click to toggle Published / Draft"
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                  b.published
                                    ? 'bg-emerald-100 text-[#059669] hover:bg-emerald-200'
                                    : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                                }`}
                              >
                                {b.published ? (
                                  <Globe className="w-3 h-3" />
                                ) : (
                                  <FileText className="w-3 h-3" />
                                )}
                                <span>{b.published ? 'Published' : 'Draft'}</span>
                              </button>

                              <button
                                type="button"
                                disabled={togglingId === b.id}
                                onClick={() => handleQuickPatch(b, { featured: !b.featured })}
                                title={
                                  b.featured
                                    ? 'Unpin from Featured'
                                    : 'Pin as Featured at top of blog'
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                  b.featured
                                    ? 'bg-amber-200 text-[#041614] hover:bg-amber-300'
                                    : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                                }`}
                              >
                                <Star
                                  className={`w-3 h-3 ${
                                    b.featured ? 'fill-[#041614]' : ''
                                  }`}
                                />
                                <span>{b.featured ? 'Featured' : 'Pin'}</span>
                              </button>
                            </div>
                          </td>

                          <td className="py-3.5 px-3 font-mono text-gray-500 text-[11px] max-w-[140px] truncate hidden xl:table-cell">
                            /blog/{b.slug}
                          </td>

                          <td className="py-3.5 px-3 text-gray-500 whitespace-nowrap">
                            <div>{b.readTime}</div>
                            <div className="text-[11px] text-gray-400">
                              {new Date(b.createdAt).toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </div>
                          </td>

                          <td className="py-3.5 px-3 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(b, 'preview')}
                              className="inline-flex items-center space-x-1 px-2.5 py-1.5 bg-gray-100 hover:bg-[#041614] text-gray-700 hover:text-white rounded text-xs font-semibold transition-colors cursor-pointer"
                              title="Open Live Visitor Preview"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Preview</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => openEditModal(b, 'edit')}
                              className="inline-flex items-center space-x-1 px-2.5 py-1.5 bg-emerald-50 hover:bg-[#059669] text-[#059669] hover:text-white rounded text-xs font-semibold transition-colors cursor-pointer border border-emerald-200"
                              title="Edit article"
                            >
                              <Edit className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>

                            <Link
                              href={`/blog/${b.slug}`}
                              target="_blank"
                              className="inline-flex items-center p-1.5 bg-gray-50 hover:bg-gray-200 text-gray-600 rounded transition-colors"
                              title="Open live page in new tab"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </Link>

                            <button
                              type="button"
                              onClick={() => handleDelete(b.id)}
                              disabled={deletingId === b.id}
                              className="inline-flex items-center space-x-1 px-2.5 py-1.5 bg-red-50 hover:bg-red-600 text-red-600 hover:text-white rounded text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 border border-red-200"
                              title="Delete article"
                            >
                              {deletingId === b.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                              <span>Delete</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {/* TAB 2: 1-Click AI Publisher */}
        {activeTab === 'one-click' && (
          <OneClickBlogPublisher
            allCategories={allCategories}
            onPublished={(msg) => {
              showSuccess(msg);
              fetchBlogs();
            }}
            onDeleted={(msg) => {
              showSuccess(msg);
              fetchBlogs();
            }}
            onOpenPreviewModal={openPreviewFromAi}
            onError={showError}
          />
        )}

        {/* TAB 3: AI Q&A Studio */}
        {activeTab === 'qa' && (
          <AiQaStudioPanel
            allCategories={allCategories}
            onPublished={(msg) => {
              showSuccess(msg);
              fetchBlogs();
            }}
            onOpenPreviewModal={openPreviewFromAi}
            onError={showError}
          />
        )}

        {/* TAB 4: Auto-Post Scheduler */}
        {activeTab === 'scheduler' && (
          <BlogSchedulerPanel
            allCategories={allCategories}
            onPublished={(msg) => {
              showSuccess(msg);
              fetchBlogs();
            }}
            onError={showError}
          />
        )}

        {/* TAB 5: Market Providers, RSS News Wire & Dynamic {{Tokens}} */}
        {activeTab === 'integrations' && (
          <BlogIntegrationsTokensPanel
            onSuccess={showSuccess}
            onError={showError}
          />
        )}
      </main>

      {/* Unified Create / Edit / Live Visitor Preview Modal */}
      <BlogEditorPreviewModal
        open={modalOpen}
        mode={modalMode}
        initialTab={modalInitialTab}
        draft={modalDraft}
        allCategories={allCategories}
        onClose={() => setModalOpen(false)}
        onSaved={(msg) => {
          showSuccess(msg);
          fetchBlogs();
        }}
        onDeleted={(msg) => {
          showSuccess(msg);
          fetchBlogs();
        }}
        onError={showError}
      />
    </div>
  );
}
