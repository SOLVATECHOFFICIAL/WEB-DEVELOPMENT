import { useEffect } from 'react';
import {
  GITHUB_REPO_PUBLIC_CONFIG,
  resolveEnvThenRepoConfig,
} from '../../../shared/repoConfig';
import {
  DEFAULT_SOCIAL_DESCRIPTION,
  DEFAULT_SOCIAL_TITLE,
  getSiteBaseUrl,
} from '../../config/siteConfig';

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
    const baseUrl = getSiteBaseUrl();
    const socialImage = `${baseUrl}/og-image.png`;

    const normalizedPath = canonicalPath
      ? canonicalPath === '/'
        ? '/'
        : canonicalPath.startsWith('/')
          ? canonicalPath
          : `/${canonicalPath}`
      : null;

    const canonicalUrl = normalizedPath ? `${baseUrl}${normalizedPath}` : null;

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
    const socialUrl = noIndex ? baseUrl : canonicalUrl || baseUrl;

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
      socialImage
    );
    upsertMeta(
      'meta[property="og:image:secure_url"]',
      { property: 'og:image:secure_url' },
      socialImage
    );
    upsertMeta(
      'meta[property="og:image:alt"]',
      { property: 'og:image:alt' },
      socialTitle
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
      socialImage
    );
    upsertMeta(
      'meta[name="twitter:image:alt"]',
      { name: 'twitter:image:alt' },
      socialTitle
    );

    const verificationToken = resolveEnvThenRepoConfig(
      [import.meta.env.VITE_GOOGLE_SITE_VERIFICATION],
      GITHUB_REPO_PUBLIC_CONFIG.VITE_GOOGLE_SITE_VERIFICATION
    );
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
