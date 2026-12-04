import { Link } from 'react-router-dom';
import {
  ArrowRight,
  FileSpreadsheet,
  GraduationCap,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { PublicLayout } from '../components/layout/PublicLayout';
import { SeoHead } from '../components/seo/SeoHead';
import { ShareWebsiteButton } from '../components/common/ShareWebsiteButton';
import { PROGRAMME_BRAND } from '../constants/programme';
import { useRegistrationStatus } from '../hooks/useRegistrationStatus';

const PILLARS = [
  {
    index: '01.',
    title: 'Class Scheduling',
    detail:
      'Structured sessions published in West Africa Time (WAT) with clear start times, venues, and active attendance windows.',
  },
  {
    index: '02.',
    title: 'Attendance Verification',
    detail:
      'Physical classroom check-ins enforce high-accuracy GPS perimeter validation, while virtual classes verify 12-character codes.',
  },
  {
    index: '03.',
    title: 'Cohort Reporting',
    detail:
      'Real-time student standing summaries and exportable CSV, Excel, and PDF reports for formal academic review.',
  },
] as const;

const INSTITUTIONAL_STANDARDS = [
  {
    icon: GraduationCap,
    eyebrow: 'Academic Structure',
    title: 'Verified College, Department & Programme Placement',
    description:
      'Each student registration captures full academic placement across recognized Colleges, Departments, and Programmes. Approved students are assigned a sequential WEBDEV identifier (e.g. WEBDEV-00001).',
  },
  {
    icon: MapPin,
    eyebrow: 'Verification Controls',
    title: 'Physical GPS & Online Session Integrity',
    description:
      'Physical classes validate device coordinates against the configured lecture hall perimeter. Online sessions issue a single-window 12-character alphanumeric code shared by the session instructor.',
  },
  {
    icon: ShieldCheck,
    eyebrow: 'Programme Governance',
    title: 'Authorized Instructor Oversight',
    description: `Administrative control is restricted to up to ${PROGRAMME_BRAND.maxTeacherAccounts} verified Teacher Admins who oversee intake approvals, class scheduling, announcements, and attendance audits.`,
  },
  {
    icon: FileSpreadsheet,
    eyebrow: 'Audit & Exports',
    title: 'Standardized Export & Record Retention',
    description:
      'Attendance histories, per-class roll calls, and cumulative student attendance rates can be reviewed in-portal or exported cleanly to CSV, XLSX spreadsheets, and formatted PDF summaries.',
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
        description="Official overview of the WEBDEV Smart Attendance Management System."
        canonicalPath="/about"
      />

      <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-16">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#2563EB]">
            About {PROGRAMME_BRAND.name}
          </p>
          <h1 className="font-display mt-2 text-3xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-4xl">
            Institutional attendance infrastructure for structured skill cohorts.
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#475569]">
            {PROGRAMME_BRAND.fullTitle} manages participant onboarding, class
            timetables, verified attendance submissions, and academic reporting in
            a unified portal.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              to="/login"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              <span>Sign In</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to={registerTarget}
              state={registerState}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-5 py-2.5 text-sm font-medium text-[#102A43] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
            >
              Register
            </Link>
            <ShareWebsiteButton path="/about" variant="outline" label="Share" />
          </div>
        </div>

        <div className="mt-12 grid gap-8 border-t border-[#E2E8F0] pt-8 sm:grid-cols-3">
          {PILLARS.map((item) => (
            <div key={item.index}>
              <h2 className="font-display text-base font-semibold text-[#102A43]">
                <span className="mr-1.5 font-mono text-sm font-medium tabular-nums text-[#2563EB]">
                  {item.index}
                </span>
                {item.title}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">
                {item.detail}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-14 border-t border-[#E2E8F0] pt-12">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#2563EB]">
              Operational Standards
            </p>
            <h2 className="font-display mt-2 text-2xl font-bold tracking-tight text-[#102A43] [text-wrap:balance]">
              Governance, academic placement, and verification rules.
            </h2>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-2">
            {INSTITUTIONAL_STANDARDS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]/60 p-6"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#2563EB]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <p className="font-mono text-xs font-medium text-[#2563EB]">
                      {item.eyebrow}
                    </p>
                  </div>
                  <h3 className="font-display mt-4 text-lg font-semibold text-[#102A43]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#475569]">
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

