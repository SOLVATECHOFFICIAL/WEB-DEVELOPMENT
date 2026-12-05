import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  FileSpreadsheet,
  GraduationCap,
  KeyRound,
  LogOut,
  MapPin,
} from 'lucide-react';
import { PublicLayout } from '../components/layout/PublicLayout';
import { SeoHead } from '../components/seo/SeoHead';
import { ShareWebsiteButton } from '../components/common/ShareWebsiteButton';
import { AppLoadingScreen, WebdevMarkLoader } from '../components/ui/Loading';
import { useAuth } from '../context/authContext';
import { useRegistrationStatus } from '../hooks/useRegistrationStatus';

const ABOUT_CARDS = [
  {
    icon: GraduationCap,
    title: 'Academic Placement',
    description: 'College, Department, and Programme placement with WEBDEV IDs.',
  },
  {
    icon: MapPin,
    title: 'Physical GPS Check-In',
    description: 'Classroom radius validation for in-person classes.',
  },
  {
    icon: KeyRound,
    title: 'Online Session Codes',
    description: 'Time-bound 12-character codes for virtual classes.',
  },
  {
    icon: FileSpreadsheet,
    title: 'Audit & Exports',
    description: 'Attendance rates exported cleanly to CSV, Excel, and PDF.',
  },
] as const;

export function AboutPage() {
  const navigate = useNavigate();
  const {
    user,
    role,
    loading: authLoading,
    loadingProgress,
    signOutUser,
  } = useAuth();
  const { loading: regStatusLoading, registrationOpen } =
    useRegistrationStatus();
  const [signingOut, setSigningOut] = useState(false);

  const isSignedIn = !authLoading && Boolean(user && role);
  const dashboardPath = role === 'TEACHER_ADMIN' ? '/teacher' : '/student';

  if (authLoading) {
    return (
      <AppLoadingScreen
        message="Opening your account..."
        progress={loadingProgress}
      />
    );
  }

  if (isSignedIn) {
    return <Navigate to={dashboardPath} replace />;
  }

  const registerTarget =
    !regStatusLoading && registrationOpen ? '/register' : '/login';
  const registerState =
    !regStatusLoading && registrationOpen
      ? undefined
      : { registrationClosedNotice: true };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutUser();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <PublicLayout>
      <SeoHead
        title="About WEBDEV - Web Development Attendance"
        description="Smart Attendance Modern Classes — schedules, verified check-ins, and records."
        canonicalPath="/about"
      />

      <section className="bg-gradient-to-b from-[#EFF6FF]/90 via-[#F8FAFC]/60 to-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
          <div className="max-w-xl">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#2563EB]">
              Web Development Attendance
            </p>
            <h1 className="font-display mt-3 text-3xl font-extrabold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-4xl">
              Smart Attendance{' '}
              <span className="text-[#2563EB]">Modern Classes</span>
            </h1>
            <p className="mt-3 text-base font-medium leading-relaxed text-[#475569]">
              Schedules, verified check-ins, and cohort records in one portal.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              {isSignedIn ? (
                <>
                  <Link
                    to={dashboardPath}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white shadow-sm shadow-[#2563EB]/25 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
                  >
                    <span>Open Dashboard</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void handleSignOut()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-5 py-2.5 text-sm font-bold text-[#102A43] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#DC2626] hover:text-[#DC2626] disabled:pointer-events-none disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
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
                <>
                  <Link
                    to="/login"
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white shadow-sm shadow-[#2563EB]/25 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
                  >
                    <span>Sign In</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    to={registerTarget}
                    state={registerState}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-5 py-2.5 text-sm font-bold text-[#102A43] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB] hover:text-[#2563EB] whitespace-nowrap shrink-0"
                  >
                    Register
                  </Link>
                </>
              )}
              <ShareWebsiteButton path="/about" variant="outline" label="Share" />
            </div>
          </div>

          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ABOUT_CARDS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-[#E2E8F0] bg-white p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#93C5FD] hover:shadow-md"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h2 className="font-display mt-3.5 text-base font-bold text-[#102A43]">
                    {item.title}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#475569]">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}

