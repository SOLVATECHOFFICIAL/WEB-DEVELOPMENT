import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Calendar,
  CheckCircle2,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { PublicLayout } from '../components/layout/PublicLayout';
import { SeoHead } from '../components/seo/SeoHead';
import { PRODUCTION_BASE_URL } from '../config/siteConfig';
import { ShareWebsiteButton } from '../components/common/ShareWebsiteButton';
import { Card } from '../components/ui/Card';
import { PROGRAMME_BRAND } from '../constants/programme';
import { useRegistrationStatus } from '../hooks/useRegistrationStatus';

const PLATFORM_PILLARS = [
  {
    icon: ShieldCheck,
    title: 'Verified Onboarding & Role Separation',
    description:
      'Students verify their email before instructor review and permanent Student ID assignment, while Teacher Admins oversee cohort operations in a separate workspace.',
  },
  {
    icon: MapPin,
    title: 'Dual-Mode Attendance Verification',
    description:
      'Physical sessions verify student presence inside the instructor-pinned classroom radius, while online sessions use timed 12-character attendance codes.',
  },
  {
    icon: Calendar,
    title: 'Centralized Scheduling & Updates',
    description:
      'Live schedules, venue coordinates, rescheduling notices, and official programme announcements update in real time across student and teacher portals.',
  },
  {
    icon: BarChart3,
    title: 'Auditable Reports & Exports',
    description:
      'Track attendance percentages, excused tags, subject breakdowns, and cohort trends with formatted CSV, Excel, and PDF exports.',
  },
] as const;

export function AboutPage() {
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
        title="About WEBDEV - Smart Attendance Management System"
        description="Learn how WEBDEV streamlines web development cohort onboarding, scheduled classes, GPS and online attendance verification, announcements, and reporting."
        canonicalPath="/about"
      />

      <section className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
          <div className="max-w-3xl">
            <p className="text-sm font-medium text-[#2563EB]">
              About {PROGRAMME_BRAND.name}
            </p>
            <h1 className="font-display mt-3 text-3xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-4xl">
              Smart attendance and cohort operations built for focused learning.
            </h1>
            <p className="mt-4 text-base leading-relaxed text-[#64748B] sm:text-lg">
              {PROGRAMME_BRAND.fullTitle} connects students and instructors in one workspace for scheduling, verified physical and virtual attendance, official announcements, and reliable academic reporting.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                to={registerTarget}
                state={registerState}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white transition-all duration-150 hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
              >
                <span>Student Portal</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <ShareWebsiteButton path="/about" variant="outline" align="left" />
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-[#2563EB]">Core Capabilities</p>
          <h2 className="font-display mt-2 text-2xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-3xl">
            Designed around accountability and simplicity.
          </h2>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          {PLATFORM_PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.title} padding="md">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="font-display mt-4 text-base font-semibold text-[#172033]">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">
                  {item.description}
                </p>
              </Card>
            );
          })}
        </div>

        <div className="mt-10 grid gap-5 lg:grid-cols-2">
          <Card padding="lg">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]">
                <Bell className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display text-lg font-semibold text-[#102A43]">
                  Public Portal & Programme Support
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#64748B]">
                  Prospective participants can check registration availability and sign in through the official portal at{' '}
                  <span className="font-mono text-xs font-medium text-[#172033]">
                    {PRODUCTION_BASE_URL}
                  </span>
                  . Approved students receive official schedule updates, notifications, and support contact details directly inside their Student Dashboard.
                </p>
              </div>
            </div>
          </Card>

          <Card padding="lg">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display text-lg font-semibold text-[#102A43]">
                  Privacy & Role-Based Access Control
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#64748B]">
                  Student dashboards, individual attendance records, and administrative statistics remain strictly protected behind authenticated accounts and server-enforced authorization—never exposed to search engines or public pages.
                </p>
              </div>
            </div>
          </Card>
        </div>
      </section>
    </PublicLayout>
  );
}
