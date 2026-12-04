import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { BrandLogo } from '../brand/BrandLogo';
import { ShareWebsiteButton } from '../common/ShareWebsiteButton';
import { InAppAppPrompt } from '../pwa/InAppAppPrompt';
import { PROGRAMME_BRAND, PUBLIC_NAV_LINKS } from '../../constants/programme';
import { useRegistrationStatus } from '../../hooks/useRegistrationStatus';

interface PublicLayoutProps {
  children: ReactNode;
}

export function PublicLayout({ children }: PublicLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const { loading: regStatusLoading, registrationOpen } =
    useRegistrationStatus();
  const registerTarget =
    !regStatusLoading && registrationOpen ? '/register' : '/login';
  const registerState =
    !regStatusLoading && registrationOpen
      ? undefined
      : { registrationClosedNotice: true };

  const renderNavLink = (item: (typeof PUBLIC_NAV_LINKS)[number], mobile = false) => {
    const isRouteLink = !item.href.startsWith('/#');
    const isCurrent = isRouteLink
      ? location.pathname === item.href
      : location.pathname === '/' && location.hash === item.href.slice(1);
    const baseClasses = mobile
      ? `flex min-h-[44px] items-center rounded-lg px-3.5 text-sm font-medium transition-colors ${
          isCurrent
            ? 'bg-[#EFF6FF] text-[#2563EB]'
            : 'text-[#172033] hover:bg-[#EFF6FF] hover:text-[#2563EB]'
        }`
      : `text-sm font-medium transition-colors whitespace-nowrap shrink-0 underline-offset-4 hover:underline ${
          isCurrent
            ? 'text-[#2563EB]'
            : 'text-[#64748B] hover:text-[#172033]'
        }`;

    if (isRouteLink) {
      return (
        <Link
          key={item.href}
          to={item.href}
          aria-current={isCurrent ? 'page' : undefined}
          onClick={() => setMobileMenuOpen(false)}
          className={baseClasses}
        >
          {item.label}
        </Link>
      );
    }

    const hashTarget = item.href.slice(1);

    if (location.pathname === '/') {
      return (
        <a
          key={item.href}
          href={hashTarget}
          onClick={() => setMobileMenuOpen(false)}
          className={baseClasses}
        >
          {item.label}
        </a>
      );
    }

    return (
      <Link
        key={item.href}
        to={item.href}
        onClick={() => setMobileMenuOpen(false)}
        className={baseClasses}
      >
        {item.label}
      </Link>
    );
  };

  return (
    <div className="flex min-h-screen w-full max-w-full flex-col overflow-x-clip bg-[#F8FAFC] text-[#172033]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#2563EB] focus:px-4 focus:py-2.5 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:h-16 sm:gap-6 sm:px-6">
          <BrandLogo to="/" size="md" />

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7"
          >
            {PUBLIC_NAV_LINKS.map((item) => renderNavLink(item))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <Link
              to={registerTarget}
              state={registerState}
              className="hidden sm:inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              Student Registration
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#172033] hover:bg-[#F8FAFC] md:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen ? (
          <div className="animate-webdev-menu border-t border-[#E2E8F0] bg-white px-4 py-3 md:hidden">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {PUBLIC_NAV_LINKS.map((item) => renderNavLink(item, true))}
              <Link
                to={registerTarget}
                state={registerState}
                onClick={() => setMobileMenuOpen(false)}
                className="mt-2 flex min-h-[44px] items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8]"
              >
                Student Registration
              </Link>
            </nav>
          </div>
        ) : null}
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        key={location.pathname}
        className="animate-webdev-page flex-1 min-w-0 w-full focus:outline-none"
      >
        <InAppAppPrompt variant="public" />
        {children}
      </main>

      <footer className="border-t border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5">
            <BrandLogo to="/" size="sm" />
            <p className="text-xs text-[#64748B]">
              {PROGRAMME_BRAND.name} · Smart Attendance Portal
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-[#64748B]">
            <Link to="/#overview" className="hover:text-[#172033] transition-colors">
              Overview
            </Link>
            <Link to="/about" className="hover:text-[#172033] transition-colors">
              About
            </Link>
            <Link to="/#features" className="hover:text-[#172033] transition-colors">
              Features
            </Link>
            <Link to="/#how-it-works" className="hover:text-[#172033] transition-colors">
              How It Works
            </Link>
            <Link
              to={registerTarget}
              state={registerState}
              className="hover:text-[#172033] transition-colors"
            >
              Student Registration
            </Link>
            <Link to="/login" className="hover:text-[#172033] transition-colors">
              Sign In
            </Link>
            <ShareWebsiteButton
              variant="outline"
              size="sm"
              label="Share"
              direction="up"
            />
          </div>
        </div>
        <div className="border-t border-[#E2E8F0] bg-[#F8FAFC]">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-4 text-xs text-[#64748B] sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <span>
              © {new Date().getFullYear()} {PROGRAMME_BRAND.name}. All rights reserved.
            </span>
            <span>{PROGRAMME_BRAND.fullTitle}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
