import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CalendarClock,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  MapPin,
} from 'lucide-react';
import heroHallImage from '../assets/images/hero_university_hall_1796420743333.jpg';
import { PublicLayout } from '../components/layout/PublicLayout';
import { SeoHead } from '../components/seo/SeoHead';
import { ShareWebsiteButton } from '../components/common/ShareWebsiteButton';
import { FirebaseConfigNotice } from '../components/common/FirebaseConfigNotice';
import { AppLoadingScreen, WebdevMarkLoader } from '../components/ui/Loading';
import {
  DEFAULT_SOCIAL_DESCRIPTION,
  DEFAULT_SOCIAL_TITLE,
} from '../config/siteConfig';
import { isFirebaseReady } from '../lib/firebase';
import { useAuth } from '../context/authContext';
import { useRegistrationStatus } from '../hooks/useRegistrationStatus';

const HIGHLIGHTS = [
  {
    index: '01',
    icon: MapPin,
    title: 'GPS & Code Check-In',
    description: 'Campus radius verification and 12-character online codes.',
  },
  {
    index: '02',
    icon: CalendarClock,
    title: 'Live Class Windows',
    description: 'Scheduled WAT sessions with clear open and close times.',
  },
  {
    index: '03',
    icon: FileSpreadsheet,
    title: 'Instant Exports',
    description: 'Cohort attendance records in CSV, Excel, and PDF.',
  },
] as const;

const STEPS = [
  { num: '01', label: 'Register & verify email' },
  { num: '02', label: 'Get your WEBDEV ID' },
  { num: '03', label: 'Mark class attendance' },
] as const;

export function LandingPage() {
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
  const [heroImageError, setHeroImageError] = useState(false);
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
    !isFirebaseReady || (!regStatusLoading && registrationOpen)
      ? '/register'
      : '/login';
  const registerState =
    !isFirebaseReady || (!regStatusLoading && registrationOpen)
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
        title={DEFAULT_SOCIAL_TITLE}
        description={DEFAULT_SOCIAL_DESCRIPTION}
        canonicalPath="/"
      />

      {/* Branded Hero */}
      <section className="bg-gradient-to-b from-[#EFF6FF]/90 via-[#F8FAFC]/60 to-white">
        <div className="mx-auto max-w-6xl px-4 pb-12 pt-8 sm:px-6 lg:pb-16 lg:pt-14">
          <FirebaseConfigNotice compact />
          <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-12">
            <div className="flex min-w-0 flex-col justify-center lg:col-span-5">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#2563EB]">
                Web Development Attendance
              </p>

              <h1 className="font-display mt-3 text-4xl font-extrabold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-[46px] sm:leading-[1.06]">
                Smart Attendance{' '}
                <span className="text-[#2563EB]">Modern Classes</span>
              </h1>

              <p className="mt-4 max-w-sm text-base font-medium leading-relaxed text-[#475569]">
                Verified check-ins, live schedules, and cohort records.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                {isSignedIn ? (
                  <>
                    <Link
                      to={dashboardPath}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white shadow-sm shadow-[#2563EB]/25 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#1D4ED8] active:scale-[0.985] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                    >
                      <span>Open Dashboard</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={() => void handleSignOut()}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-5 py-2.5 text-sm font-bold text-[#102A43] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#DC2626] hover:text-[#DC2626] active:scale-[0.985] disabled:pointer-events-none disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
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
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white shadow-sm shadow-[#2563EB]/25 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#1D4ED8] active:scale-[0.985] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                    >
                      <span>Sign In</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                    <Link
                      to={registerTarget}
                      state={registerState}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-5 py-2.5 text-sm font-bold text-[#102A43] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB] hover:text-[#2563EB] active:scale-[0.985] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                    >
                      Register
                    </Link>
                  </>
                )}
                <ShareWebsiteButton variant="outline" size="md" label="Share" />
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[#DBEAFE] pt-4 text-xs font-semibold text-[#64748B]">
                <span className="text-[#102A43]">Student &amp; Instructor Portal</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#2563EB]">West Africa Time</span>
              </div>
            </div>

            <div className="min-w-0 lg:col-span-7">
              <div className="relative h-full min-h-[230px] w-full overflow-hidden rounded-2xl border border-[#DBEAFE] bg-[#102A43] shadow-md aspect-[16/10] transition-transform duration-300 hover:shadow-lg lg:min-h-[360px]">
                {heroImageError ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#102A43] via-[#1E3A5F] to-[#2563EB] p-8 text-center text-white">
                    <Building2 className="h-10 w-10 text-blue-200" aria-hidden="true" />
                    <p className="font-display text-lg font-bold">
                      Web Development Attendance
                    </p>
                  </div>
                ) : (
                  <img
                    src={heroHallImage}
                    alt="Modern university lecture hall with oak desks and tall glass windows"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImageError(true)}
                    className="h-full w-full object-cover"
                  />
                )}
              </div>
            </div>
          </div>

          {/* 3 Compact Branded Highlight Cards */}
          <div className="mt-12 grid gap-4 sm:grid-cols-3 lg:mt-14">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.index}
                  className="rounded-2xl border border-[#E2E8F0] bg-white p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#93C5FD] hover:shadow-md"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#2563EB]">
                      {item.index}
                    </span>
                  </div>
                  <h2 className="font-display mt-4 text-base font-bold text-[#102A43]">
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

      {/* Bold Branded Navy & Blue Workflow Band */}
      <section className="bg-gradient-to-br from-[#102A43] via-[#102A43] to-[#1E3A8A] py-12 text-white lg:py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-lg">
              <div className="flex items-center gap-2 text-[#60A5FA]">
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                <p className="text-xs font-bold uppercase tracking-[0.12em]">
                  Web Development Attendance
                </p>
              </div>
              <h2 className="font-display mt-2 text-2xl font-extrabold tracking-tight text-white [text-wrap:balance] sm:text-3xl">
                Three quick steps to start.
              </h2>

              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                {STEPS.map((step) => (
                  <div
                    key={step.num}
                    className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-3 transition-colors duration-200 hover:bg-white/10"
                  >
                    <span className="font-mono text-xs font-bold tabular-nums text-[#60A5FA]">
                      {step.num}
                    </span>
                    <p className="mt-1 text-xs font-semibold text-slate-100">
                      {step.label}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {isSignedIn ? (
                <>
                  <Link
                    to={dashboardPath}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#3B82F6] whitespace-nowrap shrink-0"
                  >
                    <span>Open Dashboard</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void handleSignOut()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/20 disabled:pointer-events-none disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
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
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#3B82F6] whitespace-nowrap shrink-0"
                  >
                    <span>Sign In</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    to={registerTarget}
                    state={registerState}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/20 whitespace-nowrap shrink-0"
                  >
                    Register
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}

