import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CalendarClock,
  FileSpreadsheet,
  KeyRound,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import heroHallImage from '../assets/images/hero_university_hall_1796420743333.jpg';
import { PublicLayout } from '../components/layout/PublicLayout';
import { SeoHead } from '../components/seo/SeoHead';
import { ShareWebsiteButton } from '../components/common/ShareWebsiteButton';
import {
  DEFAULT_SOCIAL_DESCRIPTION,
  DEFAULT_SOCIAL_TITLE,
} from '../config/siteConfig';
import { useRegistrationStatus } from '../hooks/useRegistrationStatus';

const CORE_CAPABILITIES = [
  {
    index: '01.',
    icon: CalendarClock,
    title: 'Scheduled Timetables',
    description:
      'Active session windows in West Africa Time (WAT) with live status updates and lecture hall details.',
  },
  {
    index: '02.',
    icon: ShieldCheck,
    title: 'Verified Roll Call',
    description:
      'Every check-in is validated against classroom proximity or a single-session instructor code.',
  },
  {
    index: '03.',
    icon: FileSpreadsheet,
    title: 'Audit-Ready Exports',
    description:
      'Real-time student attendance rates and clean CSV, Excel, and PDF reports for academic review.',
  },
] as const;

const PARTICIPATION_STEPS = [
  {
    step: '01',
    title: 'Apply & Verify Email',
    description:
      'Submit your personal details and select your College, Department, and Programme, then confirm your email link.',
  },
  {
    step: '02',
    title: 'Instructor Review & Student ID',
    description:
      'Programme instructors verify your application and issue your official sequential WEBDEV Student ID.',
  },
  {
    step: '03',
    title: 'Check In & Track Attendance',
    description:
      'Mark attendance within open class windows via GPS verification or online session code and monitor your standing.',
  },
] as const;

export function LandingPage() {
  const { loading: regStatusLoading, registrationOpen } =
    useRegistrationStatus();
  const [heroImageError, setHeroImageError] = useState(false);

  const registerTarget =
    !regStatusLoading && registrationOpen ? '/register' : '/login';
  const registerState =
    !regStatusLoading && registrationOpen
      ? undefined
      : { registrationClosedNotice: true };

  return (
    <PublicLayout>
      <SeoHead
        title={DEFAULT_SOCIAL_TITLE}
        description={DEFAULT_SOCIAL_DESCRIPTION}
        canonicalPath="/"
      />

      {/* Hero Section */}
      <section className="mx-auto max-w-6xl px-4 pb-12 pt-8 sm:px-6 lg:pb-16 lg:pt-14">
        <div className="grid items-stretch gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="flex min-w-0 flex-col justify-center lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#2563EB]">
              Web Development Skill Acquisition Programme
            </p>
            <h1 className="font-display mt-3 text-4xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-[46px] sm:leading-[1.08]">
              Smart attendance for modern classes.
            </h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-[#475569]">
              Verified physical and online check-ins, structured class
              timetables, and official cohort attendance records in one institutional portal.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                to="/login"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white transition-all duration-150 active:scale-[0.985] hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                <span>Sign In</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to={registerTarget}
                state={registerState}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-5 py-2.5 text-sm font-medium text-[#102A43] transition-all duration-150 active:scale-[0.985] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                Register
              </Link>
              <ShareWebsiteButton variant="outline" size="md" label="Share" />
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[#E2E8F0] pt-4 text-xs text-[#64748B]">
              <span>Student &amp; Instructor Portals</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">Africa/Lagos (WAT)</span>
              <span aria-hidden="true">·</span>
              <Link
                to="/teacher/login"
                className="font-medium text-[#102A43] hover:text-[#2563EB] transition-colors"
              >
                Instructor Access
              </Link>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-7">
            <div className="relative h-full min-h-[240px] w-full overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#102A43] aspect-[16/10] lg:min-h-[380px]">
              {heroImageError ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#102A43] via-[#1E3A5F] to-[#1D4ED8] p-8 text-center text-white">
                  <Building2 className="h-10 w-10 text-blue-200" aria-hidden="true" />
                  <p className="font-display text-lg font-semibold">WEBDEV</p>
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

        {/* Core Capabilities Strip */}
        <div className="mt-12 grid gap-8 border-t border-[#E2E8F0] pt-8 sm:grid-cols-3 lg:mt-16 lg:pt-10">
          {CORE_CAPABILITIES.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.index} className="min-w-0">
                <div className="flex items-center gap-2 text-[#2563EB]">
                  <span className="font-mono text-xs font-semibold tabular-nums">
                    {item.index}
                  </span>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <h2 className="font-display mt-2 text-base font-semibold text-[#102A43]">
                  {item.title}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Asymmetric Bento Capability Showcase */}
      <section className="border-t border-[#E2E8F0] bg-[#F8FAFC] py-14 lg:py-18">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#2563EB]">
              Institutional Architecture
            </p>
            <h2 className="font-display mt-2 text-2xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-3xl">
              Built for verifiable attendance across physical and virtual rooms.
            </h2>
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-3">
            <div className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:p-8 lg:col-span-2">
              <div>
                <p className="font-mono text-xs font-medium text-[#2563EB]">
                  Dual-Mode Verification
                </p>
                <h3 className="font-display mt-2 text-xl font-semibold text-[#102A43]">
                  Classroom GPS Perimeter &amp; Online Session Codes
                </h3>
                <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-[#475569]">
                  Physical lectures verify student coordinates against the
                  assigned classroom perimeter in metres. Virtual sessions enforce
                  single-class 12-character alphanumeric codes distributed by
                  instructors during the active timetable window.
                </p>
              </div>

              <div className="mt-8 grid gap-4 border-t border-[#E2E8F0] pt-6 sm:grid-cols-2">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#2563EB]">
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#102A43]">
                      Physical Venue Check-In
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                      Configurable classroom radius and high-accuracy GPS sampling
                      prevent off-site submissions.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#2563EB]">
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#102A43]">
                      12-Character Online Codes
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                      Time-bound virtual verification codes matched directly to
                      the scheduled class window.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:p-8 lg:col-span-1">
              <div>
                <p className="font-mono text-xs font-medium text-[#2563EB]">
                  Governance &amp; Placement
                </p>
                <h3 className="font-display mt-2 text-xl font-semibold text-[#102A43]">
                  Role-Verified Access &amp; Student IDs
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[#475569]">
                  Every participant is placed within an official College,
                  Department, and Programme hierarchy and approved by an
                  authorized instructor before receiving a sequential WEBDEV ID.
                </p>
              </div>

              <dl className="mt-8 space-y-3 border-t border-[#E2E8F0] pt-5 text-xs">
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-[#64748B]">Student ID Format</dt>
                  <dd className="font-mono font-semibold text-[#102A43] tabular-nums">
                    WEBDEV-00001
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-[#64748B]">Academic Placement</dt>
                  <dd className="font-medium text-[#102A43]">
                    College · Dept · Programme
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-[#64748B]">Export Formats</dt>
                  <dd className="font-mono font-semibold text-[#102A43]">
                    CSV · XLSX · PDF
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </section>

      {/* 3-Step Participation Sequence */}
      <section className="bg-white py-14 lg:py-18">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#2563EB]">
                Onboarding Workflow
              </p>
              <h2 className="font-display mt-2 text-2xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-3xl">
                Three steps from registration to verified attendance.
              </h2>
            </div>
            <Link
              to="/about"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#2563EB] hover:underline whitespace-nowrap shrink-0"
            >
              <span>Read programme standards</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {PARTICIPATION_STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]/60 p-6"
              >
                <p className="font-mono text-sm font-semibold tabular-nums text-[#2563EB]">
                  {item.step}
                </p>
                <h3 className="font-display mt-3 text-base font-semibold text-[#102A43]">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#64748B]">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Closing Institutional CTA Band */}
      <section className="bg-[#102A43] py-14 text-white lg:py-16">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-blue-300">
              WEBDEV Academic Portal
            </p>
            <h2 className="font-display mt-2 text-2xl font-bold tracking-tight text-white [text-wrap:balance] sm:text-3xl">
              Ready to access your timetable and attendance record?
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-300">
              Sign in to an approved participant or instructor account, or
              submit a new student application when intake is open.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link
              to="/login"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              <span>Student Sign In</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to={registerTarget}
              state={registerState}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-500/70 bg-transparent px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/10 whitespace-nowrap shrink-0"
            >
              Register
            </Link>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}

