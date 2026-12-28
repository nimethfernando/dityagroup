'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Clock,
  Calendar,
  User,
  Share2,
  Phone,
  Mail,
  HelpCircle,
  Tag,
  Sparkles,
  Star,
  Trash2,
  Loader2,
  Edit3,
  Newspaper,
  ExternalLink,
} from 'lucide-react';
import { useConsultation } from '@/contexts/ConsultationContext';
import SafeImage from '@/components/SafeImage';
import BlogArticleBody from '@/components/blog/BlogArticleBody';
import { BlogLink } from '@/components/blog/BlogLink';

export interface SinglePostData {
  title: string;
  category: string;
  author: string;
  date: string;
  readTime: string;
  excerpt: string;
  takeaways?: string[];
  faqs?: { question: string; answer: string }[];
  newsUpdates?: {
    title: string;
    source: string;
    url: string;
    publishedAt: string;
    summary?: string;
    sentiment?: 'positive' | 'neutral' | 'caution';
  }[];
  published?: boolean;
  featured?: boolean;
  image?: string;
  content: string[];
}

export interface SidebarRecentPost {
  id: string;
  title: string;
  slug: string;
  date: string;
}

interface BlogPostClientProps {
  slug?: string;
  post: SinglePostData;
  recentPosts: SidebarRecentPost[];
  categories: { name: string; count: number }[];
}

export default function BlogPostClient({
  slug,
  post: initialPost,
  recentPosts: initialRecentPosts,
  categories,
}: BlogPostClientProps) {
  const router = useRouter();
  const { openModal } = useConsultation();
  const [post, setPost] = React.useState<SinglePostData>(initialPost);
  const [recentPosts, setRecentPosts] = React.useState<SidebarRecentPost[]>(initialRecentPosts);
  const [resolvingDynamicSlug, setResolvingDynamicSlug] = React.useState(false);
  const [notFoundDynamic, setNotFoundDynamic] = React.useState(false);
  const [isAdminUi, setIsAdminUi] = React.useState(false);
  const [deletingPost, setDeletingPost] = React.useState(false);

  React.useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    if (process.env.NEXT_PUBLIC_STATIC_EXPORT !== 'true') return;
    const match = window.location.pathname.match(/^\/blog\/([^/]+)\/?$/);
    const activeSlug = match?.[1] ? decodeURIComponent(match[1]) : slug;
    if (activeSlug && slug && activeSlug !== slug) {
      setResolvingDynamicSlug(true);
    }
  }, [slug]);

  React.useEffect(() => {
    setIsAdminUi(
      typeof document !== 'undefined' && document.cookie.includes('ditya_admin_ui=1')
    );
  }, []);

  const resolveCurrentSlug = () => {
    if (typeof window !== 'undefined') {
      const m = window.location.pathname.match(/^\/blog\/([^/]+)\/?$/);
      if (m?.[1]) return decodeURIComponent(m[1]);
    }
    return slug || '';
  };

  const handleAdminDeleteCurrentPost = async () => {
    const targetSlug = resolveCurrentSlug();
    if (!targetSlug) return;
    if (!confirm(`Permanently delete "${post.title}" from the blog?`)) return;
    setDeletingPost(true);
    try {
      const res = await fetch('/api/admin/blogs', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: targetSlug }),
      });
      const json = await res.json().catch(() => null);
      if (res.status === 401) {
        if (typeof document !== 'undefined') {
          document.cookie = 'ditya_admin_ui=; path=/; max-age=0; SameSite=Lax';
        }
        setIsAdminUi(false);
        alert('Please sign in at /admin/login to delete articles.');
        return;
      }
      if (res.ok && json?.success) {
        router.push('/blog');
        router.refresh();
      } else {
        alert(json?.message || 'Failed to delete article.');
      }
    } catch {
      alert('Network error while deleting article.');
    } finally {
      setDeletingPost(false);
    }
  };

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const match = window.location.pathname.match(/^\/blog\/([^/]+)\/?$/);
      const urlSlug = match?.[1] ? decodeURIComponent(match[1]) : slug;
      if (urlSlug && slug && urlSlug !== slug) return;
    }
    setPost(initialPost);
    setRecentPosts(initialRecentPosts);
  }, [initialPost, initialRecentPosts, slug]);

  // Hydrate freshly published DB blogs or ?preview=true draft views via /api/blogs
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const isPreviewParam = new URLSearchParams(window.location.search).get('preview') === 'true';
    const isStatic = process.env.NEXT_PUBLIC_STATIC_EXPORT === 'true';
    const match = window.location.pathname.match(/^\/blog\/([^/]+)\/?$/);
    const activeSlug = match?.[1] ? decodeURIComponent(match[1]) : slug;
    const slugMismatch = Boolean(activeSlug && slug && activeSlug !== slug);
    if (!isStatic && !isPreviewParam && !slugMismatch) return;
    if (!activeSlug) return;

    let cancelled = false;
    if (slugMismatch) {
      setResolvingDynamicSlug(true);
      setNotFoundDynamic(false);
    }

    const apiUrl = `/api/blogs?slug=${encodeURIComponent(activeSlug)}${
      isPreviewParam ? '&preview=true' : ''
    }`;

    fetch(apiUrl, { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        return { ok: res.ok, json };
      })
      .then(({ ok, json }) => {
        if (cancelled) return;
        if (ok && json?.success && json?.data?.post) {
          const fetchedPost = json.data.post as SinglePostData;
          setPost(fetchedPost);
          if (Array.isArray(json.data.recentPosts)) {
            setRecentPosts(json.data.recentPosts);
          }
          if (fetchedPost.title) {
            document.title = `${fetchedPost.title} | Ditya Group Blog`;
            const metaDesc = document.querySelector('meta[name="description"]');
            if (metaDesc && fetchedPost.excerpt) {
              metaDesc.setAttribute('content', fetchedPost.excerpt);
            }
          }
          setNotFoundDynamic(false);
        } else if (slugMismatch) {
          setNotFoundDynamic(true);
          document.title = 'Article Not Found | Ditya Group Blog';
        }
      })
      .catch(() => {
        if (!cancelled && slugMismatch) {
          setNotFoundDynamic(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setResolvingDynamicSlug(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (resolvingDynamicSlug) {
    return (
      <div className="pb-20 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-gray-100 transition-colors duration-200">
        <section className="bg-gradient-to-r from-[#020D0C] via-[#041614] to-[#0D2622] text-white py-16 lg:py-20 border-b border-white/5">
          <div className="max-w-[1240px] mx-auto px-4 sm:px-6 space-y-5">
            <Link
              href="/blog"
              className="inline-flex items-center space-x-2 text-xs font-semibold text-emerald-400 hover:text-emerald-300 bg-white/5 border border-white/10 px-3.5 py-1.5 rounded-full transition-all"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to All Articles</span>
            </Link>
            <div className="h-9 sm:h-11 w-3/4 max-w-2xl rounded-xl bg-white/10 animate-pulse" />
            <div className="h-4 w-56 rounded-lg bg-white/10 animate-pulse" />
          </div>
        </section>
        <section className="py-16 max-w-[1240px] mx-auto px-4 sm:px-6">
          <div className="max-w-3xl space-y-4">
            <div className="h-64 sm:h-80 w-full rounded-3xl bg-gray-100 dark:bg-white/5 animate-pulse" />
            <div className="h-4 w-full rounded bg-gray-100 dark:bg-white/5 animate-pulse" />
            <div className="h-4 w-5/6 rounded bg-gray-100 dark:bg-white/5 animate-pulse" />
            <div className="h-4 w-2/3 rounded bg-gray-100 dark:bg-white/5 animate-pulse" />
          </div>
        </section>
      </div>
    );
  }

  if (notFoundDynamic) {
    return (
      <div className="pb-20 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-gray-100 transition-colors duration-200">
        <section className="bg-gradient-to-r from-[#020D0C] via-[#041614] to-[#0D2622] text-white py-16 lg:py-20 border-b border-white/5">
          <div className="max-w-[1240px] mx-auto px-4 sm:px-6 space-y-4">
            <Link
              href="/blog"
              className="inline-flex items-center space-x-2 text-xs font-semibold text-emerald-400 hover:text-emerald-300 bg-white/5 border border-white/10 px-3.5 py-1.5 rounded-full transition-all"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to All Articles</span>
            </Link>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold !text-white leading-tight">
              Article Not Found
            </h1>
            <p className="text-sm text-gray-300 max-w-xl">
              This article may have been moved, unpublished, or permanently deleted.
            </p>
          </div>
        </section>
        <section className="py-14 max-w-[1240px] mx-auto px-4 sm:px-6">
          <Link
            href="/blog"
            className="btn-ditya-orange text-xs py-2.5 px-5 font-semibold inline-flex items-center space-x-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Explore All Articles</span>
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="pb-20 bg-white dark:bg-[#030F0E] text-[#041614] dark:text-gray-100 transition-colors duration-200">
      {/* 1. Header Banner */}
      <section className="bg-gradient-to-r from-[#020D0C] via-[#041614] to-[#0D2622] text-white py-16 lg:py-20 relative overflow-hidden border-b border-white/5">
        {/* Sacred Geometry Silk Banner Background */}
        <div className="absolute inset-0 z-0 pointer-events-none">
          <Image
            src="/images/inner-banner-bg.jpg"
            alt="Blog Post Background"
            fill
            priority
            className="object-cover object-center opacity-25 mix-blend-overlay"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#020D0C]/90 via-[#041614]/80 to-[#0D2622]/85" />
        </div>

        <div className="absolute top-0 right-0 w-96 h-96 bg-[#059669]/15 rounded-full blur-3xl pointer-events-none z-0" />

        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 relative z-10">
          {/* Top Navigation & Category Badge Bar */}
          <div className="w-full flex flex-wrap items-center justify-between gap-4 mb-6">
            <Link
              href="/blog"
              className="inline-flex items-center space-x-2 text-xs font-semibold text-emerald-400 hover:text-emerald-300 bg-white/5 hover:bg-white/10 border border-white/10 px-3.5 py-1.5 rounded-full transition-all group shadow-xs shrink-0"
            >
              <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
              <span>Back to All Articles</span>
            </Link>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="inline-flex items-center text-[11px] font-extrabold uppercase tracking-wider text-white bg-[#059669] px-3.5 py-1.5 rounded-full shadow-md border border-emerald-400/20">
                {post.category}
              </span>
              {post.featured && (
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-[#041614] bg-amber-300 px-3 py-1.5 rounded-full shadow-md">
                  <Star className="w-3.5 h-3.5 fill-[#041614]" />
                  <span>Featured</span>
                </span>
              )}
              {post.published === false && (
                <span className="inline-flex items-center text-[11px] font-extrabold uppercase tracking-wider text-amber-200 bg-white/10 border border-amber-300/40 px-3 py-1.5 rounded-full">
                  Draft Preview
                </span>
              )}
              {isAdminUi && (
                <>
                  <Link
                    href="/admin/blogs"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-white bg-white/15 hover:bg-white/25 border border-white/20 px-3 py-1.5 rounded-full transition-colors"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Manage Blogs</span>
                  </Link>
                  <button
                    type="button"
                    disabled={deletingPost}
                    onClick={handleAdminDeleteCurrentPost}
                    className="inline-flex items-center gap-1 text-[11px] font-extrabold text-white bg-red-600/90 hover:bg-red-700 border border-red-400/40 px-3.5 py-1.5 rounded-full shadow-md transition-colors cursor-pointer disabled:opacity-50"
                    title="Delete this article permanently"
                  >
                    {deletingPost ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Trash2 className="w-3 h-3" />
                    )}
                    <span>{deletingPost ? 'Deleting...' : 'Delete Blog'}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold !text-white leading-tight max-w-4xl tracking-tight drop-shadow-md">
            {post.title}
          </h1>

          <div className="flex flex-wrap items-center gap-6 mt-6 text-xs text-gray-300 border-t border-white/10 pt-4">
            <span className="flex items-center space-x-1.5">
              <User className="w-4 h-4 text-[#059669]" />
              <span>{post.author}</span>
            </span>
            <span className="flex items-center space-x-1.5">
              <Calendar className="w-4 h-4 text-[#059669]" />
              <span>{post.date}</span>
            </span>
            <span className="flex items-center space-x-1.5">
              <Clock className="w-4 h-4 text-[#059669]" />
              <span>{post.readTime}</span>
            </span>
          </div>
        </div>
      </section>

      {/* 2. Main Article & Sidebar Grid */}
      <section className="py-16 max-w-[1240px] mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          {/* Main Article Body */}
          <article className="lg:col-span-8 space-y-6 text-gray-700 dark:text-gray-300 leading-relaxed text-sm sm:text-base">
            {/* Featured Cover Image */}
            {post.image && (
              <div className="relative h-64 sm:h-[400px] w-full rounded-3xl overflow-hidden shadow-xl border border-gray-100 dark:border-white/10 bg-gray-100 dark:bg-white/5">
                <SafeImage
                  src={post.image}
                  fallbackSrc="/images/hero-banner-clean.jpg"
                  alt={post.title}
                  fill
                  priority
                  className="object-cover object-center"
                />
              </div>
            )}

            {/* Excerpt Callout, SEO Key Takeaways & Structured Body */}
            <BlogArticleBody
              excerpt={post.excerpt}
              takeaways={post.takeaways}
              content={post.content}
            />

            {/* Live Tracked Market & Industry News Wire Updates */}
            {Array.isArray(post.newsUpdates) && post.newsUpdates.length > 0 && (
              <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-500/20 bg-[#F8FAFC] dark:bg-white/[0.03] p-5 sm:p-6 space-y-3.5">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#059669] dark:text-emerald-400">
                  <Newspaper className="w-4 h-4" />
                  <span>Live Market &amp; Industry Wire Updates</span>
                </div>
                <div className="space-y-3">
                  {post.newsUpdates.map((item, idx) => (
                    <a
                      key={idx}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block p-3.5 rounded-xl bg-white dark:bg-[#041614] border border-gray-200/80 dark:border-white/10 hover:border-[#059669] transition-colors group"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-wider">
                            <span className="text-[#059669] dark:text-emerald-400">{item.source}</span>
                            {item.sentiment && (
                              <span
                                className={`px-2 py-0.5 rounded-full ${
                                  item.sentiment === 'positive'
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                    : item.sentiment === 'caution'
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                }`}
                              >
                                {item.sentiment}
                              </span>
                            )}
                          </div>
                          <p className="text-xs sm:text-sm font-bold text-[#041614] dark:text-white group-hover:text-[#059669] transition-colors">
                            {item.title}
                          </p>
                          {item.summary && (
                            <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2">
                              {item.summary}
                            </p>
                          )}
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-gray-400 group-hover:text-[#059669] shrink-0 mt-1" />
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Bottom Navigation & Share */}
            <div className="pt-10 mt-10 border-t border-gray-200 dark:border-white/10 flex flex-wrap justify-between items-center gap-4">
              <Link
                href="/blog"
                className="btn-ditya-orange text-xs py-2 px-4 font-semibold shadow-md cursor-pointer inline-flex items-center space-x-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Read More Articles</span>
              </Link>

              <button
                onClick={() => openModal(`Blog Consultation: ${post.title}`)}
                className="text-xs font-bold text-[#059669] hover:underline cursor-pointer"
              >
                Discuss This Topic With Our Advisors →
              </button>
            </div>
          </article>

          {/* Sidebar */}
          <aside className="lg:col-span-4 space-y-7">
            {/* 1. Recent Posts Widget */}
            <div className="bg-[#FBFBFB] dark:bg-[#061A17] rounded-2xl p-6 border border-gray-200/80 dark:border-white/10 shadow-sm space-y-4">
              <div className="flex items-center space-x-2 border-b border-gray-200/70 dark:border-white/10 pb-3">
                <Clock className="w-4 h-4 text-[#059669]" />
                <h3 className="text-sm font-extrabold text-[#041614] dark:text-white tracking-tight uppercase">
                  Recent Posts
                </h3>
              </div>

              <div className="space-y-4 pt-1">
                {recentPosts.map((r) => (
                  <div key={r.id} className="group flex items-start space-x-3">
                    <div className="w-2 h-2 rounded-full bg-[#059669] mt-2 shrink-0 group-hover:scale-125 transition-transform" />
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-[#041614] dark:text-gray-200 group-hover:text-[#059669] dark:group-hover:text-emerald-400 transition-colors leading-snug line-clamp-2">
                        <BlogLink href={`/blog/${r.slug}`}>{r.title}</BlogLink>
                      </h4>
                      <span className="text-[11px] text-gray-400 mt-1 block">{r.date}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 2. Have Any Question? Widget */}
            <div className="bg-gradient-to-br from-[#020D0C] via-[#041614] to-[#0D2622] rounded-2xl p-7 text-white shadow-xl relative overflow-hidden border border-white/10 space-y-4">
              <div className="absolute top-0 right-0 w-48 h-48 bg-[#059669]/20 rounded-full blur-3xl pointer-events-none" />

              <div className="relative z-10 space-y-4">
                <div className="inline-flex items-center space-x-1.5 bg-white/10 px-3 py-1 rounded-full border border-white/15">
                  <HelpCircle className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span className="text-[11px] font-bold text-[#10B981] uppercase tracking-wider">
                    Need Guidance?
                  </span>
                </div>

                <h3 className="text-lg font-extrabold text-white leading-tight">
                  Have Any Question?
                </h3>

                <p className="text-xs text-gray-300 leading-relaxed">
                  Do you have any burning queries that you can’t wait to get answers to?
                </p>

                {/* Direct Contacts */}
                <div className="space-y-2.5 pt-1">
                  <a
                    href="tel:+919351090301"
                    className="flex items-center space-x-3 p-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/10 transition-colors text-xs font-semibold text-white"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[#059669] flex items-center justify-center shrink-0">
                      <Phone className="w-4 h-4 text-white" />
                    </div>
                    <div>
                      <span className="text-[10px] text-emerald-300 block uppercase font-bold">India HQ</span>
                      <span>+91-93510 90301</span>
                    </div>
                  </a>

                  <a
                    href="tel:+995555433091"
                    className="flex items-center space-x-3 p-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/10 transition-colors text-xs font-semibold text-white"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[#059669] flex items-center justify-center shrink-0">
                      <Phone className="w-4 h-4 text-white" />
                    </div>
                    <div>
                      <span className="text-[10px] text-blue-300 block uppercase font-bold">Georgia Desk</span>
                      <span>+995 555433091</span>
                    </div>
                  </a>

                  <a
                    href="mailto:groupditya@gmail.com"
                    className="flex items-center space-x-3 p-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/10 transition-colors text-xs font-semibold text-white"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[#D4AF37] flex items-center justify-center shrink-0">
                      <Mail className="w-4 h-4 text-[#041614]" />
                    </div>
                    <span className="truncate">groupditya@gmail.com</span>
                  </a>
                </div>

                <button
                  onClick={() => openModal(`Blog Inquiry: ${post.title}`)}
                  className="w-full btn-ditya-orange text-xs py-2.5 font-bold shadow-lg hover:shadow-xl cursor-pointer text-center block mt-2"
                >
                  Free Consultation
                </button>
              </div>
            </div>

            {/* 3. Categories Widget */}
            <div className="bg-[#FBFBFB] dark:bg-[#061A17] rounded-2xl p-6 border border-gray-200/80 dark:border-white/10 shadow-sm space-y-4">
              <div className="flex items-center space-x-2 border-b border-gray-200/70 dark:border-white/10 pb-3">
                <Tag className="w-4 h-4 text-[#059669]" />
                <h3 className="text-sm font-extrabold text-[#041614] dark:text-white tracking-tight uppercase">
                  Categories
                </h3>
              </div>

              <div className="space-y-2 pt-1">
                {categories.map((c) => (
                  <Link
                    key={c.name}
                    href="/blog"
                    className="flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 hover:text-[#059669] dark:hover:text-emerald-400 transition-colors"
                  >
                    <span>{c.name}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-200/80 dark:bg-white/10 text-gray-600 dark:text-gray-300">
                      {c.count}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
