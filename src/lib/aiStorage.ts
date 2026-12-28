import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { prisma } from '@/lib/prisma';

export type AIProvider = 'gemini' | 'openai' | 'openrouter' | 'custom';

export interface AIConfigRecord {
  provider: AIProvider;
  encryptedApiKey: string;
  keyHint: string;
  baseUrl?: string;
  textModel: string;
  imageModel: string;
  availableTextModels: string[];
  availableImageModels: string[];
  backupProvider?: AIProvider;
  encryptedBackupApiKey?: string;
  backupKeyHint?: string;
  backupBaseUrl?: string;
  backupTextModel?: string;
  backupImageModel?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface PublicAIConfig {
  configured: boolean;
  provider: AIProvider;
  keyHint: string;
  baseUrl?: string;
  textModel: string;
  imageModel: string;
  availableTextModels: string[];
  availableImageModels: string[];
  backupConfigured?: boolean;
  backupProvider?: AIProvider;
  backupKeyHint?: string;
  backupBaseUrl?: string;
  backupTextModel?: string;
  backupImageModel?: string;
  updatedAt: string | null;
}

export interface GeneratedBlogDraft {
  title: string;
  slug: string;
  category: string;
  readTime: string;
  authorName: string;
  excerpt: string;
  content: string;
  takeaways?: string[];
  imagePrompt?: string;
  imageUrl?: string;
  publishedSlug?: string;
  publishedBlogId?: string;
  publishedAt?: string;
}

export type SchedulerInterval = '6h' | '12h' | '24h' | '48h' | 'daily_9am' | 'custom';

export interface BlogFaqItem {
  question: string;
  answer: string;
}

export interface BlogNewsUpdateItem {
  title: string;
  source: string;
  url: string;
  publishedAt: string;
  summary?: string;
  sentiment?: 'positive' | 'neutral' | 'caution';
}

export interface BlogExtendedMeta {
  faqs?: BlogFaqItem[];
  newsUpdates?: BlogNewsUpdateItem[];
  sentiment?: 'bullish' | 'bearish' | 'neutral' | 'executive';
  updatedAt?: string;
}

export interface IntegrationsConfigRecord {
  encryptedFinnhubKey?: string;
  finnhubKeyHint?: string;
  encryptedAlphaVantageKey?: string;
  alphaVantageKeyHint?: string;
  rssFeedUrls: string[];
  enableNewsContextInAi: boolean;
  tokens: Record<string, string>;
  updatedAt: string;
}

export interface PublicIntegrationsConfig {
  finnhubConfigured: boolean;
  finnhubKeyHint: string;
  alphaVantageConfigured: boolean;
  alphaVantageKeyHint: string;
  rssFeedUrls: string[];
  enableNewsContextInAi: boolean;
  tokens: Record<string, string>;
  updatedAt: string | null;
}

export interface BlogSchedulerQueueItem {
  id: string;
  topic: string;
  instructions?: string;
  category?: string;
  scheduledFor?: string;
  status: 'PENDING' | 'PUBLISHED' | 'DRAFTED' | 'PAUSED' | 'FAILED';
  publishMode: 'publish' | 'draft';
  createdAt: string;
  completedAt?: string;
  publishedSlug?: string;
  error?: string;
}

export interface BlogSchedulerConfig {
  enabled: boolean;
  interval: SchedulerInterval;
  scheduleMode?: 'interval' | 'daily_times';
  intervalMinutes?: number;
  dailyTimes?: string[];
  timezoneOffsetMinutes?: number;
  hourlyNewsSync?: boolean;
  lastNewsSyncAt?: string | null;
  defaultCategory: string;
  publishMode: 'publish' | 'draft';
  autoTopicsPool: string[];
  queue: BlogSchedulerQueueItem[];
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  updatedAt?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  mode?: 'blog' | 'image' | 'chat';
  text: string;
  blogDraft?: GeneratedBlogDraft;
  imageUrl?: string;
  imageId?: string;
  imagePrompt?: string;
  aspectRatio?: string;
  createdAt: string;
}

export interface ChatSessionSummary {
  id: string;
  title: string;
  preview: string;
  messageCount: number;
  hasBlog: boolean;
  hasImage: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface StoredAIImage {
  id: string;
  mimeType: string;
  base64: string;
  prompt: string;
  createdAt: string;
}

export const AI_CONFIG_SLUG = 'admin_ai_config';
export const AI_CHAT_INDEX_SLUG = 'admin_ai_chat_index';
export const AI_CHAT_PREFIX = 'admin_ai_chat_';
export const AI_IMAGE_PREFIX = 'admin_ai_img_';
export const BLOG_SCHEDULER_SLUG = 'admin_blog_scheduler';
export const AI_INTEGRATIONS_SLUG = 'admin_ai_integrations';
export const BLOG_EXT_PREFIX = 'blog_ext_';

const CACHE_DIR = path.join(os.tmpdir(), 'ditya_ai_store');
const memoryStore = new Map<string, { data: unknown; expiry: number }>();
const MEMORY_TTL_MS = 1000 * 60 * 10; // 10 minutes

// Derive deterministic 32-byte encryption keys compatible across Node.js & Hostinger PHP
function getLegacyScryptKey(): Buffer {
  const secret =
    process.env.ADMIN_JWT_SECRET || 'fallback-secret-key-min-32-characters-long';
  return crypto.scryptSync(secret, 'ditya-ai-studio-v1-salt', 32);
}

function getPortablePbkdf2Key(): Buffer {
  const secret =
    process.env.ADMIN_JWT_SECRET || 'fallback-secret-key-min-32-characters-long';
  return crypto.pbkdf2Sync(secret, 'ditya-ai-studio-php-v1', 10000, 32, 'sha256');
}

/**
 * Encrypt sensitive strings (such as AI API keys) using portable AES-256-GCM
 * readable by both Node.js and Hostinger PHP 8.
 */
export function encryptSecret(plaintext: string): string {
  const key = getPortablePbkdf2Key();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `phpgcm:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypt AES-256-GCM payload back to plaintext (supports both phpgcm: and legacy scrypt format)
 */
export function decryptSecret(payload: string): string {
  if (!payload) return '';
  try {
    const parts = payload.split(':');
    let key: Buffer;
    let ivHex: string;
    let authTagHex: string;
    let encryptedHex: string;

    if (parts.length === 4 && parts[0] === 'phpgcm') {
      [, ivHex, authTagHex, encryptedHex] = parts;
      key = getPortablePbkdf2Key();
    } else if (parts.length === 3) {
      [ivHex, authTagHex, encryptedHex] = parts;
      key = getLegacyScryptKey();
    } else {
      return '';
    }

    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encryptedHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch (err) {
    console.error('[AI Storage] Failed to decrypt API key:', err);
    return '';
  }
}

/**
 * Create a safe non-sensitive display mask for an API key
 */
export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 10) return '••••••••••••';
  return `${trimmed.slice(0, 5)}••••••${trimmed.slice(-4)}`;
}

function ensureCacheDir() {
  try {
    if (!fs.existsSync(CACHE_DIR)) {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
    }
  } catch {
    // Ignore read-only environments
  }
}

function getCacheFilePath(slug: string): string {
  const safeName = slug.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(CACHE_DIR, `${safeName}.json`);
}

async function readRecord<T>(slug: string, forceRefresh = false): Promise<T | null> {
  const now = Date.now();
  if (!forceRefresh) {
    const mem = memoryStore.get(slug);
    if (mem && now < mem.expiry) {
      return mem.data as T;
    }
  }

  // Try database first
  if (process.env.DATABASE_URL) {
    try {
      const dbPromise = prisma.pageContent.findUnique({ where: { slug } });
      const timeoutPromise = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), 6000)
      );
      const row = await Promise.race([dbPromise, timeoutPromise]);
      if (row && row.data) {
        const parsed = JSON.parse(row.data) as T;
        memoryStore.set(slug, { data: parsed, expiry: Date.now() + MEMORY_TTL_MS });
        try {
          ensureCacheDir();
          fs.writeFileSync(getCacheFilePath(slug), row.data, 'utf-8');
        } catch {
          // Ignore fallback disk cache write errors
        }
        return parsed;
      }
    } catch (err) {
      console.error(`[AI Storage] DB read failed for "${slug}":`, err);
    }
  }

  // Fallback to local disk cache
  try {
    const filePath = getCacheFilePath(slug);
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as T;
      memoryStore.set(slug, { data: parsed, expiry: Date.now() + MEMORY_TTL_MS });
      return parsed;
    }
  } catch {
    // Ignore
  }

  return null;
}

async function writeRecord<T>(slug: string, title: string, data: T): Promise<void> {
  const jsonStr = JSON.stringify(data);
  memoryStore.set(slug, { data, expiry: Date.now() + MEMORY_TTL_MS });

  // Write local disk fallback immediately
  try {
    ensureCacheDir();
    fs.writeFileSync(getCacheFilePath(slug), jsonStr, 'utf-8');
  } catch {
    // Ignore
  }

  if (!process.env.DATABASE_URL) return;

  try {
    const dbPromise = prisma.pageContent.upsert({
      where: { slug },
      create: { slug, title, data: jsonStr },
      update: { title, data: jsonStr },
    });
    const timeoutPromise = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), 10000)
    );
    await Promise.race([dbPromise, timeoutPromise]);
  } catch (err) {
    console.error(`[AI Storage] DB write failed for "${slug}":`, err);
  }
}

async function deleteRecord(slug: string): Promise<void> {
  memoryStore.delete(slug);
  try {
    const filePath = getCacheFilePath(slug);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Ignore
  }

  if (!process.env.DATABASE_URL) return;

  try {
    const dbPromise = prisma.pageContent.delete({ where: { slug } });
    const timeoutPromise = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), 6000)
    );
    await Promise.race([dbPromise, timeoutPromise]);
  } catch {
    // Record may not exist in DB; safe to ignore
  }
}

// =========================================================================
// AI CONFIGURATION STORAGE
// =========================================================================

export async function getAIConfig(forceRefresh = false): Promise<AIConfigRecord | null> {
  return readRecord<AIConfigRecord>(AI_CONFIG_SLUG, forceRefresh);
}

export async function getPublicAIConfig(forceRefresh = false): Promise<PublicAIConfig> {
  const config = await getAIConfig(forceRefresh);
  if (!config || !config.encryptedApiKey) {
    return {
      configured: false,
      provider: 'gemini',
      keyHint: '',
      baseUrl: '',
      textModel: '',
      imageModel: '',
      availableTextModels: [],
      availableImageModels: [],
      backupConfigured: false,
      backupProvider: 'openai',
      backupKeyHint: '',
      backupBaseUrl: '',
      backupTextModel: '',
      backupImageModel: '',
      updatedAt: null,
    };
  }

  const backupDecrypted = config.encryptedBackupApiKey
    ? decryptSecret(config.encryptedBackupApiKey)
    : '';

  return {
    configured: true,
    provider: config.provider,
    keyHint: config.keyHint,
    baseUrl: config.baseUrl || '',
    textModel: config.textModel,
    imageModel: config.imageModel,
    availableTextModels: config.availableTextModels || [],
    availableImageModels: config.availableImageModels || [],
    backupConfigured: Boolean(backupDecrypted),
    backupProvider: config.backupProvider || 'openai',
    backupKeyHint: config.backupKeyHint || '',
    backupBaseUrl: config.backupBaseUrl || '',
    backupTextModel: config.backupTextModel || '',
    backupImageModel: config.backupImageModel || '',
    updatedAt: config.updatedAt,
  };
}

export async function saveAIConfig(config: AIConfigRecord): Promise<void> {
  await writeRecord(AI_CONFIG_SLUG, 'Admin AI Studio Configuration', config);
}

export async function clearAIConfig(): Promise<void> {
  await deleteRecord(AI_CONFIG_SLUG);
}

// =========================================================================
// CHAT HISTORY STORAGE
// =========================================================================

export async function listChatSessions(forceRefresh = false): Promise<ChatSessionSummary[]> {
  const list = await readRecord<ChatSessionSummary[]>(AI_CHAT_INDEX_SLUG, forceRefresh);
  if (!Array.isArray(list)) return [];
  return [...list].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export async function getChatSession(sessionId: string): Promise<ChatSession | null> {
  if (!sessionId) return null;
  const cleanId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return null;
  return readRecord<ChatSession>(`${AI_CHAT_PREFIX}${cleanId}`);
}

export async function saveChatSession(session: ChatSession): Promise<ChatSessionSummary> {
  const cleanId = session.id.replace(/[^a-zA-Z0-9_-]/g, '');
  const normalizedSession: ChatSession = {
    ...session,
    id: cleanId,
    updatedAt: new Date().toISOString(),
  };

  await writeRecord(
    `${AI_CHAT_PREFIX}${cleanId}`,
    `AI Chat: ${normalizedSession.title.slice(0, 80)}`,
    normalizedSession
  );

  // Update chat session index
  const existing = await listChatSessions();
  const lastMsg = normalizedSession.messages[normalizedSession.messages.length - 1];
  const previewText =
    lastMsg?.blogDraft?.title ||
    lastMsg?.text ||
    lastMsg?.imagePrompt ||
    'New conversation';

  const summary: ChatSessionSummary = {
    id: cleanId,
    title: normalizedSession.title || 'New AI Session',
    preview: previewText.slice(0, 120),
    messageCount: normalizedSession.messages.length,
    hasBlog: normalizedSession.messages.some((m) => Boolean(m.blogDraft)),
    hasImage: normalizedSession.messages.some((m) => Boolean(m.imageUrl || m.blogDraft?.imageUrl)),
    createdAt: normalizedSession.createdAt,
    updatedAt: normalizedSession.updatedAt,
  };

  const filtered = existing.filter((s) => s.id !== cleanId);
  const updatedList = [summary, ...filtered].slice(0, 100); // Retain up to 100 latest chats
  await writeRecord(AI_CHAT_INDEX_SLUG, 'Admin AI Chat Index', updatedList);

  return summary;
}

export async function deleteChatSession(sessionId: string): Promise<void> {
  const cleanId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return;

  // Delete referenced stored images for this session to keep DB clean
  const session = await getChatSession(cleanId);
  if (session) {
    const imgIds = new Set<string>();
    for (const msg of session.messages) {
      if (msg.imageId) imgIds.add(msg.imageId);
    }
    await Promise.all(
      Array.from(imgIds).map((imgId) => deleteRecord(`${AI_IMAGE_PREFIX}${imgId}`))
    );
  }

  await deleteRecord(`${AI_CHAT_PREFIX}${cleanId}`);

  const existing = await listChatSessions();
  const updatedList = existing.filter((s) => s.id !== cleanId);
  await writeRecord(AI_CHAT_INDEX_SLUG, 'Admin AI Chat Index', updatedList);
}

// =========================================================================
// GENERATED IMAGE STORAGE (SEPARATE ROWS TO KEEP CHAT JSON LIGHTWEIGHT)
// =========================================================================

export async function saveGeneratedImage(params: {
  mimeType: string;
  base64: string;
  prompt: string;
}): Promise<StoredAIImage> {
  const id = `img_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const record: StoredAIImage = {
    id,
    mimeType: params.mimeType || 'image/png',
    base64: params.base64,
    prompt: params.prompt,
    createdAt: new Date().toISOString(),
  };

  await writeRecord(`${AI_IMAGE_PREFIX}${id}`, `AI Image ${id}`, record);
  return record;
}

export async function getGeneratedImage(imageId: string): Promise<StoredAIImage | null> {
  const cleanId = imageId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return null;
  return readRecord<StoredAIImage>(`${AI_IMAGE_PREFIX}${cleanId}`);
}

// =========================================================================
// AUTO-POST BLOG SCHEDULER STORAGE
// =========================================================================

const DEFAULT_AUTO_TOPICS = [
  'How Vedic Numerology Aligns Founder Decisions with High-Growth Cycles',
  'Building High-Trust Global Partnerships Across Emerging Markets',
  'Disciplined Capital Allocation Principles for Long-Term Wealth Creation',
  'Vedic Mathematics Speed Techniques for Executive Quantitative Thinking',
  'Designing Calm Focus & Decision Clarity in Volatile Financial Markets',
  'Vastu & Spatial Alignment Strategies for Modern Leadership Offices',
];

export async function getBlogSchedulerConfig(forceRefresh = false): Promise<BlogSchedulerConfig> {
  const stored = await readRecord<BlogSchedulerConfig>(BLOG_SCHEDULER_SLUG, forceRefresh);
  if (stored && typeof stored === 'object') {
    const rawMins = Number(stored.intervalMinutes || 0);
    const intervalMinutes =
      rawMins >= 5 && rawMins <= 10080
        ? rawMins
        : stored.interval === '6h'
        ? 360
        : stored.interval === '12h'
        ? 720
        : stored.interval === '48h'
        ? 2880
        : 1440;
    return {
      enabled: Boolean(stored.enabled),
      interval: stored.interval || '24h',
      scheduleMode: stored.scheduleMode === 'daily_times' ? 'daily_times' : 'interval',
      intervalMinutes,
      dailyTimes:
        Array.isArray(stored.dailyTimes) && stored.dailyTimes.length > 0
          ? stored.dailyTimes
          : ['09:00'],
      timezoneOffsetMinutes:
        typeof stored.timezoneOffsetMinutes === 'number'
          ? stored.timezoneOffsetMinutes
          : 330,
      hourlyNewsSync: stored.hourlyNewsSync !== false,
      lastNewsSyncAt: stored.lastNewsSyncAt || null,
      defaultCategory: stored.defaultCategory || 'Business & Wealth',
      publishMode: stored.publishMode === 'draft' ? 'draft' : 'publish',
      autoTopicsPool:
        Array.isArray(stored.autoTopicsPool) && stored.autoTopicsPool.length > 0
          ? stored.autoTopicsPool
          : DEFAULT_AUTO_TOPICS,
      queue: Array.isArray(stored.queue) ? stored.queue : [],
      lastRunAt: stored.lastRunAt || null,
      nextRunAt: stored.nextRunAt || null,
      updatedAt: stored.updatedAt,
    };
  }
  return {
    enabled: false,
    interval: '24h',
    scheduleMode: 'interval',
    intervalMinutes: 1440,
    dailyTimes: ['09:00'],
    timezoneOffsetMinutes: 330,
    hourlyNewsSync: true,
    lastNewsSyncAt: null,
    defaultCategory: 'Business & Wealth',
    publishMode: 'publish',
    autoTopicsPool: DEFAULT_AUTO_TOPICS,
    queue: [],
    lastRunAt: null,
    nextRunAt: null,
  };
}

export async function saveBlogSchedulerConfig(config: BlogSchedulerConfig): Promise<BlogSchedulerConfig> {
  const updated: BlogSchedulerConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };
  await writeRecord(BLOG_SCHEDULER_SLUG, 'Admin Blog Auto-Scheduler', updated);
  return updated;
}

// =========================================================================
// INTEGRATIONS (FINNHUB, ALPHA VANTAGE, RSS FEEDS) & DYNAMIC TOKENS
// =========================================================================

const DEFAULT_RSS_FEEDS = [
  'https://feeds.finance.yahoo.com/rss/2.0/headline?s=^GSPC,^NSEI&region=US&lang=en-US',
];

const DEFAULT_PLATFORM_TOKENS: Record<string, string> = {
  company_name: 'Ditya Group',
  advisory_email: 'groupditya@gmail.com',
  primary_domain: 'https://www.dityagroup.com',
  consultation_cta: 'Book an Executive Consultation',
  market_benchmark: 'S&P 500 & Nifty 50',
};

export async function getIntegrationsConfig(
  forceRefresh = false
): Promise<IntegrationsConfigRecord> {
  const stored = await readRecord<IntegrationsConfigRecord>(
    AI_INTEGRATIONS_SLUG,
    forceRefresh
  );
  if (stored && typeof stored === 'object') {
    return {
      encryptedFinnhubKey: stored.encryptedFinnhubKey,
      finnhubKeyHint: stored.finnhubKeyHint,
      encryptedAlphaVantageKey: stored.encryptedAlphaVantageKey,
      alphaVantageKeyHint: stored.alphaVantageKeyHint,
      rssFeedUrls:
        Array.isArray(stored.rssFeedUrls) && stored.rssFeedUrls.length > 0
          ? stored.rssFeedUrls
          : DEFAULT_RSS_FEEDS,
      enableNewsContextInAi: stored.enableNewsContextInAi !== false,
      tokens: {
        ...DEFAULT_PLATFORM_TOKENS,
        ...(stored.tokens && typeof stored.tokens === 'object' ? stored.tokens : {}),
      },
      updatedAt: stored.updatedAt || new Date().toISOString(),
    };
  }
  return {
    rssFeedUrls: DEFAULT_RSS_FEEDS,
    enableNewsContextInAi: true,
    tokens: { ...DEFAULT_PLATFORM_TOKENS },
    updatedAt: '',
  };
}

export async function getPublicIntegrationsConfig(
  forceRefresh = false
): Promise<PublicIntegrationsConfig> {
  const rec = await getIntegrationsConfig(forceRefresh);
  return {
    finnhubConfigured: Boolean(rec.encryptedFinnhubKey),
    finnhubKeyHint: rec.finnhubKeyHint || '',
    alphaVantageConfigured: Boolean(rec.encryptedAlphaVantageKey),
    alphaVantageKeyHint: rec.alphaVantageKeyHint || '',
    rssFeedUrls: rec.rssFeedUrls,
    enableNewsContextInAi: rec.enableNewsContextInAi,
    tokens: rec.tokens,
    updatedAt: rec.updatedAt || null,
  };
}

export async function saveIntegrationsConfig(
  config: IntegrationsConfigRecord
): Promise<IntegrationsConfigRecord> {
  const next: IntegrationsConfigRecord = {
    ...config,
    updatedAt: new Date().toISOString(),
  };
  await writeRecord(AI_INTEGRATIONS_SLUG, 'Admin AI Integrations & Tokens', next);
  return next;
}

export async function getBlogExtendedMeta(
  slug: string,
  forceRefresh = false
): Promise<BlogExtendedMeta> {
  const cleanSlug = slug.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 110);
  if (!cleanSlug) return {};
  const rec = await readRecord<BlogExtendedMeta>(
    `${BLOG_EXT_PREFIX}${cleanSlug}`,
    forceRefresh
  );
  return rec && typeof rec === 'object' ? rec : {};
}

export async function saveBlogExtendedMeta(
  slug: string,
  patch: Partial<BlogExtendedMeta>
): Promise<BlogExtendedMeta> {
  const cleanSlug = slug.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 110);
  if (!cleanSlug) return {};
  const cur = await getBlogExtendedMeta(slug, true);
  const next: BlogExtendedMeta = {
    ...cur,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  await writeRecord(`${BLOG_EXT_PREFIX}${cleanSlug}`, `Blog Meta: ${slug.slice(0, 80)}`, next);
  return next;
}

export async function deleteBlogExtendedMeta(slug: string): Promise<void> {
  const cleanSlug = slug.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 110);
  if (!cleanSlug) return;
  await deleteRecord(`${BLOG_EXT_PREFIX}${cleanSlug}`);
}
