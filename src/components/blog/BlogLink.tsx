'use client';

import Link, { type LinkProps } from 'next/link';
import React from 'react';

type BlogLinkProps = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> &
  Pick<LinkProps, 'href' | 'prefetch' | 'replace' | 'scroll' | 'shallow'>;

const isStaticExport = process.env.NEXT_PUBLIC_STATIC_EXPORT === 'true';

function normalizeStaticHref(href: LinkProps['href']): string {
  const raw = typeof href === 'string' ? href : href.pathname || '/';
  if (!raw.startsWith('/blog/')) {
    return raw;
  }
  const match = raw.match(/^([^?#]+)(.*)$/);
  const pathPart = match ? match[1] : raw;
  const suffix = match ? match[2] : '';
  const withSlash = pathPart.endsWith('/') ? pathPart : `${pathPart}/`;
  return `${withSlash}${suffix}`;
}

/**
 * Blog article link compatible with both Next.js SSR and Hostinger static exports.
 * Uses a native anchor tag in static export mode so newly published dynamic slugs
 * bypass missing Next.js RSC .txt payloads and hit the PHP blog-shell route cleanly.
 */
export function BlogLink({
  href,
  prefetch,
  replace,
  scroll,
  shallow,
  children,
  ...anchorProps
}: BlogLinkProps) {
  if (isStaticExport) {
    return (
      <a href={normalizeStaticHref(href)} {...anchorProps}>
        {children}
      </a>
    );
  }

  return (
    <Link
      href={href}
      prefetch={prefetch}
      replace={replace}
      scroll={scroll}
      shallow={shallow}
      {...anchorProps}
    >
      {children}
    </Link>
  );
}
