import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import { BrandLogo } from '../brand/BrandLogo';
import { ShareWebsiteButton } from '../common/ShareWebsiteButton';
import { TopBarAppearanceControls } from '../theme/ThemeControls';
import { WebdevMarkLoader } from '../ui/Loading';
import { PROGRAMME_BRAND, PUBLIC_NAV_LINKS } from '../../constants/programme';
import { useAuth } from '../../context/authContext';
import { useRegistrationStatus } from '../../hooks/useRegistrationStatus';

interface PublicLayoutProps {
  children: ReactNode;
}

export function PublicLayout({ children }: PublicLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, role, loading: authLoading, signOutUser } = useAuth();
  const { loading: regStatusLoading, registrationOpen } =
    useRegistrationStatus();

  const isSignedIn = !authLoading && Boolean(user && role);
  const dashboardPath = role === 'TEACHER_ADMIN' ? '/teacher' : '/student';

  const registerTarget =
    !regStatusLoading && registrationOpen ? '/register' : '/login';
  const registerState =
    !regStatusLoading && registrationOpen
      ? undefined
      : { registrationClosedNotice: true };

  const visibleNavLinks = isSignedIn
    ? ([
        { label: 'Home', href: '/' },
        { label: 'About', href: '/about' },
        { label: 'Dashboard', href: dashboardPath },
      ] as const)
    : PUBLIC_NAV_LINKS;

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setMobileMenuOpen(false);
    try {
      await signOutUser();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  const renderNavLink = (
    item: { readonly label: string; readonly href: string },
    mobile = false
  ) => {
    const isCurrent = location.pathname === item.href;
    const baseClasses = mobile
      ? `flex min-h-[44px] items-center rounded-lg px-3.5 text-sm font-medium transition-colors ${
          isCurrent
            ? 'bg-[#EFF6FF] text-[#2563EB]'
            : 'text-[#172033] hover:bg-[#EFF6FF] hover:text-[#2563EB]'
        }`
      : `text-sm font-medium transition-colors whitespace-nowrap shrink-0 underline-offset-4 hover:underline ${
          isCurrent
            ? 'text-[#102A43]'
            : 'text-[#64748B] hover:text-[#102A43]'
        }`;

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
  };

  return (
    <div className="flex min-h-screen w-full max-w-full flex-col overflow-x-clip bg-white text-[#172033]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#2563EB] focus:px-4 focus:py-2.5 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-6 sm:px-6">
          <BrandLogo to="/" size="md" />

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7"
          >
            {visibleNavLinks.map((item) => renderNavLink(item))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <TopBarAppearanceControls />
            {isSignedIn ? (
              <>
                <Link
                  to={dashboardPath}
                  className="hidden sm:inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                >
                  Open Dashboard
                </Link>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                  className="hidden sm:inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-medium text-[#102A43] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {signingOut ? (
                    <WebdevMarkLoader size="xs" />
                  ) : (
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
                </button>
              </>
            ) : (
              <Link
                to={registerTarget}
                state={registerState}
                className="hidden sm:inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                Register
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#172033] hover:bg-[#F8FAFC] md:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen ? (
          <div className="animate-webdev-menu border-t border-[#E2E8F0] bg-white px-4 py-3 md:hidden">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {visibleNavLinks.map((item) => renderNavLink(item, true))}
              {isSignedIn ? (
                <>
                  <Link
                    to={dashboardPath}
                    onClick={() => setMobileMenuOpen(false)}
                    className="mt-2 flex min-h-[44px] items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8]"
                  >
                    Open Dashboard
                  </Link>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void handleSignOut()}
                    className="mt-1 flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-medium text-[#DC2626] hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                  >
                    {signingOut ? (
                      <WebdevMarkLoader size="xs" />
                    ) : (
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
                  </button>
                </>
              ) : (
                <Link
                  to={registerTarget}
                  state={registerState}
                  onClick={() => setMobileMenuOpen(false)}
                  className="mt-2 flex min-h-[44px] items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8]"
                >
                  Register
                </Link>
              )}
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
        {children}
      </main>

      <footer className="border-t border-[#E2E8F0] bg-[#F8FAFC]">
        <div className="mx-auto max-w-6xl px-4 py-7 sm:px-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
              <BrandLogo to="/" size="sm" />
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#102A43]">
                Web Development Attendance
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#2563EB]">
                West Africa Time
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-[#475569]">
              <Link to="/about" className="hover:text-[#102A43] transition-colors whitespace-nowrap">
                About
              </Link>
              {isSignedIn ? (
                <>
                  <Link
                    to={dashboardPath}
                    className="hover:text-[#102A43] transition-colors whitespace-nowrap"
                  >
                    Dashboard
                  </Link>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center gap-1.5 hover:text-[#102A43] transition-colors disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap cursor-pointer"
                  >
                    {signingOut ? <WebdevMarkLoader size="xs" /> : null}
                    <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
                  </button>
                </>
              ) : (
                <>
                  <Link to="/login" className="hover:text-[#102A43] transition-colors whitespace-nowrap">
                    Sign In
                  </Link>
                  <Link
                    to={registerTarget}
                    state={registerState}
                    className="hover:text-[#102A43] transition-colors whitespace-nowrap"
                  >
                    Register
                  </Link>
                </>
              )}
              <ShareWebsiteButton
                variant="outline"
                size="sm"
                label="Share"
                direction="up"
              />
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-1.5 border-t border-[#E2E8F0] pt-4 text-xs text-[#64748B] sm:flex-row sm:items-center sm:justify-between">
            <span>
              © {new Date().getFullYear()} {PROGRAMME_BRAND.name}
            </span>
            <span>Smart Attendance Modern Classes</span>
          </div>
        </div>
      </footer>

      {signingOut ? (
        <div
          role="status"
          aria-live="polite"
          className="animate-webdev-backdrop fixed inset-0 z-[120] flex flex-col items-center justify-center gap-3 bg-white/90 backdrop-blur-xs"
        >
          <WebdevMarkLoader size="lg" />
          <p className="font-display text-sm font-bold text-[#102A43]">
            Signing out...
          </p>
        </div>
      ) : null}
    </div>
  );
}
