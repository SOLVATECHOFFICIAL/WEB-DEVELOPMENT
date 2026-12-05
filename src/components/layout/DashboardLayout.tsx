import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Calendar,
  CheckSquare,
  ChevronDown,
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Settings,
  User,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { BrandLogo } from '../brand/BrandLogo';
import { SeoHead } from '../seo/SeoHead';
import { TopBarAppearanceControls } from '../theme/ThemeControls';
import { STUDENT_NAV_ITEMS, TEACHER_NAV_ITEMS } from '../../constants/programme';
import { useAuth } from '../../context/authContext';
import { useMaintenanceMode } from '../../hooks/useMaintenanceMode';
import type { UserRole } from '../../types/programme';
import { Button } from '../ui/Button';
import { WebdevMarkLoader } from '../ui/Loading';

interface DashboardLayoutProps {
  role: UserRole;
  pageTitle: string;
  sectionLabel: string;
  unreadNotifications?: number;
  navigationLocked?: boolean;
  children: ReactNode;
}

function NavIcon({ name, className = 'h-4 w-4 shrink-0' }: { name: string; className?: string }) {
  const props = { className, 'aria-hidden': true as const };
  switch (name) {
    case 'calendar':
      return <Calendar {...props} />;
    case 'check-square':
      return <CheckSquare {...props} />;
    case 'clipboard-check':
      return <ClipboardCheck {...props} />;
    case 'megaphone':
      return <Megaphone {...props} />;
    case 'bell':
      return <Bell {...props} />;
    case 'bar-chart-3':
      return <BarChart3 {...props} />;
    case 'users':
      return <Users {...props} />;
    case 'user':
      return <User {...props} />;
    case 'settings':
      return <Settings {...props} />;
    default:
      return <LayoutDashboard {...props} />;
  }
}

export function DashboardLayout({
  role,
  pageTitle,
  sectionLabel,
  unreadNotifications = 0,
  navigationLocked = false,
  children,
}: DashboardLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  const { user, signOutUser } = useAuth();
  const { maintenanceMode } = useMaintenanceMode();
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = role === 'TEACHER_ADMIN' ? TEACHER_NAV_ITEMS : STUDENT_NAV_ITEMS;
  const roleLabel = role === 'TEACHER_ADMIN' ? 'Teacher Admin' : 'Student';
  const rootPath = role === 'TEACHER_ADMIN' ? '/teacher' : '/student';
  const notificationsPath = `${rootPath}/notifications`;
  const settingsPath =
    role === 'TEACHER_ADMIN' ? '/teacher/settings' : '/student/profile';

  const mobileBottomItems =
    role === 'TEACHER_ADMIN'
      ? TEACHER_NAV_ITEMS.filter((item) =>
          ['/teacher', '/teacher/participants', '/teacher/classes', '/teacher/settings'].includes(
            item.to
          )
        )
      : STUDENT_NAV_ITEMS.filter((item) =>
          ['/student', '/student/classes', '/student/attendance', '/student/profile'].includes(
            item.to
          )
        );

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(event.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
        setSidebarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setAccountMenuOpen(false);
    setSidebarOpen(false);
    try {
      await signOutUser();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between bg-white">
      <div>
        <div className="flex h-16 items-center justify-between border-b border-[#E2E8F0] px-5">
          <BrandLogo to={navigationLocked ? '' : rootPath} size="sm" />
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation drawer"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F8FAFC] lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label={`${roleLabel} navigation`} className="space-y-1 p-3">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === rootPath}
              tabIndex={navigationLocked ? -1 : undefined}
              aria-disabled={navigationLocked ? true : undefined}
              onClick={(event) => {
                if (navigationLocked) {
                  event.preventDefault();
                  return;
                }
                setSidebarOpen(false);
              }}
              className={({ isActive }) =>
                `flex min-h-[44px] items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm transition-colors ${
                  navigationLocked
                    ? 'pointer-events-none select-none grayscale opacity-45 text-[#64748B]'
                    : isActive
                      ? 'bg-[#EFF6FF] font-medium text-[#2563EB]'
                      : 'text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#172033]'
                }`
              }
            >
              <NavIcon name={item.icon} />
              <span className="truncate flex-1">{item.label}</span>
              {!navigationLocked && item.to === notificationsPath && unreadNotifications > 0 ? (
                <span className="inline-flex min-h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[#2563EB] px-1.5 text-[10px] font-semibold text-white tabular-nums">
                  {unreadNotifications > 999 ? '999+' : unreadNotifications}
                </span>
              ) : null}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="border-t border-[#E2E8F0] p-4">
        <div className="mb-3 space-y-0.5">
          <p className="text-xs font-medium text-[#172033] truncate">
            {user?.email ?? 'Not signed in'}
          </p>
          <p className="text-xs text-[#64748B]">{roleLabel}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          fullWidth
          loading={signingOut}
          disabled={signingOut}
          onClick={() => void handleSignOut()}
          className="justify-center"
        >
          {!signingOut ? (
            <LogOut className="h-4 w-4" aria-hidden="true" />
          ) : null}
          <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-clip bg-[#F8FAFC] text-[#172033]">
      <SeoHead
        title={`${sectionLabel} · ${roleLabel} · WEBDEV`}
        description="Authenticated WEBDEV portal workspace."
        noIndex
      />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#2563EB] focus:px-4 focus:py-2.5 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>
      <aside className="hidden w-64 shrink-0 border-r border-[#E2E8F0] bg-white lg:block">
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {sidebarOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="animate-webdev-backdrop fixed inset-0 bg-[#102A43]/40 backdrop-blur-[2px]"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-72 max-w-[85vw] border-r border-[#E2E8F0] bg-white shadow-xl">
            {renderSidebarContent()}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white/95 px-2.5 backdrop-blur-sm sm:h-16 sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open workspace navigation"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#172033] hover:bg-[#F8FAFC] lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="lg:hidden shrink-0">
              <BrandLogo to={navigationLocked ? '' : rootPath} size="sm" showWordmark={false} />
            </div>

            <div className="min-w-0">
              <div className="hidden items-center gap-2 text-xs text-[#64748B] sm:flex">
                <span>{roleLabel}</span>
                <span aria-hidden="true">/</span>
                <span className="truncate">{sectionLabel}</span>
              </div>
              <h1 className="font-display text-sm font-bold text-[#102A43] truncate sm:text-lg">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <TopBarAppearanceControls compact />
            <Link
              to={notificationsPath}
              tabIndex={navigationLocked ? -1 : undefined}
              aria-disabled={navigationLocked ? true : undefined}
              onClick={(event) => {
                if (navigationLocked) event.preventDefault();
              }}
              aria-label={
                unreadNotifications > 0
                  ? `Open notifications (${unreadNotifications} unread)`
                  : 'Open notifications'
              }
              className={`relative inline-flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#64748B] transition-colors ${
                navigationLocked
                  ? 'pointer-events-none select-none grayscale opacity-45'
                  : 'hover:bg-[#EFF6FF] hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]'
              }`}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {!navigationLocked && unreadNotifications > 0 ? (
                <span className="absolute -right-1 -top-1 inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#2563EB] px-1 text-[10px] font-semibold text-white tabular-nums">
                  {unreadNotifications > 999 ? '999+' : unreadNotifications}
                </span>
              ) : null}
            </Link>

            <div ref={accountMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                className="inline-flex min-h-[40px] sm:min-h-[44px] items-center gap-1.5 sm:gap-2 rounded-lg border border-[#E2E8F0] bg-white px-2 sm:px-3 py-1.5 text-xs font-medium text-[#172033] transition-colors hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] cursor-pointer"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#EFF6FF] text-[#2563EB]">
                  <User className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span className="hidden max-w-[160px] truncate sm:inline">
                  {user?.email ?? roleLabel}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
              </button>

              {accountMenuOpen ? (
                <div
                  role="menu"
                  className="animate-webdev-menu absolute right-0 mt-2 w-60 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-lg"
                >
                  <div className="border-b border-[#E2E8F0] px-3 py-2.5">
                    <p className="text-xs font-semibold text-[#172033] truncate">
                      {user?.email ?? 'Signed-in Account'}
                    </p>
                    <p className="mt-0.5 text-xs text-[#64748B]">{roleLabel}</p>
                  </div>

                  <div className="py-1">
                    <Link
                      to={settingsPath}
                      role="menuitem"
                      tabIndex={navigationLocked ? -1 : undefined}
                      aria-disabled={navigationLocked ? true : undefined}
                      onClick={(event) => {
                        if (navigationLocked) {
                          event.preventDefault();
                          return;
                        }
                        setAccountMenuOpen(false);
                      }}
                      className={`flex min-h-[40px] items-center gap-2.5 rounded-lg px-3 text-xs font-medium text-[#172033] ${
                        navigationLocked
                          ? 'pointer-events-none select-none grayscale opacity-45'
                          : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <Settings className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
                      <span>
                        {role === 'TEACHER_ADMIN'
                          ? 'Account & Settings'
                          : 'My Profile'}
                      </span>
                    </Link>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={signingOut}
                      onClick={() => void handleSignOut()}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-[#DC2626] hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                    >
                      {signingOut ? (
                        <WebdevMarkLoader size="xs" />
                      ) : (
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 min-w-0 w-full px-4 pt-5 pb-24 focus:outline-none sm:px-6 lg:px-8 lg:py-7"
        >
          <div
            key={location.pathname}
            className="animate-webdev-page mx-auto w-full max-w-6xl space-y-6"
          >
            {role === 'TEACHER_ADMIN' && maintenanceMode ? (
              <div
                role="status"
                className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5">
                  <Wrench
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                  <p className="leading-relaxed">
                    <span className="font-semibold">Maintenance Mode is active.</span>{' '}
                    Public and student portals currently display the scheduled maintenance notice while Sign In and the administrative workspace remain accessible.
                  </p>
                </div>
                {location.pathname !== '/teacher/settings' ? (
                  <Link
                    to="/teacher/settings"
                    className="inline-flex shrink-0 items-center justify-center rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Manage in Settings
                  </Link>
                ) : null}
              </div>
            ) : null}
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#E2E8F0] bg-white/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid grid-cols-4">
          {mobileBottomItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === rootPath}
              tabIndex={navigationLocked ? -1 : undefined}
              aria-disabled={navigationLocked ? true : undefined}
              onClick={(event) => {
                if (navigationLocked) {
                  event.preventDefault();
                }
              }}
              className={({ isActive }) =>
                `flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors ${
                  navigationLocked
                    ? 'pointer-events-none select-none grayscale opacity-45 text-[#64748B]'
                    : isActive
                      ? 'text-[#2563EB]'
                      : 'text-[#64748B] hover:text-[#172033]'
                }`
              }
            >
              <NavIcon name={item.icon} className="h-5 w-5" />
              <span className="truncate max-w-full">{item.label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      {signingOut ? (
        <div
          role="status"
          aria-live="polite"
          className="animate-webdev-backdrop fixed inset-0 z-[120] flex flex-col items-center justify-center gap-3 bg-[#F8FAFC]/90 backdrop-blur-xs"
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
