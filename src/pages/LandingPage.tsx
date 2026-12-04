import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  KeyRound,
  MapPin,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { PublicLayout } from '../components/layout/PublicLayout';
import { SeoHead } from '../components/seo/SeoHead';
import {
  DEFAULT_SOCIAL_DESCRIPTION,
  DEFAULT_SOCIAL_TITLE,
} from '../config/siteConfig';
import { ShareWebsiteButton } from '../components/common/ShareWebsiteButton';
import { Button, Card } from '../components/ui';
import { useRegistrationStatus } from '../hooks/useRegistrationStatus';

type CheckInPreviewMode = 'physical' | 'online';
type PortalAudience = 'student' | 'teacher';

const ROLE_FEATURES: Record<
  PortalAudience,
  Array<{
    icon: typeof MapPin;
    title: string;
    detail: string;
  }>
> = {
  student: [
    {
      icon: MapPin,
      title: 'Fast Class Check-In',
      detail: 'Mark present using classroom GPS or your 12-character online code.',
    },
    {
      icon: Calendar,
      title: 'Live Class Timetable',
      detail: 'See active attendance windows, venues, and schedule changes.',
    },
    {
      icon: BarChart3,
      title: 'Personal Attendance Rate',
      detail: 'Check present, absent, and excused totals or export your report.',
    },
  ],
  teacher: [
    {
      icon: ClipboardCheck,
      title: 'Window & Code Controls',
      detail: 'Set classroom radius, open check-in windows, and generate online codes.',
    },
    {
      icon: ShieldCheck,
      title: 'Approvals & Corrections',
      detail: 'Approve students, assign IDs, and mark verified absences as excused.',
    },
    {
      icon: Bell,
      title: 'Alerts & Audit Exports',
      detail: 'Send class notices and export attendance sheets in CSV, Excel, or PDF.',
    },
  ],
};

const QUICK_STEPS = [
  {
    step: '01',
    title: 'Sign Up & Verify',
    detail: 'Create your account and get approved for your class portal.',
  },
  {
    step: '02',
    title: 'Join Active Class',
    detail: 'Open your dashboard when your class attendance window opens.',
  },
  {
    step: '03',
    title: 'Submit Attendance',
    detail: 'Verify GPS in class or enter the 12-character online code.',
  },
] as const;

export function LandingPage() {
  const { loading: regStatusLoading, registrationOpen } =
    useRegistrationStatus();
  const registerTarget =
    !regStatusLoading && registrationOpen ? '/register' : '/login';
  const registerState =
    !regStatusLoading && registrationOpen
      ? undefined
      : { registrationClosedNotice: true };

  // Interactive check-in preview state
  const [previewMode, setPreviewMode] =
    useState<CheckInPreviewMode>('physical');
  const [physicalDone, setPhysicalDone] = useState(false);
  const [sampleCode, setSampleCode] = useState('');
  const [codeStatus, setCodeStatus] = useState<'idle' | 'valid' | 'invalid'>(
    'idle'
  );

  // Interactive role switcher state
  const [audience, setAudience] = useState<PortalAudience>('student');

  const handlePreviewCodeSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = sampleCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    setCodeStatus(cleaned.length === 12 ? 'valid' : 'invalid');
  };

  return (
    <PublicLayout>
      <SeoHead
        title={DEFAULT_SOCIAL_TITLE}
        description={DEFAULT_SOCIAL_DESCRIPTION}
        canonicalPath="/"
      />

      {/* Hero + Interactive Check-In Preview */}
      <section id="overview" className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:py-16">
          <div className="min-w-0 lg:col-span-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2563EB]">
              Smart School Attendance
            </p>
            <h1 className="font-display mt-2.5 text-3xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-5xl sm:leading-[1.08]">
              Mark and track class attendance in seconds.
            </h1>
            <p className="mt-3.5 max-w-lg text-sm leading-relaxed text-[#64748B] sm:text-base">
              One portal for physical GPS check-ins, online 12-character attendance codes, class schedules, and reports.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                to="/login"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white shadow-xs transition-all duration-150 active:scale-[0.985] hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                <span>Open Attendance Portal</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to={registerTarget}
                state={registerState}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-5 py-2.5 text-sm font-medium text-[#172033] transition-all duration-150 active:scale-[0.985] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                Student Registration
              </Link>
              <ShareWebsiteButton variant="outline" size="md" />
            </div>
          </div>

          <div className="min-w-0 lg:col-span-6">
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#102A43] p-5 text-white shadow-sm sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <p className="text-xs font-medium text-slate-300">
                    Interactive Preview
                  </p>
                  <p className="font-display text-base font-semibold text-white">
                    Try the Check-In Flow
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="Check-in mode preview"
                  className="inline-flex rounded-lg bg-white/10 p-1"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewMode('physical')}
                    className={`min-h-[36px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      previewMode === 'physical'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-200 hover:text-white'
                    }`}
                  >
                    Physical GPS
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('online')}
                    className={`min-h-[36px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      previewMode === 'online'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-200 hover:text-white'
                    }`}
                  >
                    Online Code
                  </button>
                </div>
              </div>

              {previewMode === 'physical' ? (
                <div className="mt-5 space-y-4">
                  <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                        <MapPin className="h-4 w-4 text-[#60A5FA]" aria-hidden="true" />
                        <span>Classroom Location Check</span>
                      </span>
                      <span className="font-mono text-xs text-slate-300 tabular-nums">
                        50m radius
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-300">
                      Students inside the pinned classroom radius check in with one tap while the window is open.
                    </p>
                  </div>

                  {physicalDone ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-4 py-3 text-xs">
                      <span className="inline-flex items-center gap-2 font-medium text-emerald-200">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                        <span>Sample check-in verified · Marked Present</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setPhysicalDone(false)}
                        className="inline-flex items-center gap-1 font-medium text-white underline-offset-2 hover:underline cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reset</span>
                      </button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      fullWidth
                      onClick={() => setPhysicalDone(true)}
                    >
                      <MapPin className="h-4 w-4" aria-hidden="true" />
                      <span>Simulate Classroom Check-In</span>
                    </Button>
                  )}
                </div>
              ) : (
                <form onSubmit={handlePreviewCodeSubmit} className="mt-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="landing-sample-code"
                      className="text-xs font-medium text-slate-200"
                    >
                      Enter 12-Character Class Code
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setSampleCode('WEBDEV2026OK');
                        setCodeStatus('idle');
                      }}
                      className="text-xs font-medium text-[#93C5FD] hover:underline cursor-pointer"
                    >
                      Fill sample code
                    </button>
                  </div>

                  <div className="relative">
                    <KeyRound
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      id="landing-sample-code"
                      type="text"
                      maxLength={14}
                      value={sampleCode}
                      onChange={(e) => {
                        setSampleCode(e.target.value.toUpperCase());
                        setCodeStatus('idle');
                      }}
                      placeholder="WEBDEV2026OK"
                      className="block min-h-[44px] w-full rounded-lg border border-white/15 bg-white/10 pl-10 pr-4 py-2 text-center font-mono text-sm font-semibold tracking-[0.14em] text-white placeholder:text-slate-400 focus:border-[#60A5FA] focus:outline-none"
                    />
                  </div>

                  {codeStatus === 'valid' ? (
                    <div className="rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-200">
                      12-character format valid — real class codes verify instantly in your Student Portal.
                    </div>
                  ) : codeStatus === 'invalid' ? (
                    <div className="rounded-lg border border-amber-400/30 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-200">
                      Enter 12 letters/numbers (tap &ldquo;Fill sample code&rdquo; to test).
                    </div>
                  ) : null}

                  <Button type="submit" fullWidth>
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Test Code Check-In</span>
                  </Button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Student / Teacher Switcher */}
      <section id="features" className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2563EB]">
              Attendance Tools
            </p>
            <h2 className="font-display mt-1.5 text-2xl font-bold tracking-tight text-[#102A43]">
              Built for students and teachers.
            </h2>
          </div>

          <div
            role="group"
            aria-label="Choose portal view"
            className="inline-flex self-start rounded-lg border border-[#E2E8F0] bg-white p-1"
          >
            <button
              type="button"
              onClick={() => setAudience('student')}
              className={`min-h-[38px] rounded-md px-4 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                audience === 'student'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#64748B] hover:text-[#172033]'
              }`}
            >
              For Students
            </button>
            <button
              type="button"
              onClick={() => setAudience('teacher')}
              className={`min-h-[38px] rounded-md px-4 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                audience === 'teacher'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#64748B] hover:text-[#172033]'
              }`}
            >
              For Teachers
            </button>
          </div>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {ROLE_FEATURES[audience].map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.title} padding="md" interactive>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="font-display mt-3.5 text-base font-semibold text-[#172033]">
                  {item.title}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-[#64748B]">
                  {item.detail}
                </p>
              </Card>
            );
          })}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Link
            to={audience === 'student' ? '/login' : '/teacher/login'}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:underline"
          >
            <span>
              {audience === 'student'
                ? 'Go to Student Sign In'
                : 'Go to Teacher Sign In'}
            </span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Compact 3-Step Flow */}
      <section id="how-it-works" className="border-y border-[#E2E8F0] bg-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2563EB]">
              How It Works
            </p>
            <h2 className="font-display mt-1.5 text-2xl font-bold tracking-tight text-[#102A43]">
              Three steps to submit attendance.
            </h2>
          </div>

          <div className="mt-7 grid gap-5 sm:grid-cols-3">
            {QUICK_STEPS.map((item) => (
              <div key={item.step} className="border-t border-[#E2E8F0] pt-4">
                <p className="font-mono text-xs font-semibold tabular-nums text-[#2563EB]">
                  {item.step}
                </p>
                <h3 className="font-display mt-1.5 text-base font-semibold text-[#172033]">
                  {item.title}
                </h3>
                <p className="mt-1 text-sm text-[#64748B]">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Compact Bottom CTA */}
      <section className="bg-[#102A43] text-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-5 px-4 py-10 sm:px-6 md:flex-row md:items-center">
          <div>
            <h2 className="font-display text-xl font-bold tracking-tight sm:text-2xl">
              Ready to mark your attendance?
            </h2>
            <p className="mt-1 text-sm text-slate-300">
              Sign in or register to access your class schedule and check-in portal.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link
              to={registerTarget}
              state={registerState}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white transition-all duration-150 active:scale-[0.985] hover:bg-[#3B82F6] whitespace-nowrap shrink-0"
            >
              <span>Student Registration</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to="/login"
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-white/20 bg-white/10 px-5 py-2.5 text-sm font-medium text-white transition-all duration-150 active:scale-[0.985] hover:bg-white/15 whitespace-nowrap shrink-0"
            >
              Sign In
            </Link>
            <ShareWebsiteButton variant="dark" size="md" direction="up" />
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
