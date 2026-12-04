import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Building2 } from 'lucide-react';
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
    title: 'Verified Check-In',
    description: 'Campus location and live session verification.',
  },
  {
    index: '02.',
    title: 'Class Timetable',
    description: 'Scheduled classes and active attendance windows.',
  },
  {
    index: '03.',
    title: 'Official Records',
    description: 'Attendance history and exportable cohort reports.',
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

      <section className="mx-auto max-w-6xl px-4 pb-12 pt-8 sm:px-6 lg:pb-16 lg:pt-12">
        <div className="grid items-stretch gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="flex min-w-0 flex-col justify-center lg:col-span-5">
            <p className="text-sm font-medium text-[#2563EB]">WEBDEV</p>
            <h1 className="font-display mt-2 text-4xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-[44px] sm:leading-[1.08]">
              Smart attendance for modern classes.
            </h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-[#475569]">
              Verified check-ins, live timetables, and official records in one portal.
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
          </div>

          <div className="min-w-0 lg:col-span-7">
            <div className="relative h-full min-h-[220px] w-full overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#102A43] aspect-[16/10] lg:min-h-[360px]">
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

        <div className="mt-12 grid gap-8 border-t border-[#E2E8F0] pt-8 sm:grid-cols-3 lg:mt-14 lg:pt-10">
          {CORE_CAPABILITIES.map((item) => (
            <div key={item.index} className="min-w-0">
              <h2 className="font-display text-base font-semibold text-[#102A43]">
                <span className="mr-1.5 font-mono text-sm font-medium tabular-nums text-[#2563EB]">
                  {item.index}
                </span>
                {item.title}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">
                {item.description}
              </p>
            </div>
          ))}
        </div>
      </section>
    </PublicLayout>
  );
}
