import type { ImagePreset } from '@/components/admin/AdminImageUpload';

export interface AdminBlogItem {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  takeaways?: string[];
  category: string;
  readTime: string;
  authorName: string;
  image: string;
  published: boolean;
  featured?: boolean;
  createdAt: string;
}

export const DEFAULT_BLOG_CATEGORIES = [
  'Ditya Astroverse',
  'Ancient Wisdom & Science',
  'Business & Wealth',
  'Vedic Mathematics',
  'Tech & Architecture',
  'Personal Growth & Mindset',
];

export const BLOG_IMAGE_PRESETS: ImagePreset[] = [
  { label: '🌐 Global Market Expansion', url: '/images/event-global.jpg' },
  { label: '🤝 Strategic Networking & Trusts', url: '/images/event-networking.jpg' },
  { label: '👑 Executive Leadership & Masterminds', url: '/images/event-leadership.jpg' },
  { label: '🔭 Corporate Vision & Growth', url: '/images/vision-wide.jpg' },
  { label: '🌿 Bay Leaf Ritual', url: '/images/blog-bay-leaf.jpg' },
  { label: '🧂 Crystal Salt Ritual', url: '/images/blog-crystal-salt.jpg' },
  { label: '🫖 Copper Water Remedy', url: '/images/blog-copper-water.jpg' },
  { label: '✨ Core Values Modern', url: '/images/core-values-modern.jpg' },
  { label: '🌟 Core Values Classic', url: '/images/core-values.jpg' },
  { label: '🚀 Hero Clean Banner', url: '/images/hero-banner-clean.jpg' },
  { label: '💎 Why Choose Us', url: '/images/why-choose-modern.jpg' },
  { label: '🏛️ Inner Banner Silk', url: '/images/inner-banner-bg.jpg' },
];

export interface PresetBlogTopic {
  label: string;
  topic: string;
  category: string;
  instructions?: string;
}

export const ONE_CLICK_PRESETS: PresetBlogTopic[] = [
  {
    label: 'Vedic Numerology & Wealth Timing',
    topic: 'How Vedic Numerology & Planetary Cycles Guide Strategic Wealth Decisions',
    category: 'Ditya Astroverse',
    instructions: 'Include practical business timing steps and a calm executive tone.',
  },
  {
    label: 'Global Expansion Playbook',
    topic: 'Cross-Border Business Expansion Playbook for Modern Indian Founders',
    category: 'Business & Wealth',
    instructions: 'Cover market entry, compliance trust, and local strategic partnerships.',
  },
  {
    label: 'Vedic Mathematics Mastery',
    topic: 'High-Speed Vedic Mathematics Techniques for Analytical Leaders & Students',
    category: 'Vedic Mathematics',
    instructions: 'Explain mental calculation clarity with relatable everyday examples.',
  },
  {
    label: 'Vedic Rituals & Executive Clarity',
    topic: 'Morning Vedic Rituals and Environmental Alignment for Focused Leadership',
    category: 'Ancient Wisdom & Science',
  },
  {
    label: 'AI-First Enterprise Operations',
    topic: 'Building Reliable Digital Systems That Combine Automation and Human Oversight',
    category: 'Tech & Architecture',
  },
  {
    label: 'Disciplined Long-Term Thinking',
    topic: 'The Architecture of Patience: Building Generational Wealth Without Burnout',
    category: 'Personal Growth & Mindset',
  },
];

export const QA_SUBJECT_PRESETS: string[] = [
  'Ditya Astroverse & Vedic Numerology Consultation',
  'Cross-Border Business Expansion & Global Networks',
  'Vedic Mathematics Programs & Speed Analytics',
  'Vedic Remedies & Home Energy Alignment',
  'Ditya Group Strategic Membership & Advisory',
];

export function toUrlSlug(val: string): string {
  return val
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .trim();
}
