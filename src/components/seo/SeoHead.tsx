import { useEffect } from 'react';

export const PRODUCTION_BASE_URL = 'https://webdev.vercel.app';
export const DEFAULT_SOCIAL_TITLE =
  'WEBDEV - Smart Attendance Management System';
export const DEFAULT_SOCIAL_DESCRIPTION =
  'A modern digital platform for managing attendance, classes, students, teachers and attendance reports.';
export const DEFAULT_SOCIAL_IMAGE = `${PRODUCTION_BASE_URL}/og-image.png`;

interface SeoHeadProps {
  title?: string;
  description?: string;
  canonicalPath?: string;
  noIndex?: boolean;
}

function upsertMeta(
  selector: string,
  attributes: Record<string, string>,
  content: string
) {
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement('meta');
    for (const [key, value] of Object.entries(attributes)) {
      element.setAttribute(key, value);
    }
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
}

function upsertCanonical(href: string | null) {
  const existing = document.head.querySelector<HTMLLinkElement>(
    'link[rel="canonical"]'
  );
  if (!href) {
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    existing.setAttribute('href', href);
    return;
  }
  const link = document.createElement('link');
  link.setAttribute('rel', 'canonical');
  link.setAttribute('href', href);
  document.head.appendChild(link);
}

export function SeoHead({
  title = DEFAULT_SOCIAL_TITLE,
  description = DEFAULT_SOCIAL_DESCRIPTION,
  canonicalPath,
  noIndex = false,
}: SeoHeadProps) {
  useEffect(() => {
    document.title = title;

    const normalizedPath = canonicalPath
      ? canonicalPath === '/'
        ? '/'
        : canonicalPath.startsWith('/')
          ? canonicalPath
          : `/${canonicalPath}`
      : null;

    const canonicalUrl = normalizedPath
      ? `${PRODUCTION_BASE_URL}${normalizedPath}`
      : null;

    upsertMeta('meta[name="description"]', { name: 'description' }, description);
    upsertMeta(
      'meta[name="robots"]',
      { name: 'robots' },
      noIndex ? 'noindex, nofollow, noarchive' : 'index, follow'
    );

    upsertCanonical(noIndex ? null : canonicalUrl);

    // Keep social metadata strictly non-PII and aligned with production base URL
    const socialTitle = noIndex ? DEFAULT_SOCIAL_TITLE : title;
    const socialDescription = noIndex
      ? DEFAULT_SOCIAL_DESCRIPTION
      : description;
    const socialUrl = noIndex
      ? PRODUCTION_BASE_URL
      : canonicalUrl || PRODUCTION_BASE_URL;

    upsertMeta(
      'meta[property="og:type"]',
      { property: 'og:type' },
      'website'
    );
    upsertMeta(
      'meta[property="og:site_name"]',
      { property: 'og:site_name' },
      'WEBDEV'
    );
    upsertMeta(
      'meta[property="og:title"]',
      { property: 'og:title' },
      socialTitle
    );
    upsertMeta(
      'meta[property="og:description"]',
      { property: 'og:description' },
      socialDescription
    );
    upsertMeta(
      'meta[property="og:url"]',
      { property: 'og:url' },
      socialUrl
    );
    upsertMeta(
      'meta[property="og:image"]',
      { property: 'og:image' },
      DEFAULT_SOCIAL_IMAGE
    );

    upsertMeta(
      'meta[name="twitter:card"]',
      { name: 'twitter:card' },
      'summary_large_image'
    );
    upsertMeta(
      'meta[name="twitter:title"]',
      { name: 'twitter:title' },
      socialTitle
    );
    upsertMeta(
      'meta[name="twitter:description"]',
      { name: 'twitter:description' },
      socialDescription
    );
    upsertMeta(
      'meta[name="twitter:image"]',
      { name: 'twitter:image' },
      DEFAULT_SOCIAL_IMAGE
    );

    const verificationToken = (
      import.meta.env.VITE_GOOGLE_SITE_VERIFICATION as string | undefined
    )?.trim();
    if (verificationToken && !noIndex) {
      upsertMeta(
        'meta[name="google-site-verification"]',
        { name: 'google-site-verification' },
        verificationToken
      );
    }
  }, [title, description, canonicalPath, noIndex]);

  return null;
}
