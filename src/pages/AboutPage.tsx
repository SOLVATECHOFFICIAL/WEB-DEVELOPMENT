import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { PublicLayout } from '../components/layout/PublicLayout';
import { SeoHead } from '../components/seo/SeoHead';
import { ShareWebsiteButton } from '../components/common/ShareWebsiteButton';
import { useRegistrationStatus } from '../hooks/useRegistrationStatus';

const PILLARS = [
  {
    index: '01.',
    title: 'Class Scheduling',
    detail: 'Structured sessions with clear start times, venues, and active windows.',
  },
  {
    index: '02.',
    title: 'Attendance Verification',
    detail: 'Reliable physical and online check-in tracking recorded in real time.',
  },
  {
    index: '03.',
    title: 'Cohort Reporting',
    detail: 'Accurate attendance summaries and exportable records for academic review.',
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
          <p className="text-sm font-medium text-[#2563EB]">About WEBDEV</p>
          <h1 className="font-display mt-2 text-3xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-4xl">
            Institutional attendance infrastructure.
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#475569]">
            WEBDEV manages class schedules, verified attendance submissions, and academic reporting in a unified portal.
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
      </section>
    </PublicLayout>
  );
}
