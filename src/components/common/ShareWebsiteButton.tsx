import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  MessageCircle,
  Share2,
} from 'lucide-react';
import { useToast } from '../../context/toastContext';
import {
  DEFAULT_SOCIAL_DESCRIPTION,
  DEFAULT_SOCIAL_TITLE,
  getSiteBaseUrl,
} from '../../config/siteConfig';

interface ShareWebsiteButtonProps {
  variant?: 'primary' | 'outline' | 'dark';
  size?: 'sm' | 'md';
  path?: string;
  label?: string;
  direction?: 'down' | 'up';
  align?: 'left' | 'right' | 'auto';
  className?: string;
}

function buildWhatsAppShareUrl(
  url: string,
  title: string,
  description: string
): string {
  const message = `${title}\n${description}\n${url}`;
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function ShareWebsiteButton({
  variant = 'outline',
  size = 'md',
  path = '',
  label = 'Share Website',
  direction = 'down',
  align = 'auto',
  className = '',
}: ShareWebsiteButtonProps) {
  const { showToast } = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const normalizedPath =
    path && path !== '/'
      ? path.startsWith('/')
        ? path
        : `/${path}`
      : '';
  const shareUrl = `${getSiteBaseUrl()}${normalizedPath}`;
  const shareTitle = DEFAULT_SOCIAL_TITLE;
  const shareDescription = DEFAULT_SOCIAL_DESCRIPTION;
  const whatsappUrl = buildWhatsAppShareUrl(
    shareUrl,
    shareTitle,
    shareDescription
  );

  const canUseNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    if (!menuOpen) return undefined;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const handleCopyLink = async () => {
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
      showToast({
        tone: 'success',
        title: 'Website link copied',
        description: `${shareUrl} is ready to paste anywhere.`,
      });
    } else {
      showToast({
        tone: 'error',
        title: 'Unable to copy link',
        description: `Copy this URL manually: ${shareUrl}`,
      });
    }
    setMenuOpen(false);
  };

  const handleNativeShare = async () => {
    if (!canUseNativeShare) {
      setMenuOpen(true);
      return;
    }

    try {
      await navigator.share({
        title: shareTitle,
        text: shareDescription,
        url: shareUrl,
      });
      setMenuOpen(false);
      showToast({
        tone: 'success',
        title: 'Shared successfully',
        description: 'The WEBDEV website link was shared.',
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      setMenuOpen(true);
    }
  };

  const handleWhatsAppSelected = () => {
    setMenuOpen(false);
    showToast({
      tone: 'info',
      title: 'Opening WhatsApp share',
      description: 'Send the WEBDEV link preview to a contact or group.',
    });
  };

  const buttonClasses =
    variant === 'primary'
      ? 'bg-[#2563EB] text-white border border-[#2563EB] hover:bg-[#1D4ED8]'
      : variant === 'dark'
        ? 'border border-white/20 bg-white/10 text-white hover:bg-white/15'
        : 'border border-[#E2E8F0] bg-white text-[#172033] hover:bg-[#F8FAFC] hover:border-[#CBD5E1]';

  const sizeClasses =
    size === 'sm'
      ? 'min-h-[40px] px-3.5 py-2 text-xs'
      : 'min-h-[44px] px-4 py-2.5 text-sm';

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        className={`inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 cursor-pointer ${buttonClasses} ${sizeClasses}`}
      >
        <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
            menuOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {menuOpen ? (
        <div
          role="menu"
          aria-label="Share WEBDEV website options"
          className={`animate-webdev-menu absolute z-40 w-64 rounded-xl border border-[#E2E8F0] bg-white p-1.5 text-left shadow-lg ${
            direction === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
          } ${
            align === 'left'
              ? 'left-0'
              : align === 'right'
                ? 'right-0'
                : 'left-0 sm:left-auto sm:right-0'
          }`}
        >
          <div className="border-b border-[#E2E8F0] px-3 py-2">
            <p className="text-xs font-semibold text-[#102A43]">Share WEBDEV</p>
            <p className="mt-0.5 truncate font-mono text-[11px] text-[#64748B]">
              {shareUrl}
            </p>
          </div>

          <div className="space-y-0.5 py-1">
            {canUseNativeShare ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleNativeShare()}
                className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-[#172033] hover:bg-[#EFF6FF] hover:text-[#2563EB] cursor-pointer"
              >
                <Share2 className="h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
                <span>Share via Device</span>
              </button>
            ) : null}

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              role="menuitem"
              onClick={handleWhatsAppSelected}
              className="flex min-h-[42px] w-full items-center justify-between gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-[#172033] hover:bg-[#ECFDF5] hover:text-[#15803D]"
            >
              <span className="flex items-center gap-2.5">
                <MessageCircle
                  className="h-4 w-4 shrink-0 text-[#16A34A]"
                  aria-hidden="true"
                />
                <span>Share on WhatsApp</span>
              </span>
              <ExternalLink
                className="h-3.5 w-3.5 shrink-0 text-[#64748B]"
                aria-hidden="true"
              />
            </a>

            <button
              type="button"
              role="menuitem"
              onClick={() => void handleCopyLink()}
              className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-[#172033] hover:bg-[#F8FAFC] cursor-pointer"
            >
              {copied ? (
                <Check
                  className="h-4 w-4 shrink-0 text-[#16A34A]"
                  aria-hidden="true"
                />
              ) : (
                <Copy
                  className="h-4 w-4 shrink-0 text-[#64748B]"
                  aria-hidden="true"
                />
              )}
              <span>{copied ? 'Link Copied' : 'Copy Website Link'}</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
