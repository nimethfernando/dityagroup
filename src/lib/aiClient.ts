import {
  AIProvider,
  AIConfigRecord,
  BlogNewsUpdateItem,
  ChatMessage,
  decryptSecret,
  GeneratedBlogDraft,
} from './aiStorage';

export interface DiscoveredModelsResult {
  valid: boolean;
  provider: AIProvider;
  textModels: string[];
  imageModels: string[];
  recommendedTextModel: string;
  recommendedImageModel: string;
  message?: string;
}

export interface GenerateTextParams {
  provider: AIProvider;
  apiKey: string;
  baseUrl?: string;
  textModel: string;
  availableTextModels?: string[];
  mode: 'blog' | 'chat';
  prompt: string;
  history: ChatMessage[];
  activeBlogDraft?: GeneratedBlogDraft | null;
  recentTitles?: string[];
}

export interface GenerateTextResult {
  assistantText: string;
  blogDraft?: GeneratedBlogDraft;
  usedModel: string;
}

export interface GenerateImageParams {
  provider: AIProvider;
  apiKey: string;
  baseUrl?: string;
  imageModel: string;
  availableImageModels?: string[];
  prompt: string;
  aspectRatio?: '16:9' | '1:1' | '4:3' | '9:16';
  style?: string;
}

export interface GenerateImageResult {
  mimeType: string;
  base64: string;
  usedModel: string;
  revisedPrompt?: string;
}

const DITYA_BLOG_CATEGORIES = [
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

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const GEMINI_TEXT_FALLBACKS = [
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.5-pro',
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
];

const GEMINI_IMAGE_FALLBACKS = [
  'gemini-3.1-flash-image',
  'gemini-2.5-flash-image',
  'gemini-nano-banana-2.1',
  'gemini-3-pro-image',
  'gemini-2.5-flash-image-preview',
  'imagen-4.0-generate-001',
  'imagen-3.0-generate-002',
];

function sanitizeSlug(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '')
    .slice(0, 90);
}

function stripMarkdownFormatting(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,;:!?]|$)/g, '$1$2')
    .replace(/(^|\s)_([^_\n]+)_(?=\s|[.,;:!?]|$)/g, '$1$2')
    .replace(/`{1,3}([^`]*)`{1,3}/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/bmcgenie@gmail\.com?/gi, 'groupditya@gmail.com')
    .trim();
}

export function extractCleanBlogSubject(rawInput: string): string {
  const cleaned = (rawInput || '')
    .trim()
    .replace(
      /^(please\s+)?(write|create|generate|draft|make|recommend(\s+me)?|give(\s+me)?)\s+(a|an|some|the|good|great|detailed)?\s*(seo[- ]friendly\s+)?(blog(\s+post)?|article|guide|post)\s*(about|on|for|regarding)?\s*/i,
      ''
    )
    .replace(/[.?!]+$/, '')
    .trim();
  const base = cleaned || (rawInput || '').trim() || 'Strategic Growth & Vedic Clarity';
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapTitleLines(title: string, maxChars = 32, maxLines = 3): string[] {
  const words = (title || 'Ditya Group Insights').trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = w;
      if (lines.length === maxLines - 1) break;
    } else {
      current = candidate;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

export type BannerSentiment = 'bullish' | 'bearish' | 'neutral' | 'executive';

export function interpolateBlogTokens(
  text: string,
  tokens: Record<string, string> = {}
): string {
  if (!text || !tokens) return text;
  const normalized: Record<string, string> = {};
  for (const [k, v] of Object.entries(tokens)) {
    const cleanKey = k.trim().toLowerCase();
    if (cleanKey && v !== undefined && v !== null) {
      normalized[cleanKey] = String(v);
    }
  }
  return text.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (match, rawKey) => {
    const found = normalized[String(rawKey).trim().toLowerCase()];
    return found !== undefined && found !== '' ? found : match;
  });
}

export function buildThemedSvgRaw(
  title: string,
  category = 'Ditya Group',
  sentiment: BannerSentiment = 'executive'
): string {
  const safeCat = escapeXml((category || 'Ditya Group Editorial').toUpperCase().slice(0, 34));
  const lines = wrapTitleLines(title, 30, 3);
  const tspans = lines
    .map((line, i) => `<tspan x="84" dy="${i === 0 ? 0 : 64}">${escapeXml(line)}</tspan>`)
    .join('');

  const palette =
    sentiment === 'bullish'
      ? {
          bg0: '#02120E',
          bg1: '#052E22',
          bg2: '#094433',
          glow: '#10B981',
          accent: '#34D399',
          pillBg: '#059669',
        }
      : sentiment === 'bearish'
      ? {
          bg0: '#16070A',
          bg1: '#280D12',
          bg2: '#3B151B',
          glow: '#F43F5E',
          accent: '#FDA4AF',
          pillBg: '#E11D48',
        }
      : sentiment === 'neutral'
      ? {
          bg0: '#081018',
          bg1: '#0F1F2E',
          bg2: '#162C3D',
          glow: '#F59E0B',
          accent: '#FCD34D',
          pillBg: '#D97706',
        }
      : {
          bg0: '#020D0C',
          bg1: '#041E1A',
          bg2: '#0A2E28',
          glow: '#10B981',
          accent: '#34D399',
          pillBg: '#059669',
        };

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.bg0}"/>
      <stop offset="55%" stop-color="${palette.bg1}"/>
      <stop offset="100%" stop-color="${palette.bg2}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.82" cy="0.22" r="0.55">
      <stop offset="0%" stop-color="${palette.glow}" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="${palette.bg0}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#D4AF37"/>
      <stop offset="100%" stop-color="#FDE68A"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <g stroke="${palette.glow}" stroke-opacity="0.18" fill="none">
    <circle cx="960" cy="240" r="220" stroke-width="1.5"/>
    <circle cx="960" cy="240" r="165" stroke-width="1"/>
    <circle cx="960" cy="240" r="105" stroke-width="1" stroke="#D4AF37" stroke-opacity="0.3"/>
    <polygon points="960,80 1100,320 820,320" stroke-width="1" stroke="#D4AF37" stroke-opacity="0.22"/>
    <polygon points="960,400 1100,160 820,160" stroke-width="1" stroke-opacity="0.18"/>
  </g>
  <rect x="84" y="96" width="${Math.max(180, safeCat.length * 12 + 44)}" height="38" rx="19" fill="${palette.pillBg}" fill-opacity="0.24" stroke="${palette.glow}" stroke-opacity="0.55"/>
  <text x="106" y="121" fill="${palette.accent}" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="700" letter-spacing="2">${safeCat}</text>
  <text x="84" y="238" fill="#FFFFFF" font-family="Georgia, Times New Roman, serif" font-size="50" font-weight="700">${tspans}</text>
  <rect x="84" y="486" width="120" height="4" rx="2" fill="url(#gold)"/>
  <text x="84" y="542" fill="#CBD5E1" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="700" letter-spacing="1">DITYA GROUP • EXECUTIVE BRIEFING</text>
</svg>`;
}

/**
 * Guaranteed custom-themed graphic banner fallback (1200x630 SVG data URL)
 * so blog articles never show broken or missing cover images.
 */
export function buildThemedSvgCoverDataUrl(
  title: string,
  category = 'Ditya Group',
  sentiment: BannerSentiment = 'executive'
): string {
  const svg = buildThemedSvgRaw(title, category, sentiment);
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  // 1. Direct parse
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // continue
  }

  // 2. Code fence extraction
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // continue
    }
  }

  // 3. First { to last }
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      const parsed = JSON.parse(trimmed.slice(start, end + 1));
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // continue
    }
  }

  return null;
}

function scoreGeminiTextModel(modelId: string): number {
  const m = modelId.toLowerCase();
  if (m.includes('image') || m.includes('imagen') || m.includes('nano-banana')) return -100;
  if (m.includes('embedding') || m.includes('aqa') || m.includes('tts') || m.includes('audio')) return -200;
  if (m.includes('robotics') || m.includes('computer-use') || m.includes('veo')) return -200;
  if (m.includes('gemini-2.0') || m.includes('gemini-1.')) return -50;
  let score = 0;
  if (m.includes('gemini-3.5')) score += 62;
  else if (m.includes('gemini-3')) score += 58;
  else if (m.includes('gemini-4')) score += 54;
  else if (m.includes('gemini-2.5')) score += 45;

  if (m.includes('flash') && !m.includes('lite')) score += 22;
  else if (m.includes('pro')) score += 16;
  else if (m.includes('lite')) score += 10;

  if (
    m.includes('hydrogen') ||
    m.includes('neon') ||
    m.includes('alpha') ||
    m.includes('beta')
  ) {
    score -= 35;
  }
  if (m.includes('exp') || m.includes('preview')) score -= 15;
  if (m.includes('thinking')) score -= 10;
  return score;
}

function rankAndDedupeModels(models: string[], scorer: (id: string) => number): string[] {
  return Array.from(new Set(models.map((m) => m.trim()).filter(Boolean))).sort(
    (a, b) => scorer(b) - scorer(a)
  );
}

function scoreGeminiImageModel(modelId: string): number {
  const m = modelId.toLowerCase();
  let score = 0;
  if (m.includes('nano-banana')) score += 60;
  else if (m.includes('gemini-3') && m.includes('image')) score += 55;
  else if (m.includes('gemini-2.5') && m.includes('image')) score += 50;
  else if (m.includes('gemini') && m.includes('image')) score += 40;
  else if (m.includes('imagen-4')) score += 35;
  else if (m.includes('imagen-3')) score += 30;
  else if (m.includes('imagen')) score += 20;
  else return -100;

  if (m.includes('fast') || m.includes('flash')) score += 5;
  if (m.includes('exp')) score -= 5;
  return score;
}

/**
 * Validate an API key and discover live models available for the chosen provider
 */
export async function validateAndDiscoverModels(
  provider: AIProvider,
  apiKey: string,
  baseUrl?: string
): Promise<DiscoveredModelsResult> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('API key is required.');
  }

  if (provider === 'gemini') {
    const res = await fetch(`${GEMINI_API_BASE}/models?pageSize=100`, {
      method: 'GET',
      headers: {
        'x-goog-api-key': cleanKey,
      },
      cache: 'no-store',
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg =
        data?.error?.message ||
        `Gemini API rejected the key (HTTP ${res.status}). Please verify your Google AI Studio API key.`;
      throw new Error(errMsg);
    }

    const rawModels: Array<{ name?: string; supportedGenerationMethods?: string[] }> =
      Array.isArray(data?.models) ? data.models : [];

    const textCandidates: string[] = [];
    const imageCandidates: string[] = [];

    for (const item of rawModels) {
      const id = (item.name || '').replace(/^models\//, '');
      const methods = item.supportedGenerationMethods || [];
      if (!id) continue;

      const lower = id.toLowerCase();
      const isImageModel =
        lower.includes('image') ||
        lower.includes('nano-banana') ||
        lower.includes('imagen');

      if (isImageModel && (methods.includes('generateContent') || methods.includes('predict'))) {
        imageCandidates.push(id);
      } else if (
        lower.startsWith('gemini-') &&
        methods.includes('generateContent') &&
        scoreGeminiTextModel(id) > 0
      ) {
        textCandidates.push(id);
      }
    }

    textCandidates.sort((a, b) => scoreGeminiTextModel(b) - scoreGeminiTextModel(a));
    imageCandidates.sort((a, b) => scoreGeminiImageModel(b) - scoreGeminiImageModel(a));

    const textModels = Array.from(
      new Set([...textCandidates, ...GEMINI_TEXT_FALLBACKS])
    ).slice(0, 20);

    const imageModels = Array.from(
      new Set([...imageCandidates, ...GEMINI_IMAGE_FALLBACKS])
    ).slice(0, 12);

    return {
      valid: true,
      provider: 'gemini',
      textModels,
      imageModels,
      recommendedTextModel: textCandidates[0] || 'gemini-2.5-flash',
      recommendedImageModel: imageCandidates[0] || 'gemini-2.5-flash-image',
      message: `Connected to Google Gemini API (${textCandidates.length} text models, ${imageCandidates.length} image models detected).`,
    };
  }

  if (provider === 'openai') {
    const res = await fetch('https://api.openai.com/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cleanKey}`,
      },
      cache: 'no-store',
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg =
        data?.error?.message ||
        `OpenAI API rejected the key (HTTP ${res.status}). Please verify your API key.`;
      throw new Error(errMsg);
    }

    const ids: string[] = Array.isArray(data?.data)
      ? data.data.map((m: { id?: string }) => m.id || '').filter(Boolean)
      : [];

    const preferredText = ['gpt-4o', 'gpt-4.1', 'gpt-4o-mini', 'gpt-4.1-mini', 'gpt-5', 'gpt-5-mini'];
    const detectedText = ids.filter(
      (id) =>
        (id.startsWith('gpt-4') || id.startsWith('gpt-5') || id.startsWith('o3') || id.startsWith('o4')) &&
        !id.includes('audio') &&
        !id.includes('realtime') &&
        !id.includes('transcribe') &&
        !id.includes('tts') &&
        !id.includes('image')
    );

    const textModels = Array.from(
      new Set([
        ...preferredText.filter((m) => detectedText.includes(m)),
        ...detectedText.slice(0, 12),
        'gpt-4o',
        'gpt-4o-mini',
      ])
    ).slice(0, 16);

    const imageModels = ['gpt-image-1', 'dall-e-3', 'dall-e-2'];
    const recommendedImageModel = ids.includes('gpt-image-1') ? 'gpt-image-1' : 'dall-e-3';

    return {
      valid: true,
      provider: 'openai',
      textModels,
      imageModels,
      recommendedTextModel: textModels[0] || 'gpt-4o',
      recommendedImageModel,
      message: `Connected to OpenAI API (${detectedText.length} chat models available).`,
    };
  }

  if (provider === 'openrouter') {
    const res = await fetch('https://openrouter.ai/api/v1/auth/key', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cleanKey}`,
      },
      cache: 'no-store',
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg =
        data?.error?.message ||
        `OpenRouter rejected the API key (HTTP ${res.status}).`;
      throw new Error(errMsg);
    }

    const textModels = [
      'google/gemini-2.5-flash',
      'google/gemini-2.5-pro',
      'openai/gpt-4o',
      'openai/gpt-4o-mini',
      'anthropic/claude-sonnet-4',
    ];
    const imageModels = [
      'google/gemini-2.5-flash-image-preview',
      'openai/gpt-image-1',
    ];

    return {
      valid: true,
      provider: 'openrouter',
      textModels,
      imageModels,
      recommendedTextModel: textModels[0],
      recommendedImageModel: imageModels[0],
      message: 'Connected to OpenRouter API successfully.',
    };
  }

  // Custom OpenAI-compatible provider
  const cleanBase = (baseUrl || '').trim().replace(/\/+$/, '');
  if (!cleanBase || !/^https?:\/\//i.test(cleanBase)) {
    throw new Error('Please enter a valid Base URL starting with https:// for Custom Provider.');
  }

  let detectedModels: string[] = [];
  try {
    const res = await fetch(`${cleanBase}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${cleanKey}` },
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data?.data)) {
        detectedModels = data.data
          .map((m: { id?: string }) => m.id || '')
          .filter(Boolean)
          .slice(0, 20);
      }
    } else if (res.status === 401 || res.status === 403) {
      throw new Error(`Authentication failed at ${cleanBase} (HTTP ${res.status}). Check your API key.`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('Authentication failed')) {
      throw err;
    }
    // Some custom gateways don't expose /models; allow saving custom model manually
  }

  return {
    valid: true,
    provider: 'custom',
    textModels: detectedModels.length > 0 ? detectedModels : ['gpt-4o-mini'],
    imageModels: ['dall-e-3'],
    recommendedTextModel: detectedModels[0] || 'gpt-4o-mini',
    recommendedImageModel: 'dall-e-3',
    message:
      detectedModels.length > 0
        ? `Connected to custom endpoint (${detectedModels.length} models found).`
        : 'Custom endpoint configured. Specify your model ID below.',
  };
}

function buildBlogSystemPrompt(
  activeDraft?: GeneratedBlogDraft | null,
  recentTitles: string[] = []
): string {
  const draftContext = activeDraft
    ? `\n\nCURRENT ACTIVE BLOG DRAFT IN THIS CHAT (if the admin is asking for edits, revisions, expansion, or tone adjustments, update this draft and return the complete revised JSON):\n${JSON.stringify(
        {
          title: activeDraft.title,
          slug: activeDraft.slug,
          category: activeDraft.category,
          readTime: activeDraft.readTime,
          authorName: activeDraft.authorName,
          excerpt: activeDraft.excerpt,
          content: activeDraft.content,
          takeaways: activeDraft.takeaways || [],
          imagePrompt: activeDraft.imagePrompt,
        },
        null,
        2
      )}`
    : '';

  const recentAvoidBlock =
    recentTitles.length > 0
      ? `\n\nANTI-DUPLICATION RULE (IMPORTANT): Review these ${recentTitles.length} recently published headlines and DO NOT reuse any of their titles, opening hooks, or identical framing. Choose a fresh angle and distinctive headline:\n${recentTitles
          .slice(0, 20)
          .map((t, idx) => `${idx + 1}. ${t}`)
          .join('\n')}`
      : '';

  return `You are the Senior Editorial AI Writer for Ditya Group ("Code Your Destiny. Create Your Legacy."), a premier advisory & enterprise ecosystem uniting practical expertise in stock market trading, wealth management, global business networking (GBN Circle & GBN Elite Council), business consultancy, Vedic mathematics, and technology with deep spiritual insight (Vedic astrology, numerology, Vastu, and timeless ancient remedies).

Your job is to write authoritative, human-sounding, deeply engaging, SEO-optimized blog articles ready to publish directly on https://www.dityagroup.com/blog. Even if the user types a casual prompt like "Write a blog about...", extract the real topic cleanly for the headline.

CRITICAL OUTPUT RULES:
1. Return ONLY a valid JSON object matching this exact schema:
{
  "assistantReply": "Friendly 1-2 sentence editorial summary explaining what you created or refined.",
  "blog": {
    "title": "Compelling SEO-friendly article headline (55-80 characters)",
    "slug": "clean-lowercase-kebab-case-url-slug",
    "category": "Choose the closest match from: ${DITYA_BLOG_CATEGORIES.join(' | ')}",
    "readTime": "e.g., 6 min read",
    "authorName": "Ditya Group Editorial",
    "excerpt": "Compelling 2-sentence summary (140-200 characters) that hooks readers.",
    "takeaways": [
      "First sharp key takeaway insight (1 sentence)",
      "Second actionable strategy takeaway (1 sentence)",
      "Third practical takeaway for readers (1 sentence)",
      "Fourth long-term mastery takeaway (1 sentence)"
    ],
    "content": "Full, richly written multi-paragraph article (700-1100 words). Separate every paragraph and section heading with double newlines (\\n\\n). DO NOT use raw markdown syntax like **, ##, ###, __, or backticks because the website renders clean plain paragraphs. Write clean section titles on their own line (e.g., '1. Aligning Ancient Wisdom with Modern Strategy') and use bullet symbol '• ' for lists. If referencing contact email, ONLY ever use groupditya@gmail.com.",
    "imagePrompt": "A rich, cinematic 16:9 editorial cover image generation prompt matching the article's subject, incorporating a refined luxury dark emerald, warm gold, and modern executive/Vedic aesthetic. Specify NO text, NO words, NO logos, NO watermarks in the image."
  }
}
2. Ensure the content reads naturally like an experienced human editorial team—never robotic or repetitive.
3. Never include placeholder brackets like [Insert Name].${recentAvoidBlock}${draftContext}`;
}

function buildChatSystemPrompt(activeDraft?: GeneratedBlogDraft | null): string {
  const draftNote = activeDraft
    ? `\nNote: There is an active blog draft in this session titled "${activeDraft.title}". You can help brainstorm improvements, SEO metadata, social posts, or ideas around it. If the user asks you to rewrite or generate a full blog, mention they can switch to "Write Blog" mode or directly output a helpful response.`
    : '';

  return `You are the Ditya Group Executive AI Strategist & Editorial Assistant inside the Ditya Group Admin Portal.
Ditya Group ("Code Your Destiny. Create Your Legacy.") encompasses Ditya Astroverse, Ditya Wealth House, Ditya Trading House, Ditya Business House, Ditya Math House, Ditya Tech House, and Global Business Network (GBN).
Help the administrator brainstorm high-converting blog topics, plan editorial calendars, refine copy, draft image prompts, or answer strategic content questions. Keep responses concise, structured, and actionable. If mentioning company contact info, only use groupditya@gmail.com.${draftNote}`;
}

function normalizeTakeaways(rawTakeaways: unknown, title: string, category: string): string[] {
  if (Array.isArray(rawTakeaways)) {
    const cleaned = rawTakeaways
      .map((item) => stripMarkdownFormatting(String(item || '')))
      .filter((s) => s.length > 8)
      .slice(0, 5);
    if (cleaned.length >= 2) return cleaned;
  }
  return [
    `Understand the foundational principles behind ${title} without short-term guesswork.`,
    `Combine structured analytical execution with intuitive clarity tailored for ${category}.`,
    `Establish repeatable weekly habits and measurable decision checkpoints to sustain growth.`,
    `Seek high-trust advisory guidance when scaling into complex cross-border or capital decisions.`,
  ];
}

function normalizeBlogDraft(
  rawBlog: Record<string, unknown>,
  fallbackPrompt: string,
  previousDraft?: GeneratedBlogDraft | null
): GeneratedBlogDraft {
  const cleanSubject = extractCleanBlogSubject(fallbackPrompt);
  const title = stripMarkdownFormatting(String(rawBlog.title || cleanSubject || 'Untitled Ditya Group Article'));
  const slug =
    sanitizeSlug(String(rawBlog.slug || '')) ||
    sanitizeSlug(title) ||
    `ditya-article-${Date.now()}`;
  const rawCategory = String(rawBlog.category || 'Business & Wealth').trim();
  const category = rawCategory || 'Business & Wealth';
  const content = stripMarkdownFormatting(String(rawBlog.content || ''));
  const wordCount = content.split(/\s+/).filter(Boolean).length;
  const computedReadTime = `${Math.max(3, Math.min(15, Math.round(wordCount / 180) || 5))} min read`;
  const readTime = String(rawBlog.readTime || '').trim() || computedReadTime;
  const authorName = String(rawBlog.authorName || 'Ditya Group Editorial').trim();
  const excerpt = stripMarkdownFormatting(
    String(rawBlog.excerpt || `Insights from Ditya Group on ${cleanSubject.slice(0, 120)}.`)
  );
  const takeaways = normalizeTakeaways(rawBlog.takeaways, title, category);
  const imagePrompt = String(
    rawBlog.imagePrompt ||
      `Cinematic editorial cover photography representing ${title}, luxury dark emerald and warm gold lighting, high resolution, ultra sharp, no text, no watermark`
  ).trim();

  return {
    title,
    slug,
    category,
    readTime,
    authorName,
    excerpt,
    content,
    takeaways,
    imagePrompt,
    // Preserve attached cover image when refining an existing draft
    imageUrl: previousDraft?.imageUrl,
  };
}

/**
 * Generate text response or structured blog draft using the configured AI provider
 */
export async function generateTextOrBlog(
  params: GenerateTextParams
): Promise<GenerateTextResult> {
  const {
    provider,
    apiKey,
    baseUrl,
    textModel,
    availableTextModels = [],
    mode,
    prompt,
    history,
    activeBlogDraft,
    recentTitles = [],
  } = params;

  const systemPrompt =
    mode === 'blog'
      ? buildBlogSystemPrompt(activeBlogDraft, recentTitles)
      : buildChatSystemPrompt(activeBlogDraft);

  // Build concise recent conversation turns (last 10 messages)
  const recentHistory = history.slice(-10).map((m) => {
    let textContent = m.text || '';
    if (m.blogDraft) {
      textContent += `\n[Generated Blog Draft: "${m.blogDraft.title}" | Category: ${m.blogDraft.category}]`;
    }
    if (m.imagePrompt) {
      textContent += `\n[Generated Image Prompt: "${m.imagePrompt}"]`;
    }
    return {
      role: m.role,
      text: textContent.trim() || '(empty)',
    };
  });

  if (provider === 'gemini') {
    const sortedPool = rankAndDedupeModels(
      [...availableTextModels, ...GEMINI_TEXT_FALLBACKS],
      scoreGeminiTextModel
    );
    const modelsToTry = Array.from(
      new Set([textModel, ...sortedPool].filter(Boolean))
    ).slice(0, 12);

    const contents = [
      ...recentHistory.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }],
      })),
      {
        role: 'user',
        parts: [{ text: prompt }],
      },
    ];

    const tried = new Set<string>();
    const errors: string[] = [];

    const attemptTextModel = async (model: string): Promise<GenerateTextResult | null> => {
      tried.add(model);
      const body: Record<string, unknown> = {
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents,
        generationConfig: {
          temperature: mode === 'blog' ? 0.75 : 0.7,
          maxOutputTokens: mode === 'blog' ? 4096 : 2048,
          ...(mode === 'blog' ? { responseMimeType: 'application/json' } : {}),
        },
      };

      let res: Response;
      try {
        res = await fetch(
          `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify(body),
            cache: 'no-store',
          }
        );
      } catch (err) {
        errors.push(`Gemini (${model}): ${err instanceof Error ? err.message : 'Network error'}`);
        return null;
      }

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg = String(data?.error?.message || `HTTP ${res.status}`);
        const errLine = `Gemini (${model}): ${msg}`;
        if (res.status === 401 || (res.status === 403 && msg.toLowerCase().includes('api key'))) {
          throw new Error(errLine);
        }
        errors.push(errLine);
        return null;
      }

      const rawText: string =
        data?.candidates?.[0]?.content?.parts
          ?.map((p: { text?: string }) => p.text || '')
          .join('')
          .trim() || '';

      if (!rawText) {
        errors.push(`Gemini (${model}) returned an empty response.`);
        return null;
      }

      if (mode === 'blog') {
        const parsed = extractJsonObject(rawText);
        if (parsed && parsed.blog && typeof parsed.blog === 'object') {
          const blogDraft = normalizeBlogDraft(
            parsed.blog as Record<string, unknown>,
            prompt,
            activeBlogDraft
          );
          const assistantText =
            typeof parsed.assistantReply === 'string' && parsed.assistantReply.trim()
              ? parsed.assistantReply.trim()
              : `I have crafted your article "${blogDraft.title}". You can generate a matching AI cover image, edit any section, or publish it directly to the Ditya Group Blog.`;

          return { assistantText, blogDraft, usedModel: model };
        }
        const fallbackDraft = normalizeBlogDraft(
          {
            title: prompt.slice(0, 75),
            content: rawText,
            excerpt: rawText.slice(0, 180),
          },
          prompt,
          activeBlogDraft
        );
        return {
          assistantText: `I generated your blog draft "${fallbackDraft.title}". Review and customize it below before publishing.`,
          blogDraft: fallbackDraft,
          usedModel: model,
        };
      }

      return { assistantText: rawText, usedModel: model };
    };

    for (const model of modelsToTry) {
      if (tried.has(model)) continue;
      const out = await attemptTextModel(model);
      if (out) return out;
    }

    // Live discovery fallback against Google AI Studio if cached list had no working models
    try {
      const discovered = await validateAndDiscoverModels('gemini', apiKey);
      const freshModels = rankAndDedupeModels(discovered.textModels, scoreGeminiTextModel);
      for (const freshModel of freshModels) {
        if (tried.has(freshModel) || scoreGeminiTextModel(freshModel) <= 0) continue;
        const out = await attemptTextModel(freshModel);
        if (out) return out;
        if (tried.size >= 18) break;
      }
    } catch (discErr) {
      errors.push(discErr instanceof Error ? discErr.message : 'Live discovery failed');
    }

    throw new Error(errors[0] || 'Gemini API request failed.');
  }

  // OpenAI, OpenRouter, or Custom OpenAI-compatible API
  const endpointBase =
    provider === 'openai'
      ? 'https://api.openai.com/v1'
      : provider === 'openrouter'
      ? 'https://openrouter.ai/api/v1'
      : (baseUrl || '').trim().replace(/\/+$/, '');

  if (!endpointBase) {
    throw new Error('Provider base URL is not configured.');
  }

  const messages = [
    { role: 'system', content: systemPrompt },
    ...recentHistory.map((m) => ({
      role: m.role,
      content: m.text,
    })),
    { role: 'user', content: prompt },
  ];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };

  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.dityagroup.com';
    headers['X-Title'] = 'Ditya Group Admin AI Studio';
  }

  const payload: Record<string, unknown> = {
    model: textModel,
    messages,
    temperature: mode === 'blog' ? 0.75 : 0.7,
    ...(mode === 'blog' && provider === 'openai'
      ? { response_format: { type: 'json_object' } }
      : {}),
  };

  const res = await fetch(`${endpointBase}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    cache: 'no-store',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      data?.error?.message ||
        `AI provider request failed (HTTP ${res.status}). Check your API key, credits, and model name.`
    );
  }

  const rawText: string = data?.choices?.[0]?.message?.content?.trim() || '';
  if (!rawText) {
    throw new Error('The AI model returned an empty response. Please try again.');
  }

  if (mode === 'blog') {
    const parsed = extractJsonObject(rawText);
    if (parsed && parsed.blog && typeof parsed.blog === 'object') {
      const blogDraft = normalizeBlogDraft(
        parsed.blog as Record<string, unknown>,
        prompt,
        activeBlogDraft
      );
      const assistantText =
        typeof parsed.assistantReply === 'string' && parsed.assistantReply.trim()
          ? parsed.assistantReply.trim()
          : `I have drafted "${blogDraft.title}". You can generate a custom AI cover image, refine the text, or publish it straight to your live Blog page.`;
      return { assistantText, blogDraft, usedModel: textModel };
    }

    const fallbackDraft = normalizeBlogDraft(
      {
        title: prompt.slice(0, 75),
        content: rawText,
        excerpt: rawText.slice(0, 180),
      },
      prompt,
      activeBlogDraft
    );
    return {
      assistantText: `I generated your blog draft "${fallbackDraft.title}". Review or edit it below before publishing.`,
      blogDraft: fallbackDraft,
      usedModel: textModel,
    };
  }

  return { assistantText: rawText, usedModel: textModel };
}

/**
 * Generate an AI image using Gemini (Native Flash Image / Nano Banana / Imagen) or OpenAI / OpenRouter
 */
export async function generateAIImage(
  params: GenerateImageParams
): Promise<GenerateImageResult> {
  const {
    provider,
    apiKey,
    baseUrl,
    imageModel,
    availableImageModels = [],
    prompt,
    aspectRatio = '16:9',
    style,
  } = params;

  const styledPrompt = style && style !== 'none'
    ? `${prompt.trim()}. Visual style: ${style}. High resolution, refined composition, aspect ratio ${aspectRatio}.`
    : `${prompt.trim()}. High quality, crisp editorial photography/artwork, aspect ratio ${aspectRatio}.`;

  if (provider === 'gemini') {
    const sortedImgPool = rankAndDedupeModels(
      [...availableImageModels, ...GEMINI_IMAGE_FALLBACKS],
      scoreGeminiImageModel
    );
    const modelsToTry = Array.from(
      new Set([imageModel, ...sortedImgPool].filter(Boolean))
    ).slice(0, 10);

    let lastError = 'Gemini image generation failed. Ensure your API key has image generation access enabled.';

    for (const model of modelsToTry) {
      const lower = model.toLowerCase();

      // Path A: Imagen `:predict` endpoint
      if (lower.startsWith('imagen')) {
        const res = await fetch(
          `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:predict`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              instances: [{ prompt: styledPrompt }],
              parameters: {
                sampleCount: 1,
                aspectRatio,
              },
            }),
            cache: 'no-store',
          }
        );

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          lastError = `Imagen (${model}): ${data?.error?.message || `HTTP ${res.status}`}`;
          continue;
        }

        const pred = data?.predictions?.[0];
        if (pred?.bytesBase64Encoded) {
          return {
            mimeType: pred.mimeType || 'image/png',
            base64: pred.bytesBase64Encoded,
            usedModel: model,
            revisedPrompt: styledPrompt,
          };
        }
        continue;
      }

      // Path B: Native Gemini Image Generation via `:generateContent`
      const attemptGenerateContent = async (includeImageConfig: boolean) => {
        const generationConfig: Record<string, unknown> = {
          responseModalities: ['TEXT', 'IMAGE'],
        };
        if (includeImageConfig) {
          generationConfig.imageConfig = { aspectRatio };
        }

        return fetch(
          `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              contents: [{ parts: [{ text: styledPrompt }] }],
              generationConfig,
            }),
            cache: 'no-store',
          }
        );
      };

      let res: Response;
      try {
        res = await attemptGenerateContent(true);
      } catch (err) {
        lastError = `Gemini Image (${model}): ${err instanceof Error ? err.message : 'Network error'}`;
        continue;
      }
      let data = await res.json().catch(() => ({}));

      // If `imageConfig` is not recognized by a specific Gemini image model version, retry without it
      if (
        !res.ok &&
        res.status === 400 &&
        String(data?.error?.message || '').toLowerCase().includes('imageconfig')
      ) {
        res = await attemptGenerateContent(false);
        data = await res.json().catch(() => ({}));
      }

      if (!res.ok) {
        const msg = String(data?.error?.message || `HTTP ${res.status}`);
        lastError = `Gemini Image (${model}): ${msg}`;
        if (res.status === 401 || (res.status === 403 && msg.toLowerCase().includes('api key'))) {
          throw new Error(lastError);
        }
        continue;
      }

      const parts: Array<{
        text?: string;
        inlineData?: { mimeType?: string; data?: string };
        inline_data?: { mime_type?: string; data?: string };
      }> = data?.candidates?.[0]?.content?.parts || [];

      for (const part of parts) {
        const inline = part.inlineData || (part.inline_data ? {
          mimeType: part.inline_data.mime_type,
          data: part.inline_data.data,
        } : undefined);
        if (inline?.data) {
          return {
            mimeType: inline.mimeType || 'image/png',
            base64: inline.data,
            usedModel: model,
            revisedPrompt: styledPrompt,
          };
        }
      }

      lastError = `Gemini (${model}) responded with text only and did not return an image.`;
    }

    throw new Error(lastError);
  }

  if (provider === 'openai') {
    const modelToUse = imageModel || 'gpt-image-1';
    const isGptImage = modelToUse.startsWith('gpt-image');
    const size =
      aspectRatio === '16:9'
        ? isGptImage
          ? '1536x1024'
          : '1792x1024'
        : aspectRatio === '9:16'
        ? isGptImage
          ? '1024x1536'
          : '1024x1792'
        : '1024x1024';

    const body: Record<string, unknown> = {
      model: modelToUse,
      prompt: styledPrompt,
      n: 1,
      size,
      ...(!isGptImage ? { response_format: 'b64_json' } : {}),
    };

    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        data?.error?.message || `OpenAI image generation failed (HTTP ${res.status}).`
      );
    }

    const imgItem = data?.data?.[0];
    if (imgItem?.b64_json) {
      return {
        mimeType: 'image/png',
        base64: imgItem.b64_json,
        usedModel: modelToUse,
        revisedPrompt: imgItem.revised_prompt || styledPrompt,
      };
    }

    if (imgItem?.url) {
      const imgFetch = await fetch(imgItem.url);
      const buf = Buffer.from(await imgFetch.arrayBuffer());
      return {
        mimeType: imgFetch.headers.get('content-type') || 'image/png',
        base64: buf.toString('base64'),
        usedModel: modelToUse,
        revisedPrompt: imgItem.revised_prompt || styledPrompt,
      };
    }

    throw new Error('OpenAI did not return image data.');
  }

  if (provider === 'openrouter') {
    const modelToUse = imageModel || 'google/gemini-2.5-flash-image-preview';
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': process.env.NEXT_PUBLIC_SITE_URL || 'https://www.dityagroup.com',
        'X-Title': 'Ditya Group Admin AI Studio',
      },
      body: JSON.stringify({
        model: modelToUse,
        modalities: ['image', 'text'],
        messages: [{ role: 'user', content: styledPrompt }],
      }),
      cache: 'no-store',
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        data?.error?.message || `OpenRouter image generation failed (HTTP ${res.status}).`
      );
    }

    const images = data?.choices?.[0]?.message?.images;
    const firstImgUrl: string | undefined =
      images?.[0]?.image_url?.url || images?.[0]?.url;

    if (firstImgUrl && firstImgUrl.startsWith('data:')) {
      const match = firstImgUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        return {
          mimeType: match[1],
          base64: match[2],
          usedModel: modelToUse,
          revisedPrompt: styledPrompt,
        };
      }
    } else if (firstImgUrl && firstImgUrl.startsWith('http')) {
      const imgFetch = await fetch(firstImgUrl);
      const buf = Buffer.from(await imgFetch.arrayBuffer());
      return {
        mimeType: imgFetch.headers.get('content-type') || 'image/png',
        base64: buf.toString('base64'),
        usedModel: modelToUse,
        revisedPrompt: styledPrompt,
      };
    }

    throw new Error(
      'OpenRouter model did not return an image. Choose an image-capable model such as google/gemini-2.5-flash-image-preview.'
    );
  }

  // Custom OpenAI-compatible image endpoint
  const cleanBase = (baseUrl || '').trim().replace(/\/+$/, '');
  const res = await fetch(`${cleanBase}/images/generations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: imageModel || 'dall-e-3',
      prompt: styledPrompt,
      n: 1,
      size: '1024x1024',
      response_format: 'b64_json',
    }),
    cache: 'no-store',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      data?.error?.message || `Custom provider image generation failed (HTTP ${res.status}).`
    );
  }

  const imgItem = data?.data?.[0];
  if (imgItem?.b64_json) {
    return {
      mimeType: 'image/png',
      base64: imgItem.b64_json,
      usedModel: imageModel || 'custom-image',
      revisedPrompt: styledPrompt,
    };
  }

  if (imgItem?.url) {
    const imgFetch = await fetch(imgItem.url);
    const buf = Buffer.from(await imgFetch.arrayBuffer());
    return {
      mimeType: imgFetch.headers.get('content-type') || 'image/png',
      base64: buf.toString('base64'),
      usedModel: imageModel || 'custom-image',
      revisedPrompt: styledPrompt,
    };
  }

  throw new Error('Custom provider did not return image data.');
}

// =========================================================================
// RESILIENT DUAL-PROVIDER + DETERMINISTIC FALLBACK STUDIO WRAPPERS
// =========================================================================

export function generateDeterministicFallbackBlog(
  rawTopic: string,
  preferredCategory = 'Business & Wealth',
  instructions = '',
  recentTitles: string[] = []
): GeneratedBlogDraft {
  const subject = extractCleanBlogSubject(rawTopic);
  const angleNote = recentTitles.some((t) => t.toLowerCase().includes(subject.toLowerCase()))
    ? 'A Practical Execution Framework'
    : 'Essential Principles & Modern Strategy';
  const title = `${subject}: ${angleNote}`.slice(0, 82);
  const category = preferredCategory || 'Business & Wealth';
  const slug = sanitizeSlug(title) || `ditya-editorial-${Date.now()}`;
  const instructionLine = instructions.trim()
    ? `\n\nEditorial Focus:\n${stripMarkdownFormatting(instructions.trim())}`
    : '';

  const content = [
    `${subject} represents one of the highest-leverage areas for founders, investors, and disciplined leaders seeking sustainable results without reactive noise.`,
    `At Ditya Group, our advisory model bridges structured analytical discipline with timeless strategic alignment. Rather than treating decisions as isolated events, high-trust organizations evaluate timing, structural clarity, and long-term compounding together.${instructionLine}`,
    `1. Establishing Clear Diagnostic Foundations\nBefore committing resources or expanding commitments around ${subject}, define objective benchmarks:\n• Clarify your 90-day outcome metric and risk boundary.\n• Audit existing habits or operational bottlenecks creating friction.\n• Separate noisy short-term sentiment from repeatable structural signals.`,
    `2. Harmonizing Execution Rhythm with Aligned Timing\nConsistency multiplies outcomes when strategy meets poised timing:\n• Schedule weekly strategic review blocks free from reactive interruptions.\n• Pair quantitative tracking with calm, centered judgment under market shifts.\n• Document lessons learned from each milestone so institutional clarity compounds.`,
    `3. Turning Insight into Measurable Everyday Momentum\nKnowledge alone rarely shifts outcomes without disciplined implementation. Start with one concrete adjustment today, review it after fourteen days, and refine your trajectory alongside experienced mentors.`,
    `Looking to apply ${subject} directly to your personal roadmap or enterprise strategy? Reach out to our advisory desk at groupditya@gmail.com to schedule a 1-on-1 discovery consultation.`,
  ].join('\n\n');

  const excerpt = `Explore how structured strategy, decisive execution, and aligned perspective elevate your results across ${subject}.`;
  const takeaways = [
    `Define objective 90-day success metrics before committing major capital or time to ${subject}.`,
    'Separate short-term market noise from repeatable structural fundamentals.',
    'Review outcomes weekly to compound clarity, discipline, and strategic confidence.',
    'Pair practical analytical governance with personalized mentorship for accelerated execution.',
  ];

  return {
    title,
    slug,
    category,
    readTime: '5 min read',
    authorName: 'Ditya Group Editorial',
    excerpt,
    content,
    takeaways,
    imagePrompt: `Cinematic wide editorial artwork representing ${subject}, emerald marble & warm gold accents, no text`,
    imageUrl: buildThemedSvgCoverDataUrl(title, category),
  };
}

export async function generateBlogWithSmartFallback(params: {
  config: AIConfigRecord | null;
  prompt: string;
  history?: ChatMessage[];
  activeBlogDraft?: GeneratedBlogDraft | null;
  recentTitles?: string[];
  preferredCategory?: string;
  instructions?: string;
  tokens?: Record<string, string>;
  newsContext?: BlogNewsUpdateItem[];
}): Promise<{ draft: GeneratedBlogDraft; usedModel: string; usedFallback: boolean }> {
  const {
    config,
    prompt,
    history = [],
    activeBlogDraft,
    recentTitles = [],
    preferredCategory,
    instructions,
    tokens = {},
    newsContext = [],
  } = params;

  const newsLines =
    newsContext.length > 0
      ? `\n\nOptional live market & industry wire headlines for timely context:\n${newsContext
          .slice(0, 4)
          .map((n) => `- ${n.title} (${n.source})`)
          .join('\n')}`
      : '';

  const tokenList = Object.keys(tokens);
  const tokenHint =
    tokenList.length > 0
      ? `\nAvailable dynamic platform variables you may naturally incorporate if relevant: ${tokenList
          .slice(0, 8)
          .map((t) => `{{${t}}}`)
          .join(', ')}`
      : '';

  const fullPrompt = `${prompt.trim()}${
    instructions?.trim() ? `\n\nAdditional style/editorial instructions: ${instructions.trim()}` : ''
  }${preferredCategory ? `\nPreferred category: ${preferredCategory}` : ''}${newsLines}${tokenHint}`;

  const finalizeDraft = (d: GeneratedBlogDraft): GeneratedBlogDraft => ({
    ...d,
    title: interpolateBlogTokens(d.title, tokens),
    excerpt: interpolateBlogTokens(d.excerpt, tokens),
    content: interpolateBlogTokens(d.content, tokens),
    takeaways: Array.isArray(d.takeaways)
      ? d.takeaways.map((t) => interpolateBlogTokens(t, tokens))
      : [],
  });

  const tryProvider = async (
    provider?: AIProvider,
    encryptedKey?: string,
    baseUrl?: string,
    textModel?: string,
    availModels?: string[]
  ) => {
    if (!provider || !encryptedKey) return null;
    const key = decryptSecret(encryptedKey);
    if (!key) return null;
    const res = await generateTextOrBlog({
      provider,
      apiKey: key,
      baseUrl,
      textModel: textModel || '',
      availableTextModels: availModels || [],
      mode: 'blog',
      prompt: fullPrompt,
      history,
      activeBlogDraft,
      recentTitles,
    });
    return res.blogDraft ? { draft: res.blogDraft, usedModel: res.usedModel } : null;
  };

  try {
    const primaryRes = await tryProvider(
      config?.provider,
      config?.encryptedApiKey,
      config?.baseUrl,
      config?.textModel,
      config?.availableTextModels
    );
    if (primaryRes) {
      return { ...primaryRes, draft: finalizeDraft(primaryRes.draft), usedFallback: false };
    }
  } catch (err) {
    console.warn('[AI Fallback] Primary provider failed, checking backup:', err);
  }

  try {
    const backupRes = await tryProvider(
      config?.backupProvider,
      config?.encryptedBackupApiKey,
      config?.backupBaseUrl,
      config?.backupTextModel
    );
    if (backupRes) {
      return { ...backupRes, draft: finalizeDraft(backupRes.draft), usedFallback: false };
    }
  } catch (err) {
    console.warn('[AI Fallback] Backup provider failed, using deterministic editorial engine:', err);
  }

  return {
    draft: finalizeDraft(
      generateDeterministicFallbackBlog(
        prompt,
        preferredCategory || 'Business & Wealth',
        instructions || '',
        recentTitles
      )
    ),
    usedModel: 'ditya-editorial-fallback',
    usedFallback: true,
  };
}

export async function generateCoverWithSmartFallback(params: {
  config: AIConfigRecord | null;
  title: string;
  category: string;
  imagePrompt?: string;
}): Promise<{ dataUrl: string; usedModel: string; isSvgFallback: boolean }> {
  const { config, title, category, imagePrompt } = params;
  const prompt =
    imagePrompt ||
    `Luxury editorial 16:9 cover artwork representing ${title}, deep emerald and warm gold accents, ultra-sharp, no text, no logos, no watermark`;

  const tryImgProvider = async (
    provider?: AIProvider,
    encryptedKey?: string,
    baseUrl?: string,
    imageModel?: string,
    availImgs?: string[]
  ) => {
    if (!provider || !encryptedKey) return null;
    const key = decryptSecret(encryptedKey);
    if (!key) return null;
    const res = await generateAIImage({
      provider,
      apiKey: key,
      baseUrl,
      imageModel: imageModel || '',
      availableImageModels: availImgs || [],
      prompt,
      aspectRatio: '16:9',
      style: 'Editorial luxury photography, dark emerald and warm gold accents, ultra-sharp, no text',
    });
    return {
      dataUrl: `data:${res.mimeType || 'image/png'};base64,${res.base64}`,
      usedModel: res.usedModel,
      isSvgFallback: false,
    };
  };

  try {
    const p = await tryImgProvider(
      config?.provider,
      config?.encryptedApiKey,
      config?.baseUrl,
      config?.imageModel,
      config?.availableImageModels
    );
    if (p) return p;
  } catch (err) {
    console.warn('[AI Image] Primary provider unavailable, trying backup:', err);
  }

  try {
    const b = await tryImgProvider(
      config?.backupProvider,
      config?.encryptedBackupApiKey,
      config?.backupBaseUrl,
      config?.backupImageModel
    );
    if (b) return b;
  } catch (err) {
    console.warn('[AI Image] Backup provider unavailable, generating SVG graphic cover:', err);
  }

  return {
    dataUrl: buildThemedSvgCoverDataUrl(title, category),
    usedModel: 'ditya-svg-cover',
    isSvgFallback: true,
  };
}

export async function generateQaQuestionsWithFallback(
  config: AIConfigRecord | null,
  subject: string
): Promise<{ questions: string[]; usedModel: string }> {
  const cleanSubject = extractCleanBlogSubject(subject);
  const prompt = `Generate exactly 6 realistic, searchable customer FAQ questions about: "${cleanSubject}" tailored for Ditya Group readers (executive consulting, wealth strategy, Vedic numerology/astrology, mathematics, or global business networking). Return ONLY valid JSON: { "questions": ["Q1?", "Q2?", "Q3?", "Q4?", "Q5?", "Q6?"] }`;

  const runChat = async (provider?: AIProvider, encKey?: string, baseUrl?: string, model?: string, avail?: string[]) => {
    if (!provider || !encKey) return null;
    const key = decryptSecret(encKey);
    if (!key) return null;
    const res = await generateTextOrBlog({
      provider,
      apiKey: key,
      baseUrl,
      textModel: model || '',
      availableTextModels: avail || [],
      mode: 'chat',
      prompt,
      history: [],
    });
    const parsed = extractJsonObject(res.assistantText);
    if (parsed && Array.isArray(parsed.questions)) {
      const qs = parsed.questions.map((q) => stripMarkdownFormatting(String(q || ''))).filter(Boolean).slice(0, 6);
      if (qs.length >= 3) return { questions: qs, usedModel: res.usedModel };
    }
    return null;
  };

  try {
    const r1 = await runChat(config?.provider, config?.encryptedApiKey, config?.baseUrl, config?.textModel, config?.availableTextModels);
    if (r1) return r1;
  } catch { /* fallback below */ }

  try {
    const r2 = await runChat(config?.backupProvider, config?.encryptedBackupApiKey, config?.backupBaseUrl, config?.backupTextModel);
    if (r2) return r2;
  } catch { /* deterministic below */ }

  return {
    usedModel: 'ditya-qa-fallback',
    questions: [
      `How does ${cleanSubject} create measurable advantages for founders and families?`,
      `What are the most common mistakes beginners make with ${cleanSubject}?`,
      `How long does it take to see real progress when applying ${cleanSubject}?`,
      `How do Ditya Group advisors combine modern analytics with traditional wisdom on ${cleanSubject}?`,
      `What first three steps should someone take this week to start with ${cleanSubject}?`,
      `When is the right time to book a 1-on-1 expert consultation for ${cleanSubject}?`,
    ],
  };
}

export async function generateQaAnswerWithFallback(
  config: AIConfigRecord | null,
  subject: string,
  question: string
): Promise<{ shortAnswer: string; detailedAnswer: string; usedModel: string }> {
  const cleanSubject = extractCleanBlogSubject(subject);
  const prompt = `Subject: "${cleanSubject}"\nCustomer Question: "${question}"\nWrite both a crisp 2-sentence shortAnswer and a structured 2-3 paragraph detailedAnswer (no ** markdown stars or code backticks). Return ONLY valid JSON: { "shortAnswer": "...", "detailedAnswer": "..." }`;

  const runChat = async (provider?: AIProvider, encKey?: string, baseUrl?: string, model?: string, avail?: string[]) => {
    if (!provider || !encKey) return null;
    const key = decryptSecret(encKey);
    if (!key) return null;
    const res = await generateTextOrBlog({
      provider,
      apiKey: key,
      baseUrl,
      textModel: model || '',
      availableTextModels: avail || [],
      mode: 'chat',
      prompt,
      history: [],
    });
    const parsed = extractJsonObject(res.assistantText);
    if (parsed && typeof parsed.shortAnswer === 'string' && typeof parsed.detailedAnswer === 'string') {
      return {
        shortAnswer: stripMarkdownFormatting(parsed.shortAnswer),
        detailedAnswer: stripMarkdownFormatting(parsed.detailedAnswer),
        usedModel: res.usedModel,
      };
    }
    return null;
  };

  try {
    const r1 = await runChat(config?.provider, config?.encryptedApiKey, config?.baseUrl, config?.textModel, config?.availableTextModels);
    if (r1) return r1;
  } catch { /* fallback */ }

  try {
    const r2 = await runChat(config?.backupProvider, config?.encryptedBackupApiKey, config?.backupBaseUrl, config?.backupTextModel);
    if (r2) return r2;
  } catch { /* deterministic */ }

  return {
    usedModel: 'ditya-qa-fallback',
    shortAnswer: `${question.replace(/\?+$/, '')} starts with diagnosing your baseline goals and implementing consistent, time-tested weekly checkpoints around ${cleanSubject}.`,
    detailedAnswer: `Addressing "${question}" requires balancing clear practical execution with long-term strategic alignment.\n\nStart by defining objective expectations for ${cleanSubject}, auditing current bottlenecks, and tracking one measurable indicator every week.\n\nFor tailored guidance, our Ditya Group advisory team (groupditya@gmail.com) helps personalize strategies across wealth, enterprise operations, and Vedic alignment.`,
  };
}
