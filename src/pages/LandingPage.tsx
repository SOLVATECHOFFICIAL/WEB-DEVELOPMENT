import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { PublicLayout } from '../components/layout/PublicLayout';
import { SeoHead } from '../components/seo/SeoHead';
import {
  DEFAULT_SOCIAL_DESCRIPTION,
  DEFAULT_SOCIAL_TITLE,
} from '../config/siteConfig';
import { ShareWebsiteButton } from '../components/common/ShareWebsiteButton';
import { Card } from '../components/ui/Card';
import { PROGRAMME_TRACKS } from '../constants/academicCatalogue';
import { PROGRAMME_BRAND } from '../constants/programme';
import { useRegistrationStatus } from '../hooks/useRegistrationStatus';

const PROGRAMME_BENEFITS = [
  {
    icon: Code2,
    title: 'Focused Web Tracks',
    description:
      'Structured frontend, backend, full-stack, and responsive UI training.',
  },
  {
    icon: Calendar,
    title: 'Clear Class Schedules',
    description:
      'Track upcoming sessions, delivery modes, and live class updates in one place.',
  },
  {
    icon: ClipboardCheck,
    title: 'Verified Attendance',
    description:
      'Check in during open attendance windows and review your session history anytime.',
  },
  {
    icon: Bell,
    title: 'Direct Announcements',
    description:
      'Stay updated with programme notices and alerts without scattered messages.',
  },
] as const;

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Register',
    description:
      'Create your student account and select your academic placement.',
  },
  {
    step: '02',
    title: 'Verify & Review',
    description:
      'Verify your email so programme instructors can review your application.',
  },
  {
    step: '03',
    title: 'Join Classes',
    description:
      'Access your dashboard for schedules, live classes, and attendance.',
  },
  {
    step: '04',
    title: 'Track Progress',
    description:
      'Follow your attendance record and cohort notices throughout the programme.',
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

  return (
    <PublicLayout>
      <SeoHead
        title={DEFAULT_SOCIAL_TITLE}
        description={DEFAULT_SOCIAL_DESCRIPTION}
        canonicalPath="/"
      />
      {/* Hero */}
      <section id="overview" className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto grid max-w-6xl items-stretch gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:py-20">
          <div className="flex flex-col justify-center lg:col-span-7">
            <p className="text-sm font-medium text-[#2563EB]">
              {PROGRAMME_BRAND.fullTitle}
            </p>
            <h1 className="font-display mt-3 max-w-2xl text-3xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-5xl sm:leading-[1.1]">
              Practical web development training in one workspace.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-[#64748B] sm:text-lg">
              Manage student onboarding, class schedules, attendance, and cohort announcements from one reliable portal.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                to={registerTarget}
                state={registerState}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-6 py-3 text-sm font-medium text-white shadow-xs transition-all duration-150 active:scale-[0.985] hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                <span>Register as Student</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to="/login"
                className="inline-flex min-h-[48px] items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-6 py-3 text-sm font-medium text-[#172033] transition-all duration-150 active:scale-[0.985] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                Sign In
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="flex h-full flex-col justify-between rounded-xl border border-[#E2E8F0] bg-[#102A43] p-6 text-white shadow-sm sm:p-8">
              <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-6">
                <img
                  src={PROGRAMME_BRAND.logoSrc}
                  alt={PROGRAMME_BRAND.logoAlt}
                  width={56}
                  height={56}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 rounded-xl object-cover bg-[#102A43]"
                />
                <div className="text-right">
                  <p className="font-display text-lg font-bold tracking-tight text-white">
                    {PROGRAMME_BRAND.name}
                  </p>
                  <p className="text-xs text-slate-300">
                    Skill Acquisition Platform
                  </p>
                </div>
              </div>

              <div className="my-7 space-y-4">
                <p className="text-sm leading-relaxed text-slate-200">
                  Built for hands-on web development cohorts—clear, fast, and focused on learning.
                </p>
                <ul className="space-y-2.5 text-sm text-slate-200">
                  <li className="flex items-center gap-2.5">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[#3B82F6]" aria-hidden="true" />
                    <span>Verified student onboarding and placement</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <Layers className="h-4 w-4 shrink-0 text-[#3B82F6]" aria-hidden="true" />
                    <span>Live class updates and session attendance</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3B82F6]" aria-hidden="true" />
                    <span>Works seamlessly on mobile, tablet, and desktop</span>
                  </li>
                </ul>
              </div>

              <div className="border-t border-white/10 pt-4 text-xs text-slate-300">
                Web Development Skill Acquisition Programme
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Benefits & Tracks */}
      <section id="benefits" className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-[#2563EB]">Programme Benefits</p>
          <h2 className="font-display mt-2 text-2xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-3xl">
            Built for clarity across every cohort.
          </h2>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          {PROGRAMME_BENEFITS.map((benefit) => {
            const Icon = benefit.icon;
            return (
              <Card key={benefit.title} padding="md" interactive>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="font-display mt-4 text-base font-semibold text-[#172033]">
                  {benefit.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">
                  {benefit.description}
                </p>
              </Card>
            );
          })}
        </div>

        <div className="mt-12 border-t border-[#E2E8F0] pt-10">
          <div>
            <p className="text-sm font-medium text-[#2563EB]">Learning Tracks</p>
            <h3 className="font-display mt-1 text-xl font-bold text-[#102A43]">
              Core Web Development Skills
            </h3>
          </div>

          <div className="mt-6 grid gap-5 md:grid-cols-2">
            {PROGRAMME_TRACKS.map((track, index) => (
              <Card key={track.id} padding="md" interactive className="flex flex-col justify-between">
                <div>
                  <p className="font-mono text-xs text-[#64748B] tabular-nums">
                    Track {String(index + 1).padStart(2, '0')}
                  </p>
                  <h4 className="font-display mt-2 text-base font-semibold text-[#172033]">
                    {track.title}
                  </h4>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">
                    {track.summary}
                  </p>
                </div>
                <div className="mt-4 border-t border-[#E2E8F0] pt-3.5 text-xs text-[#64748B]">
                  {track.focusAreas.join(' · ')}
                </div>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="border-y border-[#E2E8F0] bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-[#2563EB]">How It Works</p>
            <h2 className="font-display mt-2 text-2xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-3xl">
              From application to active cohort participation.
            </h2>
          </div>

          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {HOW_IT_WORKS_STEPS.map((item) => (
              <div key={item.step} className="border-t border-[#E2E8F0] pt-5">
                <p className="font-mono text-xs font-semibold tabular-nums text-[#2563EB]">
                  {item.step}
                </p>
                <h3 className="font-display mt-2 text-base font-semibold text-[#172033]">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-[#102A43] text-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-14 sm:px-6 md:flex-row md:items-center">
          <div className="max-w-xl">
            <h2 className="font-display text-2xl font-bold tracking-tight [text-wrap:balance]">
              Ready to join WEBDEV?
            </h2>
            <p className="mt-2 text-sm text-slate-300 sm:text-base">
              Submit your student registration or sign in to continue.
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
