'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AdminHeader from '@/components/admin/AdminHeader';
import AIBlogEditModal from '@/components/admin/AIBlogEditModal';
import {
  Sparkles,
  Plus,
  Send,
  Image as ImageIcon,
  FileText,
  MessageSquare,
  Trash2,
  Settings,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Download,
  Edit3,
  Clock,
  Tag,
  History,
  X,
  Search,
  Maximize2,
  ChevronDown,
  ChevronUp,
  Wand2,
  PanelLeftOpen,
  Check,
  Upload,
} from 'lucide-react';
import type {
  ChatMessage,
  ChatSession,
  ChatSessionSummary,
  GeneratedBlogDraft,
  PublicAIConfig,
} from '@/lib/aiStorage';

type StudioMode = 'blog' | 'image' | 'chat';
type AspectRatio = '16:9' | '1:1' | '4:3' | '9:16';

const IMAGE_STYLES = [
  { id: 'Editorial luxury photography, dark emerald and warm gold accents, ultra-sharp, no text', label: 'Editorial Luxury' },
  { id: 'Photorealistic modern corporate photography, natural studio lighting, clean composition, no text', label: 'Photorealistic' },
  { id: 'Mystical Vedic cosmic artwork, sacred geometry, emerald and radiant gold glow, fine digital art, no text', label: 'Vedic & Cosmic' },
  { id: 'Minimalist modern 3D isometric executive illustration, deep emerald and gold palette, no text', label: '3D Minimalist' },
  { id: 'none', label: 'No Style Preset' },
];

const STARTER_PROMPTS: Array<{
  mode: StudioMode;
  badge: string;
  title: string;
  prompt: string;
}> = [
  {
    mode: 'blog',
    badge: 'Blog Article',
    title: 'Vedic Numerology & Wealth Decisions',
    prompt:
      'Write a comprehensive, SEO-friendly blog article on how Vedic Numerology and timeless wisdom align with modern wealth management and business decision-making for founders.',
  },
  {
    mode: 'blog',
    badge: 'Blog Article',
    title: 'Global Business Expansion Playbook',
    prompt:
      'Write an authoritative executive blog article on strategic cross-border expansion, high-trust networking through Global Business Network (GBN), and scaling mid-market enterprises.',
  },
  {
    mode: 'image',
    badge: 'AI Image',
    title: 'Executive Emerald & Gold Cover Art',
    prompt:
      'A serene luxury executive boardroom overlooking a modern glowing city skyline at golden hour, deep emerald marble table with subtle golden geometric accents, cinematic wide-angle editorial photography, no text',
  },
  {
    mode: 'chat',
    badge: 'Brainstorm',
    title: 'Plan This Month’s Blog Calendar',
    prompt:
      'Suggest 8 high-traffic blog topics across Ditya Astroverse, Business & Wealth, Vedic Mathematics, and Leadership that will attract high-intent consultation inquiries.',
  },
];

async function renderOptimizedDataUrl(sourceUrl: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new window.Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = sourceUrl;
  });

  const maxDim = 1280;
  let width = img.naturalWidth || 1280;
  let height = img.naturalHeight || 720;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');

  ctx.fillStyle = '#041614';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.86);
}

async function compressUploadedImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP, or GIF).');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image file is too large (max 10 MB).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    return await renderOptimizedDataUrl(objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Convert an authenticated `/api/admin/ai/image/...` URL into an optimized
 * self-contained JPEG data URL (max 1280px wide) so published blogs render
 * instantaneously for public visitors without auth issues or broken links.
 */
async function preparePublishableImage(imageUrl?: string): Promise<string> {
  if (!imageUrl || !imageUrl.trim()) {
    return '/images/hero-banner-clean.jpg';
  }
  const trimmed = imageUrl.trim();
  if (trimmed.startsWith('/images/') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (trimmed.startsWith('data:') && trimmed.length < 1_000_000) {
    return trimmed;
  }

  try {
    const res = await fetch(trimmed);
    if (!res.ok) return '/images/hero-banner-clean.jpg';
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);

    try {
      return await renderOptimizedDataUrl(objectUrl);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return '/images/hero-banner-clean.jpg';
  }
}

function formatRelativeTime(iso: string): string {
  try {
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export default function AdminAIStudioPage() {
  const router = useRouter();

  // Config & bootstrap state
  const [initializing, setInitializing] = useState(true);
  const [config, setConfig] = useState<PublicAIConfig | null>(null);

  // Chat history state
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  // Composer state
  const [mode, setMode] = useState<StudioMode>('blog');
  const [prompt, setPrompt] = useState('');
  const [autoGenerateCover, setAutoGenerateCover] = useState(true);
  const [pendingCoverDataUrl, setPendingCoverDataUrl] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [imageStyle, setImageStyle] = useState(IMAGE_STYLES[0].id);
  const [sending, setSending] = useState(false);
  const [sendingStage, setSendingStage] = useState('');

  // Per-message action states
  const [generatingCoverForMsgId, setGeneratingCoverForMsgId] = useState<string | null>(null);
  const [uploadingCoverForMsgId, setUploadingCoverForMsgId] = useState<string | null>(null);
  const [publishingMsgId, setPublishingMsgId] = useState<string | null>(null);
  const [deletingBlogMsgId, setDeletingBlogMsgId] = useState<string | null>(null);
  const [uploadTargetMsg, setUploadTargetMsg] = useState<{
    sessionId: string;
    messageId: string;
    draft: GeneratedBlogDraft;
  } | null>(null);
  const [expandedDraftIds, setExpandedDraftIds] = useState<Record<string, boolean>>({});
  const [editingTarget, setEditingTarget] = useState<{
    messageId: string;
    draft: GeneratedBlogDraft;
  } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    prompt?: string;
  } | null>(null);

  // Toast feedback
  const [toast, setToast] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingCoverInputRef = useRef<HTMLInputElement>(null);
  const draftCoverInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Initial load: check AI config (redirect to setup if not configured!) + load chat history
  useEffect(() => {
    let mounted = true;
    async function bootstrap() {
      try {
        const cfgRes = await fetch('/api/admin/ai/config', { cache: 'no-store' });
        const cfgJson = await cfgRes.json();

        if (!mounted) return;

        if (!cfgRes.ok || !cfgJson.success || !cfgJson.data?.configured) {
          router.replace('/admin/ai/setup');
          return;
        }

        setConfig(cfgJson.data as PublicAIConfig);

        const histRes = await fetch('/api/admin/ai/chats', { cache: 'no-store' });
        const histJson = await histRes.json();
        if (mounted && histRes.ok && histJson.success) {
          const list: ChatSessionSummary[] = histJson.data || [];
          setSessions(list);
          // Auto-open the most recent chat if one exists
          if (list.length > 0) {
            const firstRes = await fetch(`/api/admin/ai/chats/${list[0].id}`, {
              cache: 'no-store',
            });
            const firstJson = await firstRes.json();
            if (mounted && firstRes.ok && firstJson.success && firstJson.data) {
              setActiveSession(firstJson.data);
            }
          }
        }
      } catch {
        if (mounted) {
          showToast('error', 'Failed to initialize AI Studio. Please refresh.');
        }
      } finally {
        if (mounted) setInitializing(false);
      }
    }
    bootstrap();
    return () => {
      mounted = false;
    };
  }, [router, showToast]);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages?.length, sending]);

  const upsertSessionSummary = (summary: ChatSessionSummary) => {
    setSessions((prev) => {
      const rest = prev.filter((s) => s.id !== summary.id);
      return [summary, ...rest];
    });
  };

  const handleSelectSession = async (sessionId: string) => {
    if (activeSession?.id === sessionId) {
      setMobileHistoryOpen(false);
      return;
    }
    setLoadingSessionId(sessionId);
    try {
      const res = await fetch(`/api/admin/ai/chats/${sessionId}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setActiveSession(json.data);
        setMobileHistoryOpen(false);
      } else {
        showToast('error', json.message || 'Could not load chat session.');
      }
    } catch {
      showToast('error', 'Network error loading chat history.');
    } finally {
      setLoadingSessionId(null);
    }
  };

  const handleNewChat = () => {
    setActiveSession(null);
    setPrompt('');
    setMobileHistoryOpen(false);
    textareaRef.current?.focus();
  };

  const handleDeleteSession = async (
    e: React.MouseEvent,
    sessionId: string
  ) => {
    e.stopPropagation();
    if (!confirm('Delete this chat session and its generated history?')) return;
    try {
      const res = await fetch(`/api/admin/ai/chats/${sessionId}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setSessions((prev) => prev.filter((s) => s.id !== sessionId));
        if (activeSession?.id === sessionId) {
          setActiveSession(null);
        }
        showToast('success', 'Chat session deleted.');
      } else {
        showToast('error', 'Failed to delete chat session.');
      }
    } catch {
      showToast('error', 'Network error deleting chat session.');
    }
  };

  const handleGenerateCoverForBlog = async (
    sessionId: string,
    messageId: string,
    blogDraft: GeneratedBlogDraft
  ) => {
    setGeneratingCoverForMsgId(messageId);
    try {
      const imgPrompt =
        blogDraft.imagePrompt ||
        `Cinematic 16:9 luxury editorial cover image for an article titled "${blogDraft.title}", emerald and gold accents, photorealistic, no text, no logos`;

      const res = await fetch('/api/admin/ai/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          attachToMessageId: messageId,
          prompt: imgPrompt,
          aspectRatio: '16:9',
          style: IMAGE_STYLES[0].id,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        const updatedSession: ChatSession = json.data.session;
        setActiveSession(updatedSession);
        if (json.data.summary) upsertSessionSummary(json.data.summary);

        // If already published live, sync the new cover image to the live Blog post immediately
        if (blogDraft.publishedBlogId) {
          const updatedMsg = updatedSession.messages?.find((m) => m.id === messageId);
          if (updatedMsg?.blogDraft?.imageUrl) {
            const publishable = await preparePublishableImage(updatedMsg.blogDraft.imageUrl);
            await syncLivePublishedBlog({ ...updatedMsg.blogDraft, imageUrl: publishable });
          }
        }

        showToast('success', 'AI cover image generated and attached to your blog draft!');
      } else {
        if (json.needsSetup) {
          router.push('/admin/ai/setup');
          return;
        }
        showToast('error', json.message || 'Image generation failed.');
      }
    } catch {
      showToast('error', 'Network error while generating cover image.');
    } finally {
      setGeneratingCoverForMsgId(null);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || sending) return;

    setSending(true);
    setPrompt('');

    try {
      if (mode === 'image') {
        setSendingStage('Generating AI image artwork...');
        const res = await fetch('/api/admin/ai/generate-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: activeSession?.id || undefined,
            prompt: cleanPrompt,
            aspectRatio,
            style: imageStyle,
          }),
        });
        const json = await res.json();
        if (res.ok && json.success && json.data) {
          setActiveSession(json.data.session);
          if (json.data.summary) upsertSessionSummary(json.data.summary);
          showToast('success', `Image created with ${json.data.usedModel}!`);
        } else {
          if (json.needsSetup) {
            router.push('/admin/ai/setup');
            return;
          }
          setPrompt(cleanPrompt);
          showToast('error', json.message || 'Image generation failed.');
        }
      } else {
        setSendingStage(
          mode === 'blog'
            ? 'Crafting your SEO blog article...'
            : 'Thinking...'
        );
        const res = await fetch('/api/admin/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: activeSession?.id || undefined,
            mode,
            prompt: cleanPrompt,
          }),
        });
        const json = await res.json();

        if (res.ok && json.success && json.data) {
          const updatedSession: ChatSession = json.data.session;
          const assistantMsg: ChatMessage = json.data.assistantMessage;
          setActiveSession(updatedSession);
          if (json.data.summary) upsertSessionSummary(json.data.summary);
          if (json.data.usedModel) {
            setConfig((prev) =>
              prev && prev.textModel !== json.data.usedModel
                ? { ...prev, textModel: json.data.usedModel }
                : prev
            );
          }

          if (mode === 'blog' && assistantMsg?.blogDraft) {
            if (pendingCoverDataUrl) {
              setSendingStage('Blog ready! Attaching your uploaded cover image...');
              await persistDraftPatch(
                updatedSession.id,
                assistantMsg.id,
                { ...assistantMsg.blogDraft, imageUrl: pendingCoverDataUrl },
                false
              );
              setPendingCoverDataUrl(null);
              showToast('success', 'Blog generated with your uploaded cover image!');
            } else if (autoGenerateCover && !assistantMsg.blogDraft.imageUrl) {
              setSendingStage('Blog ready! Generating matching AI cover image...');
              await handleGenerateCoverForBlog(
                updatedSession.id,
                assistantMsg.id,
                assistantMsg.blogDraft
              );
            }
          }
        } else {
          if (json.needsSetup) {
            router.push('/admin/ai/setup');
            return;
          }
          setPrompt(cleanPrompt);
          showToast('error', json.message || 'AI request failed.');
        }
      }
    } catch {
      setPrompt(cleanPrompt);
      showToast('error', 'Network error communicating with AI Studio.');
    } finally {
      setSending(false);
      setSendingStage('');
    }
  };

  const syncLivePublishedBlog = async (draft: GeneratedBlogDraft): Promise<boolean> => {
    if (!draft.publishedBlogId) return false;
    const publishableImage = await preparePublishableImage(draft.imageUrl);
    const res = await fetch('/api/admin/blogs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: draft.publishedBlogId,
        title: draft.title,
        slug: draft.publishedSlug || draft.slug,
        excerpt: draft.excerpt,
        content: draft.content,
        category: draft.category,
        readTime: draft.readTime,
        authorName: draft.authorName,
        image: publishableImage,
      }),
    });
    return res.ok;
  };

  const persistDraftPatch = async (
    sessionId: string,
    messageId: string,
    updatedDraft: GeneratedBlogDraft,
    syncLive: boolean
  ): Promise<{ ok: boolean; syncedLive: boolean; message?: string }> => {
    const patchRes = await fetch(`/api/admin/ai/chats/${sessionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messageId,
        blogDraftPatch: updatedDraft,
      }),
    });
    const patchJson = await patchRes.json().catch(() => null);
    if (!patchRes.ok || !patchJson?.success || !patchJson?.data?.session) {
      return {
        ok: false,
        syncedLive: false,
        message: patchJson?.message || 'Failed to save draft changes.',
      };
    }

    setActiveSession(patchJson.data.session);
    if (patchJson.data.summary) upsertSessionSummary(patchJson.data.summary);

    let syncedLive = false;
    if (syncLive && updatedDraft.publishedBlogId) {
      syncedLive = await syncLivePublishedBlog(updatedDraft);
    }
    return { ok: true, syncedLive };
  };

  const handlePendingCoverSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (pendingCoverInputRef.current) pendingCoverInputRef.current.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressUploadedImage(file);
      setPendingCoverDataUrl(dataUrl);
      setAutoGenerateCover(false);
      showToast('success', `Custom cover "${file.name}" ready for your next blog!`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to process image file.');
    }
  };

  const triggerUploadCoverForDraft = (
    sessionId: string,
    messageId: string,
    draft: GeneratedBlogDraft
  ) => {
    setUploadTargetMsg({ sessionId, messageId, draft });
    draftCoverInputRef.current?.click();
  };

  const handleDraftCoverFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (draftCoverInputRef.current) draftCoverInputRef.current.value = '';
    const target = uploadTargetMsg;
    setUploadTargetMsg(null);
    if (!file || !target) return;

    setUploadingCoverForMsgId(target.messageId);
    try {
      const optimizedDataUrl = await compressUploadedImage(file);
      const updatedDraft: GeneratedBlogDraft = {
        ...target.draft,
        imageUrl: optimizedDataUrl,
      };
      const result = await persistDraftPatch(target.sessionId, target.messageId, updatedDraft, true);
      if (!result.ok) {
        showToast('error', result.message || 'Failed to save uploaded cover image.');
        return;
      }

      showToast(
        'success',
        result.syncedLive
          ? `Uploaded cover image and updated live article /blog/${updatedDraft.publishedSlug || updatedDraft.slug}!`
          : 'Custom cover image uploaded and attached to your draft!'
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to upload cover image.');
    } finally {
      setUploadingCoverForMsgId(null);
    }
  };

  const handleSaveDraftUpdate = async (
    messageId: string,
    updatedDraft: GeneratedBlogDraft
  ) => {
    if (!activeSession) return;
    try {
      const result = await persistDraftPatch(activeSession.id, messageId, updatedDraft, true);
      if (result.ok) {
        showToast(
          'success',
          result.syncedLive
            ? 'Draft saved and synced to live Blog page.'
            : 'Blog draft updated in chat history.'
        );
      } else {
        showToast('error', result.message || 'Failed to update draft.');
      }
    } catch {
      showToast('error', 'Network error saving draft changes.');
    }
  };

  const handleAttachImageToLatestBlog = async (imageUrl: string) => {
    if (!activeSession) return;
    // Locate most recent message containing a blogDraft
    let targetMsg: ChatMessage | undefined;
    for (let i = activeSession.messages.length - 1; i >= 0; i--) {
      if (activeSession.messages[i].blogDraft) {
        targetMsg = activeSession.messages[i];
        break;
      }
    }
    if (!targetMsg || !targetMsg.blogDraft) {
      showToast('error', 'No blog draft found in this chat yet. Generate a blog first!');
      return;
    }
    await handleSaveDraftUpdate(targetMsg.id, {
      ...targetMsg.blogDraft,
      imageUrl,
    });
    showToast('success', `Attached image as cover for "${targetMsg.blogDraft.title}"!`);
  };

  const handlePublishBlog = async (
    messageId: string,
    draft: GeneratedBlogDraft
  ) => {
    setPublishingMsgId(messageId);
    try {
      // Compress & convert authenticated AI image into a crisp public-ready JPEG data URL
      const publishableImage = await preparePublishableImage(draft.imageUrl);

      if (draft.publishedBlogId) {
        const res = await fetch('/api/admin/blogs', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: draft.publishedBlogId,
            title: draft.title,
            slug: draft.slug,
            excerpt: draft.excerpt,
            content: draft.content,
            category: draft.category,
            readTime: draft.readTime,
            authorName: draft.authorName,
            image: publishableImage,
          }),
        });
        const json = await res.json();
        if (res.ok && json.success && json.data) {
          const updatedSlug = json.data.slug || draft.slug;
          if (activeSession) {
            await persistDraftPatch(
              activeSession.id,
              messageId,
              {
                ...draft,
                slug: updatedSlug,
                publishedSlug: updatedSlug,
                imageUrl: publishableImage,
              },
              false
            );
          }
          showToast('success', `Updated live article /blog/${updatedSlug}!`);
        } else {
          showToast('error', json.message || 'Failed to update live article.');
        }
        return;
      }

      let slugToTry = draft.slug || `ditya-blog-${Date.now()}`;

      const attemptPublish = async (slugCandidate: string) =>
        fetch('/api/admin/blogs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: draft.title,
            slug: slugCandidate,
            excerpt: draft.excerpt,
            content: draft.content,
            category: draft.category,
            readTime: draft.readTime,
            authorName: draft.authorName,
            image: publishableImage,
          }),
        });

      let res = await attemptPublish(slugToTry);
      let json = await res.json();

      // If slug already exists, automatically append a short unique suffix and retry once
      if (!res.ok && String(json.message || '').toLowerCase().includes('slug already exists')) {
        slugToTry = `${slugToTry}-${String(Date.now()).slice(-4)}`;
        res = await attemptPublish(slugToTry);
        json = await res.json();
      }

      if (res.ok && json.success && json.data) {
        const publishedSlug = json.data.slug || slugToTry;
        const publishedBlogId = json.data.id || '';

        if (activeSession) {
          await handleSaveDraftUpdate(messageId, {
            ...draft,
            slug: publishedSlug,
            publishedSlug,
            publishedBlogId,
            publishedAt: new Date().toISOString(),
          });
        }

        showToast(
          'success',
          `Published live to /blog/${publishedSlug}!`
        );
      } else {
        showToast('error', json.message || 'Failed to publish blog article.');
      }
    } catch {
      showToast('error', 'Network error while publishing blog article.');
    } finally {
      setPublishingMsgId(null);
    }
  };

  const handleDeleteGeneratedBlog = async (
    messageId: string,
    draft: GeneratedBlogDraft
  ): Promise<boolean> => {
    const isLive = Boolean(draft.publishedBlogId || draft.publishedSlug);
    const confirmMsg = isLive
      ? `Permanently delete "${draft.title}" from the live website Blog page and remove it from this studio session?`
      : `Delete this generated blog draft "${draft.title}"?`;

    if (!confirm(confirmMsg)) return false;

    setDeletingBlogMsgId(messageId);
    try {
      if (isLive) {
        const delRes = await fetch('/api/admin/blogs', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: draft.publishedBlogId || undefined,
            slug: draft.publishedSlug || draft.slug || undefined,
          }),
        });
        const delJson = await delRes.json().catch(() => null);
        if (!delRes.ok || !delJson?.success) {
          showToast('error', delJson?.message || 'Failed to delete published blog article.');
          return false;
        }
      }

      if (activeSession) {
        const patchRes = await fetch(`/api/admin/ai/chats/${activeSession.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messageId,
            removeBlogDraft: true,
          }),
        });
        const patchJson = await patchRes.json().catch(() => null);
        if (patchRes.ok && patchJson?.success && patchJson?.data?.session) {
          setActiveSession(patchJson.data.session);
          if (patchJson.data.summary) upsertSessionSummary(patchJson.data.summary);
        } else {
          setActiveSession((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    m.id === messageId
                      ? {
                          ...m,
                          blogDraft: undefined,
                          text: `Deleted generated article "${draft.title}".`,
                        }
                      : m
                  ),
                }
              : null
          );
        }
      }

      showToast(
        'success',
        isLive
          ? `Deleted "${draft.title}" from live website and AI Studio.`
          : `Deleted generated blog draft "${draft.title}".`
      );
      return true;
    } catch {
      showToast('error', 'Network error while deleting blog article.');
      return false;
    } finally {
      setDeletingBlogMsgId(null);
    }
  };

  const handleDownloadImage = (imageUrl: string, title = 'ditya-ai-image') => {
    const a = document.createElement('a');
    a.href = imageUrl;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const hasBlogDraftInSession = Boolean(
    activeSession?.messages?.some((m) => Boolean(m.blogDraft))
  );

  const latestBlogMessage = React.useMemo(() => {
    const msgs = activeSession?.messages || [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].blogDraft) return msgs[i];
    }
    return null;
  }, [activeSession]);

  const filteredSessions = sessions.filter((s) => {
    if (!historySearch.trim()) return true;
    const q = historySearch.toLowerCase();
    return (
      s.title.toLowerCase().includes(q) || s.preview.toLowerCase().includes(q)
    );
  });

  if (initializing) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#030F0E]">
        <AdminHeader />
        <div className="flex flex-col items-center justify-center py-36 space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#059669] dark:text-emerald-400" />
          </div>
          <p className="text-sm font-semibold text-gray-600 dark:text-gray-300">
            Loading Ditya AI Studio...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#030F0E] transition-colors">
      <AdminHeader />

      {/* Studio Top Sub-Bar */}
      <div className="bg-white dark:bg-[#051513] border-b border-gray-200 dark:border-white/10 px-4 sm:px-6 py-2.5">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-gray-200 dark:border-white/15 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/10 cursor-pointer"
              title="Open Chat History"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>

            <div className="flex items-center space-x-2">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#059669] to-[#047857] text-white flex items-center justify-center shadow-sm">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-sm font-extrabold text-[#041614] dark:text-white leading-tight">
                  Ditya AI Studio
                </h1>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  Autonomous Blog Generator, AI Image Creator & Chat History
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {config && (
              <div className="hidden md:flex items-center space-x-2 px-3 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/80 dark:border-emerald-500/30 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                <span className="w-2 h-2 rounded-full bg-[#059669] animate-pulse" />
                <span className="uppercase font-extrabold">{config.provider}</span>
                <span className="opacity-50">•</span>
                <span className="font-mono truncate max-w-[160px]">{config.textModel}</span>
              </div>
            )}

            <Link
              href="/admin/blogs"
              className="px-3 py-1.5 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-[#061A17] hover:border-[#059669] text-xs font-bold text-gray-700 dark:text-gray-200 inline-flex items-center space-x-1.5 transition-colors"
            >
              <FileText className="w-3.5 h-3.5 text-[#059669]" />
              <span>Blog CMS</span>
            </Link>

            <Link
              href="/admin/ai/setup"
              className="px-3 py-1.5 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-[#061A17] hover:border-[#059669] text-xs font-bold text-gray-700 dark:text-gray-200 inline-flex items-center space-x-1.5 transition-colors"
            >
              <Settings className="w-3.5 h-3.5 text-[#059669]" />
              <span>API Key & Models</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md animate-in fade-in slide-in-from-bottom-3 duration-200">
          <div
            className={`px-4 py-3 rounded-xl shadow-xl border text-xs font-semibold flex items-center space-x-2.5 ${
              toast.type === 'success'
                ? 'bg-[#041614] text-emerald-300 border-emerald-500/40'
                : 'bg-red-950 text-red-200 border-red-500/40'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <span>{toast.text}</span>
            <button
              onClick={() => setToast(null)}
              className="ml-2 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto flex overflow-hidden relative">
        {/* Mobile Backdrop for History Drawer */}
        {mobileHistoryOpen && (
          <div
            onClick={() => setMobileHistoryOpen(false)}
            className="fixed inset-0 bg-black/60 z-30 lg:hidden"
          />
        )}

        {/* LEFT SIDEBAR: PERSISTENT CHAT HISTORY */}
        <aside
          className={`${
            mobileHistoryOpen ? 'translate-x-0' : '-translate-x-full'
          } lg:translate-x-0 fixed lg:static inset-y-0 left-0 z-40 w-72 sm:w-80 bg-white dark:bg-[#051513] border-r border-gray-200 dark:border-white/10 flex flex-col transition-transform duration-200 lg:h-[calc(100vh-128px)]`}
        >
          <div className="p-4 border-b border-gray-100 dark:border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <History className="w-4 h-4 text-[#059669]" />
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#041614] dark:text-white">
                  Chat History ({sessions.length})
                </span>
              </div>
              <button
                onClick={() => setMobileHistoryOpen(false)}
                className="lg:hidden text-gray-400 hover:text-gray-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleNewChat}
              className="w-full py-2.5 px-3.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold flex items-center justify-center space-x-2 shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New AI Session</span>
            </button>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search past chats..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-gray-50 dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-200 dark:border-white/10 rounded-lg focus:outline-none focus:border-[#059669]"
              />
            </div>
          </div>

          {/* Sessions List */}
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
            {filteredSessions.length === 0 ? (
              <div className="text-center py-12 px-4 space-y-2">
                <MessageSquare className="w-7 h-7 text-gray-300 dark:text-gray-600 mx-auto" />
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                  {historySearch ? 'No matching chats' : 'No chat history yet'}
                </p>
                <p className="text-[11px] text-gray-400 dark:text-gray-500">
                  Start generating a blog or AI image and your conversation will automatically save here.
                </p>
              </div>
            ) : (
              filteredSessions.map((item) => {
                const isActive = activeSession?.id === item.id;
                const isLoading = loadingSessionId === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => handleSelectSession(item.id)}
                    className={`group p-3 rounded-xl border transition-all cursor-pointer relative ${
                      isActive
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-500/40 shadow-xs'
                        : 'bg-transparent border-transparent hover:bg-gray-50 dark:hover:bg-white/5 hover:border-gray-200 dark:hover:border-white/10'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-bold text-[#041614] dark:text-white line-clamp-1 pr-5">
                        {item.title}
                      </h3>
                      {isLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#059669] shrink-0" />
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => handleDeleteSession(e, item.id)}
                          className="opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-500 p-0.5 transition-opacity cursor-pointer absolute top-2.5 right-2.5"
                          title="Delete session"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <p className="text-[11px] text-gray-500 dark:text-gray-400 line-clamp-1 mt-0.5">
                      {item.preview}
                    </p>

                    <div className="flex items-center justify-between mt-2">
                      <div className="flex items-center space-x-1.5">
                        {item.hasBlog && (
                          <span className="inline-flex items-center space-x-0.5 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/20 text-[#059669] dark:text-emerald-300 text-[9px] font-extrabold uppercase">
                            <FileText className="w-2.5 h-2.5" />
                            <span>Blog</span>
                          </span>
                        )}
                        {item.hasImage && (
                          <span className="inline-flex items-center space-x-0.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[9px] font-extrabold uppercase">
                            <ImageIcon className="w-2.5 h-2.5" />
                            <span>Image</span>
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-gray-400">
                        {formatRelativeTime(item.updatedAt)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* RIGHT MAIN WORKSPACE: STREAM + COMPOSER */}
        <main className="flex-1 flex flex-col min-w-0 h-[calc(100vh-128px)]">
          {/* Messages Scroll Area */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 space-y-6">
            {!activeSession || activeSession.messages.length === 0 ? (
              /* Empty State with Starter Prompts */
              <div className="max-w-3xl mx-auto pt-4 sm:pt-8 space-y-6">
                <div className="text-center space-y-2">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#059669] to-[#041614] text-white flex items-center justify-center mx-auto shadow-lg shadow-emerald-600/20">
                    <Sparkles className="w-7 h-7" />
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-[#041614] dark:text-white tracking-tight">
                    What would you like to create today?
                  </h2>
                  <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 max-w-xl mx-auto">
                    Generate SEO-ready blog articles, create custom cover artwork with AI, iterate in conversation, and publish directly to your public Blog page.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {STARTER_PROMPTS.map((starter, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setMode(starter.mode);
                        setPrompt(starter.prompt);
                        textareaRef.current?.focus();
                      }}
                      className="p-4 rounded-2xl bg-white dark:bg-[#061A17] border border-gray-200/80 dark:border-white/10 hover:border-[#059669] dark:hover:border-emerald-500/60 text-left transition-all shadow-xs hover:shadow-md cursor-pointer group"
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span
                          className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                            starter.mode === 'blog'
                              ? 'bg-emerald-50 dark:bg-emerald-500/20 text-[#059669] dark:text-emerald-300'
                              : starter.mode === 'image'
                              ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
                              : 'bg-blue-50 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          {starter.badge}
                        </span>
                        <Wand2 className="w-3.5 h-3.5 text-gray-400 group-hover:text-[#059669] transition-colors" />
                      </div>
                      <h3 className="text-xs sm:text-sm font-bold text-[#041614] dark:text-white mb-1">
                        {starter.title}
                      </h3>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 line-clamp-2 leading-relaxed">
                        {starter.prompt}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              /* Active Conversation Stream */
              <div className="max-w-4xl mx-auto space-y-6">
                {activeSession.messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const isExpanded = Boolean(expandedDraftIds[msg.id]);

                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`${
                          isUser
                            ? 'max-w-[85%] sm:max-w-[75%] bg-[#041614] dark:bg-[#059669] text-white rounded-2xl rounded-tr-sm px-4 py-3 shadow-sm'
                            : 'w-full max-w-3xl space-y-3'
                        }`}
                      >
                        {/* User Bubble */}
                        {isUser ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center space-x-2 text-[10px] font-bold uppercase tracking-wider opacity-75">
                              <span>
                                {msg.mode === 'image'
                                  ? '🎨 Image Prompt'
                                  : msg.mode === 'blog'
                                  ? '📝 Blog Request'
                                  : '💬 Message'}
                              </span>
                              {msg.aspectRatio && <span>• {msg.aspectRatio}</span>}
                            </div>
                            <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap">
                              {msg.text}
                            </p>
                          </div>
                        ) : (
                          /* Assistant Message Wrapper */
                          <div className="space-y-3">
                            {/* Assistant Text Bubble */}
                            {msg.text && (
                              <div className="bg-white dark:bg-[#061A17] border border-gray-200/80 dark:border-white/10 rounded-2xl rounded-tl-sm px-5 py-4 shadow-xs">
                                <div className="flex items-center space-x-2 mb-2">
                                  <div className="w-5 h-5 rounded-md bg-emerald-100 dark:bg-emerald-500/20 text-[#059669] dark:text-emerald-400 flex items-center justify-center">
                                    <Sparkles className="w-3 h-3" />
                                  </div>
                                  <span className="text-[11px] font-extrabold text-[#041614] dark:text-white uppercase tracking-wider">
                                    Ditya AI Studio
                                  </span>
                                  <span className="text-[10px] text-gray-400">
                                    • {formatRelativeTime(msg.createdAt)}
                                  </span>
                                </div>
                                <div className="text-xs sm:text-sm text-gray-700 dark:text-gray-200 leading-relaxed whitespace-pre-wrap">
                                  {msg.text}
                                </div>
                              </div>
                            )}

                            {/* GENERATED BLOG PREVIEW & PUBLISHER CARD */}
                            {msg.blogDraft && (
                              <div className="bg-white dark:bg-[#061A17] rounded-2xl border-2 border-emerald-500/30 dark:border-emerald-500/30 shadow-lg overflow-hidden">
                                {/* Cover Image Area */}
                                <div className="relative w-full h-52 sm:h-64 bg-gradient-to-br from-[#041614] via-[#062420] to-[#0D2622] flex items-center justify-center overflow-hidden">
                                  {msg.blogDraft.imageUrl ? (
                                    <>
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={msg.blogDraft.imageUrl}
                                        alt={msg.blogDraft.title}
                                        onClick={() =>
                                          setLightboxImage({
                                            url: msg.blogDraft?.imageUrl || '',
                                            prompt: msg.blogDraft?.imagePrompt,
                                          })
                                        }
                                        className="w-full h-full object-cover cursor-zoom-in"
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLightboxImage({
                                            url: msg.blogDraft?.imageUrl || '',
                                            prompt: msg.blogDraft?.imagePrompt,
                                          })
                                        }
                                        className="absolute bottom-3 right-3 p-2 rounded-lg bg-black/60 hover:bg-black/80 text-white cursor-pointer"
                                        title="View full image"
                                      >
                                        <Maximize2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  ) : (
                                    <div className="text-center p-6 space-y-2.5">
                                      <ImageIcon className="w-9 h-9 text-emerald-400/60 mx-auto" />
                                      <p className="text-xs font-semibold text-gray-300">
                                        No cover image attached yet
                                      </p>
                                      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                                        <button
                                          type="button"
                                          disabled={generatingCoverForMsgId === msg.id || uploadingCoverForMsgId === msg.id}
                                          onClick={() =>
                                            activeSession &&
                                            msg.blogDraft &&
                                            handleGenerateCoverForBlog(
                                              activeSession.id,
                                              msg.id,
                                              msg.blogDraft
                                            )
                                          }
                                          className="px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold inline-flex items-center space-x-1.5 shadow-md cursor-pointer disabled:opacity-50"
                                        >
                                          {generatingCoverForMsgId === msg.id ? (
                                            <>
                                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                              <span>Generating Cover Image...</span>
                                            </>
                                          ) : (
                                            <>
                                              <Sparkles className="w-3.5 h-3.5" />
                                              <span>Generate Matching AI Cover Image</span>
                                            </>
                                          )}
                                        </button>

                                        <button
                                          type="button"
                                          disabled={uploadingCoverForMsgId === msg.id || generatingCoverForMsgId === msg.id}
                                          onClick={() =>
                                            activeSession &&
                                            msg.blogDraft &&
                                            triggerUploadCoverForDraft(
                                              activeSession.id,
                                              msg.id,
                                              msg.blogDraft
                                            )
                                          }
                                          className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold inline-flex items-center space-x-1.5 shadow-md cursor-pointer disabled:opacity-50"
                                        >
                                          {uploadingCoverForMsgId === msg.id ? (
                                            <>
                                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                              <span>Uploading Image...</span>
                                            </>
                                          ) : (
                                            <>
                                              <Upload className="w-3.5 h-3.5" />
                                              <span>Upload Custom Image</span>
                                            </>
                                          )}
                                        </button>
                                      </div>
                                    </div>
                                  )}

                                  {/* Category & Published Badges */}
                                  <div className="absolute top-3.5 left-3.5 flex flex-wrap gap-2">
                                    <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#059669] text-white shadow-md inline-flex items-center space-x-1">
                                      <Tag className="w-2.5 h-2.5" />
                                      <span>{msg.blogDraft.category}</span>
                                    </span>
                                    {msg.blogDraft.publishedSlug && (
                                      <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-950/90 text-emerald-300 border border-emerald-400/40 shadow-md inline-flex items-center space-x-1">
                                        <Check className="w-3 h-3" />
                                        <span>Published Live</span>
                                      </span>
                                    )}
                                  </div>

                                  {/* Quick Top-Right Delete Blog Action */}
                                  <button
                                    type="button"
                                    disabled={deletingBlogMsgId === msg.id}
                                    onClick={() =>
                                      msg.blogDraft &&
                                      handleDeleteGeneratedBlog(msg.id, msg.blogDraft)
                                    }
                                    className="absolute top-3.5 right-3.5 px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-red-600/90 hover:bg-red-700 text-white shadow-md inline-flex items-center space-x-1 cursor-pointer disabled:opacity-50 transition-colors"
                                    title="Delete this generated blog"
                                  >
                                    {deletingBlogMsgId === msg.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Trash2 className="w-3 h-3" />
                                    )}
                                    <span>Delete Blog</span>
                                  </button>
                                </div>

                                {/* Draft Body Preview */}
                                <div className="p-5 sm:p-6 space-y-4">
                                  <div>
                                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-500 dark:text-gray-400 mb-1.5">
                                      <span className="inline-flex items-center space-x-1">
                                        <Clock className="w-3 h-3 text-[#059669]" />
                                        <span>{msg.blogDraft.readTime}</span>
                                      </span>
                                      <span>•</span>
                                      <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                                        /blog/{msg.blogDraft.slug}
                                      </span>
                                    </div>
                                    <h3 className="text-lg sm:text-xl font-extrabold text-[#041614] dark:text-white leading-snug">
                                      {msg.blogDraft.title}
                                    </h3>
                                  </div>

                                  {msg.blogDraft.excerpt && (
                                    <p className="text-xs sm:text-sm font-medium text-[#041614] dark:text-gray-100 bg-emerald-50/70 dark:bg-emerald-950/40 p-3.5 rounded-xl border-l-4 border-[#059669]">
                                      {msg.blogDraft.excerpt}
                                    </p>
                                  )}

                                  {/* Collapsible Article Body */}
                                  <div className="space-y-2">
                                    <div
                                      className={`text-xs sm:text-sm text-gray-600 dark:text-gray-300 leading-relaxed whitespace-pre-line ${
                                        isExpanded ? '' : 'line-clamp-6'
                                      }`}
                                    >
                                      {msg.blogDraft.content}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedDraftIds((prev) => ({
                                          ...prev,
                                          [msg.id]: !prev[msg.id],
                                        }))
                                      }
                                      className="text-xs font-bold text-[#059669] dark:text-emerald-400 hover:underline inline-flex items-center space-x-1 cursor-pointer"
                                    >
                                      {isExpanded ? (
                                        <>
                                          <ChevronUp className="w-3.5 h-3.5" />
                                          <span>Collapse Full Article</span>
                                        </>
                                      ) : (
                                        <>
                                          <ChevronDown className="w-3.5 h-3.5" />
                                          <span>Read Full Generated Article</span>
                                        </>
                                      )}
                                    </button>
                                  </div>

                                  {/* Action Bar */}
                                  <div className="pt-4 border-t border-gray-100 dark:border-white/10 flex flex-wrap items-center justify-between gap-2.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={generatingCoverForMsgId === msg.id || uploadingCoverForMsgId === msg.id}
                                        onClick={() =>
                                          activeSession &&
                                          msg.blogDraft &&
                                          handleGenerateCoverForBlog(
                                            activeSession.id,
                                            msg.id,
                                            msg.blogDraft
                                          )
                                        }
                                        className="px-3 py-2 rounded-xl border border-gray-200 dark:border-white/15 bg-gray-50 dark:bg-[#030F0E] hover:border-[#059669] text-xs font-bold text-gray-700 dark:text-gray-200 inline-flex items-center space-x-1.5 transition-colors cursor-pointer disabled:opacity-50"
                                      >
                                        {generatingCoverForMsgId === msg.id ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#059669]" />
                                        ) : (
                                          <ImageIcon className="w-3.5 h-3.5 text-[#059669]" />
                                        )}
                                        <span>
                                          {msg.blogDraft.imageUrl
                                            ? 'Regenerate AI Cover'
                                            : 'Generate AI Cover'}
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        disabled={uploadingCoverForMsgId === msg.id || generatingCoverForMsgId === msg.id}
                                        onClick={() =>
                                          activeSession &&
                                          msg.blogDraft &&
                                          triggerUploadCoverForDraft(
                                            activeSession.id,
                                            msg.id,
                                            msg.blogDraft
                                          )
                                        }
                                        className="px-3 py-2 rounded-xl border border-gray-200 dark:border-white/15 bg-gray-50 dark:bg-[#030F0E] hover:border-[#059669] text-xs font-bold text-gray-700 dark:text-gray-200 inline-flex items-center space-x-1.5 transition-colors cursor-pointer disabled:opacity-50"
                                      >
                                        {uploadingCoverForMsgId === msg.id ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#059669]" />
                                        ) : (
                                          <Upload className="w-3.5 h-3.5 text-[#059669]" />
                                        )}
                                        <span>
                                          {msg.blogDraft.imageUrl
                                            ? 'Upload New Image'
                                            : 'Upload Image'}
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          msg.blogDraft &&
                                          setEditingTarget({
                                            messageId: msg.id,
                                            draft: msg.blogDraft,
                                          })
                                        }
                                        className="px-3 py-2 rounded-xl border border-gray-200 dark:border-white/15 bg-gray-50 dark:bg-[#030F0E] hover:border-[#059669] text-xs font-bold text-gray-700 dark:text-gray-200 inline-flex items-center space-x-1.5 transition-colors cursor-pointer"
                                      >
                                        <Edit3 className="w-3.5 h-3.5 text-[#059669]" />
                                        <span>Edit Draft</span>
                                      </button>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={deletingBlogMsgId === msg.id || publishingMsgId === msg.id}
                                        onClick={() =>
                                          msg.blogDraft &&
                                          handleDeleteGeneratedBlog(msg.id, msg.blogDraft)
                                        }
                                        className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-500/15 hover:bg-red-600 text-red-600 dark:text-red-400 hover:text-white border border-red-200 dark:border-red-500/30 text-xs font-bold inline-flex items-center space-x-1.5 transition-colors cursor-pointer disabled:opacity-50"
                                      >
                                        {deletingBlogMsgId === msg.id ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Trash2 className="w-3.5 h-3.5" />
                                        )}
                                        <span>Delete Blog</span>
                                      </button>

                                      {msg.blogDraft.publishedSlug ? (
                                        <Link
                                          href={`/blog/${msg.blogDraft.publishedSlug}`}
                                          target="_blank"
                                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center space-x-1.5 shadow-md transition-colors"
                                        >
                                          <span>View Live Blog</span>
                                          <ExternalLink className="w-3.5 h-3.5" />
                                        </Link>
                                      ) : (
                                        <button
                                          type="button"
                                          disabled={publishingMsgId === msg.id}
                                          onClick={() =>
                                            msg.blogDraft &&
                                            handlePublishBlog(msg.id, msg.blogDraft)
                                          }
                                          className="px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold inline-flex items-center space-x-1.5 shadow-md shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-50"
                                        >
                                          {publishingMsgId === msg.id ? (
                                            <>
                                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                              <span>Publishing...</span>
                                            </>
                                          ) : (
                                            <>
                                              <Send className="w-3.5 h-3.5" />
                                              <span>Publish to Blog Page</span>
                                            </>
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* STANDALONE GENERATED IMAGE CARD */}
                            {msg.imageUrl && (
                              <div className="bg-white dark:bg-[#061A17] rounded-2xl border border-gray-200/80 dark:border-white/10 shadow-md overflow-hidden max-w-xl">
                                <div className="relative bg-[#041614] overflow-hidden group">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={msg.imageUrl}
                                    alt={msg.imagePrompt || 'AI Generated Image'}
                                    onClick={() =>
                                      setLightboxImage({
                                        url: msg.imageUrl || '',
                                        prompt: msg.imagePrompt,
                                      })
                                    }
                                    className="w-full max-h-[420px] object-contain cursor-zoom-in mx-auto"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxImage({
                                        url: msg.imageUrl || '',
                                        prompt: msg.imagePrompt,
                                      })
                                    }
                                    className="absolute top-3 right-3 p-2 rounded-lg bg-black/60 hover:bg-black/80 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                                    title="Full Screen Preview"
                                  >
                                    <Maximize2 className="w-4 h-4" />
                                  </button>
                                </div>

                                <div className="p-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 dark:border-white/10">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleDownloadImage(
                                        msg.imageUrl || '',
                                        msg.imagePrompt || 'ditya-ai-image'
                                      )
                                    }
                                    className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-white/15 hover:border-[#059669] text-xs font-bold text-gray-700 dark:text-gray-200 inline-flex items-center space-x-1.5 cursor-pointer"
                                  >
                                    <Download className="w-3.5 h-3.5 text-[#059669]" />
                                    <span>Download</span>
                                  </button>

                                  <div className="flex flex-wrap items-center gap-2">
                                    {hasBlogDraftInSession && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          msg.imageUrl &&
                                          handleAttachImageToLatestBlog(msg.imageUrl)
                                        }
                                        className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/20 text-[#059669] dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/30 text-xs font-bold inline-flex items-center space-x-1.5 cursor-pointer"
                                      >
                                        <ImageIcon className="w-3.5 h-3.5" />
                                        <span>Use as Blog Cover</span>
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMode('blog');
                                        setAutoGenerateCover(false);
                                        setPrompt(
                                          `Write a compelling Ditya Group blog article inspired by this visual concept: "${msg.imagePrompt || ''}"`
                                        );
                                        textareaRef.current?.focus();
                                      }}
                                      className="px-3 py-1.5 rounded-lg bg-[#041614] dark:bg-white/10 text-white text-xs font-bold inline-flex items-center space-x-1.5 hover:opacity-90 cursor-pointer"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      <span>Write Blog for Image</span>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Active Loading Indicator */}
                {sending && (
                  <div className="flex justify-start">
                    <div className="bg-white dark:bg-[#061A17] border border-emerald-200 dark:border-emerald-500/30 rounded-2xl px-5 py-4 shadow-sm flex items-center space-x-3">
                      <Loader2 className="w-4 h-4 animate-spin text-[#059669]" />
                      <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                        {sendingStage || 'Generating with AI...'}
                      </span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* BOTTOM STICKY COMPOSER */}
          <div className="border-t border-gray-200 dark:border-white/10 bg-white dark:bg-[#051513] px-4 sm:px-8 py-3.5">
            <form
              onSubmit={handleSend}
              className="max-w-4xl mx-auto space-y-2.5"
            >
              {/* Mode Switcher + Mode Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center p-1 rounded-xl bg-gray-100 dark:bg-[#030F0E] border border-gray-200 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setMode('blog')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 transition-all cursor-pointer ${
                      mode === 'blog'
                        ? 'bg-[#059669] text-white shadow-xs'
                        : 'text-gray-600 dark:text-gray-400 hover:text-[#041614] dark:hover:text-white'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Generate Blog</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('image')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 transition-all cursor-pointer ${
                      mode === 'image'
                        ? 'bg-[#059669] text-white shadow-xs'
                        : 'text-gray-600 dark:text-gray-400 hover:text-[#041614] dark:hover:text-white'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Generate Image</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('chat')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 transition-all cursor-pointer ${
                      mode === 'chat'
                        ? 'bg-[#059669] text-white shadow-xs'
                        : 'text-gray-600 dark:text-gray-400 hover:text-[#041614] dark:hover:text-white'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>AI Chat</span>
                  </button>

                  {latestBlogMessage?.blogDraft ? (
                    <button
                      type="button"
                      disabled={deletingBlogMsgId === latestBlogMessage.id}
                      onClick={() =>
                        latestBlogMessage.blogDraft &&
                        handleDeleteGeneratedBlog(
                          latestBlogMessage.id,
                          latestBlogMessage.blogDraft
                        )
                      }
                      className="ml-1 px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 bg-red-50 dark:bg-red-500/15 hover:bg-red-600 text-red-600 dark:text-red-400 hover:text-white transition-all cursor-pointer disabled:opacity-50"
                      title="Delete the latest generated blog in this chat"
                    >
                      {deletingBlogMsgId === latestBlogMessage.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span>Delete Blog</span>
                    </button>
                  ) : (
                    <Link
                      href="/admin/blogs"
                      className="ml-1 px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 text-red-600 dark:text-red-400 hover:bg-red-500/15 transition-all"
                      title="Manage or delete published blogs"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Blogs</span>
                    </Link>
                  )}
                </div>

                {/* Mode-Specific Options */}
                {mode === 'blog' && (
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center space-x-2 text-xs font-semibold text-gray-600 dark:text-gray-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoGenerateCover}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setAutoGenerateCover(checked);
                          if (checked) setPendingCoverDataUrl(null);
                        }}
                        className="rounded border-gray-300 text-[#059669] focus:ring-[#059669] cursor-pointer"
                      />
                      <span>Auto-generate AI cover image</span>
                    </label>

                    {pendingCoverDataUrl ? (
                      <div className="inline-flex items-center space-x-2 pl-1.5 pr-2 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-300/60 dark:border-emerald-500/40 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={pendingCoverDataUrl}
                          alt="Uploaded cover"
                          className="w-6 h-6 rounded object-cover"
                        />
                        <span>Custom Cover Ready</span>
                        <button
                          type="button"
                          onClick={() => setPendingCoverDataUrl(null)}
                          className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                          title="Remove uploaded cover"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => pendingCoverInputRef.current?.click()}
                        className="px-2.5 py-1 rounded-xl border border-gray-200 dark:border-white/15 bg-gray-100 dark:bg-[#030F0E] hover:border-[#059669] text-xs font-bold text-gray-700 dark:text-gray-200 inline-flex items-center space-x-1.5 transition-colors cursor-pointer"
                        title="Upload your own cover image instead of generating one with AI"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#059669]" />
                        <span>Upload Cover Image</span>
                      </button>
                    )}
                  </div>
                )}

                {mode === 'image' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center space-x-1 bg-gray-100 dark:bg-[#030F0E] p-0.5 rounded-lg border border-gray-200 dark:border-white/10">
                      {(['16:9', '1:1', '4:3', '9:16'] as AspectRatio[]).map(
                        (ratio) => (
                          <button
                            key={ratio}
                            type="button"
                            onClick={() => setAspectRatio(ratio)}
                            className={`px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${
                              aspectRatio === ratio
                                ? 'bg-[#041614] dark:bg-[#059669] text-white'
                                : 'text-gray-500 dark:text-gray-400'
                            }`}
                          >
                            {ratio}
                          </button>
                        )
                      )}
                    </div>

                    <select
                      value={imageStyle}
                      onChange={(e) => setImageStyle(e.target.value)}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-gray-100 dark:bg-[#030F0E] text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-white/10 rounded-lg focus:outline-none focus:border-[#059669]"
                    >
                      {IMAGE_STYLES.map((s) => (
                        <option key={s.label} value={s.id}>
                          Style: {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Text Input & Send Button */}
              <div className="flex items-end space-x-2.5">
                <textarea
                  ref={textareaRef}
                  rows={2}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  disabled={sending}
                  placeholder={
                    mode === 'blog'
                      ? 'Describe the blog topic (or ask to revise the current draft)... e.g., "Write a blog on Vedic timing for stock market discipline"'
                      : mode === 'image'
                      ? 'Describe the image you want to generate... e.g., "Luxury emerald & gold executive summit banner, photorealistic"'
                      : 'Ask Ditya AI to brainstorm blog titles, SEO strategies, or outline ideas...'
                  }
                  className="flex-1 px-4 py-3 text-xs sm:text-sm bg-gray-50 dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-2xl focus:outline-none focus:border-[#059669] resize-none leading-relaxed"
                />

                <button
                  type="submit"
                  disabled={sending || !prompt.trim()}
                  className="h-[52px] px-5 rounded-2xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-xs sm:text-sm inline-flex items-center space-x-2 shadow-md shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : mode === 'image' ? (
                    <ImageIcon className="w-4 h-4" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">
                    {mode === 'blog'
                      ? 'Generate'
                      : mode === 'image'
                      ? 'Create'
                      : 'Send'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </main>
      </div>

      {/* Hidden File Inputs for Custom Cover Uploads */}
      <input
        ref={pendingCoverInputRef}
        type="file"
        accept="image/*"
        onChange={handlePendingCoverSelect}
        className="hidden"
      />
      <input
        ref={draftCoverInputRef}
        type="file"
        accept="image/*"
        onChange={handleDraftCoverFileChange}
        className="hidden"
      />

      {/* Blog Draft Edit Modal */}
      <AIBlogEditModal
        isOpen={Boolean(editingTarget)}
        draft={editingTarget?.draft || null}
        onClose={() => setEditingTarget(null)}
        onSaveDraft={async (updated) => {
          if (editingTarget) {
            await handleSaveDraftUpdate(editingTarget.messageId, updated);
          }
        }}
        onPublishBlog={async (updated) => {
          if (editingTarget) {
            await handlePublishBlog(editingTarget.messageId, updated);
          }
        }}
        onDeleteBlog={async (draft) => {
          if (editingTarget) {
            return handleDeleteGeneratedBlog(editingTarget.messageId, draft);
          }
          return false;
        }}
        publishing={Boolean(publishingMsgId)}
        deleting={Boolean(deletingBlogMsgId)}
      />

      {/* Full-Screen Image Lightbox */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-5xl w-full flex flex-col items-center space-y-4"
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute -top-2 right-0 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxImage.url}
              alt={lightboxImage.prompt || 'Preview'}
              className="max-h-[80vh] w-auto rounded-2xl shadow-2xl border border-white/10"
            />
            {lightboxImage.prompt && (
              <p className="text-xs text-gray-300 text-center max-w-2xl">
                {lightboxImage.prompt}
              </p>
            )}
            <button
              type="button"
              onClick={() =>
                handleDownloadImage(
                  lightboxImage.url,
                  lightboxImage.prompt || 'ditya-ai-image'
                )
              }
              className="px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold inline-flex items-center space-x-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download High-Res Image</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
