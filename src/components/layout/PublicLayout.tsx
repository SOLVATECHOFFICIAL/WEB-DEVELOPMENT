import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { BrandLogo } from '../brand/BrandLogo';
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
    const baseClasses = mobile
      ? 'flex min-h-[44px] items-center rounded-lg px-3.5 text-sm font-medium text-[#172033] hover:bg-[#EFF6FF] hover:text-[#2563EB]'
      : 'text-sm font-medium text-[#64748B] hover:text-[#172033] transition-colors whitespace-nowrap shrink-0 underline-offset-4 hover:underline';

    if (isRouteLink) {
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
    }

    const hashTarget = item.href.slice(1);
    const resolvedHref = location.pathname === '/' ? hashTarget : item.href;

    return (
      <a
        key={item.href}
        href={resolvedHref}
        onClick={() => setMobileMenuOpen(false)}
        className={baseClasses}
      >
        {item.label}
      </a>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#172033]">
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:h-16 sm:px-6">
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

      <main key={location.pathname} className="animate-webdev-page flex-1">
        {children}
      </main>

      <footer className="border-t border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <BrandLogo to="/" size="sm" />
            <p className="text-sm text-[#64748B]">
              {PROGRAMME_BRAND.fullTitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[#64748B]">
            <a href="/#overview" className="hover:text-[#172033] transition-colors">
              Overview
            </a>
            <a href="/#benefits" className="hover:text-[#172033] transition-colors">
              Benefits
            </a>
            <a href="/#how-it-works" className="hover:text-[#172033] transition-colors">
              How It Works
            </a>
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
