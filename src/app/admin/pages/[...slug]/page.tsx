import React from 'react';
import { PAGE_DEFINITIONS } from '@/lib/defaultPageContent';
import AdminPageEditorClient from './AdminPageEditorClient';

export const dynamic = 'force-dynamic';

export async function generateStaticParams() {
  return PAGE_DEFINITIONS.map((def) => ({
    slug: def.slug.split('/').filter(Boolean),
  }));
}

interface PageEditorProps {
  params: Promise<{ slug: string[] | string }>;
}

export default async function PageEditor({ params }: PageEditorProps) {
  const resolved = await params;
  const slug = Array.isArray(resolved.slug)
    ? resolved.slug.join('/')
    : resolved.slug || '';

  return <AdminPageEditorClient initialSlug={slug} />;
}
