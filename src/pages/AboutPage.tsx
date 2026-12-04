import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ChevronDown,
  KeyRound,
  MapPin,
  ShieldCheck,
  BarChart3,
} from 'lucide-react';
import { PublicLayout } from '../components/layout/PublicLayout';
import { SeoHead } from '../components/seo/SeoHead';
import { ShareWebsiteButton } from '../components/common/ShareWebsiteButton';
import { Card } from '../components/ui/Card';
import { useRegistrationStatus } from '../hooks/useRegistrationStatus';

const ATTENDANCE_FAQ = [
  {
    id: 'gps',
    icon: MapPin,
    question: 'How does physical class check-in work?',
    answer:
      'Open your Student Dashboard during the class window and tap Mark Attendance. The portal checks your GPS location against the classroom radius set by your instructor.',
  },
  {
    id: 'online',
    icon: KeyRound,
    question: 'How do online attendance codes work?',
    answer:
      'For online classes, instructors generate a timed 12-character code and share it with the class. Enter the code before the window closes to mark Present.',
  },
  {
    id: 'reports',
    icon: BarChart3,
    question: 'Can students and teachers view and export attendance?',
    answer:
      'Yes. Students see their personal attendance percentage and history, while instructors can mark excused absences and export CSV, Excel, or PDF reports.',
  },
  {
    id: 'privacy',
    icon: ShieldCheck,
    question: 'Who can access student records?',
    answer:
      'Only signed-in students see their own records, and only authorized Teacher Admins can review applications or cohort attendance.',
  },
] as const;

export function AboutPage() {
  const [openItem, setOpenItem] = useState<string>('gps');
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
        description="Learn how WEBDEV handles physical GPS attendance, 12-character online class codes, and attendance reporting."
        canonicalPath="/about"
      />

      <section className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2563EB]">
              About WEBDEV
            </p>
            <h1 className="font-display mt-2.5 text-3xl font-bold tracking-tight text-[#102A43] [text-wrap:balance] sm:text-4xl">
              Simple, reliable school attendance.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#64748B] sm:text-base">
              Built for submitting and verifying physical and online class attendance without paper sheets or guesswork.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                to={registerTarget}
                state={registerState}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white transition-all duration-150 hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
              >
                <span>Open Portal</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <ShareWebsiteButton path="/about" variant="outline" />
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#2563EB]">
            Quick Guide
          </p>
          <h2 className="font-display mt-1.5 text-2xl font-bold tracking-tight text-[#102A43]">
            Tap a topic to see how it works.
          </h2>
        </div>

        <div className="mt-6 space-y-3">
          {ATTENDANCE_FAQ.map((item) => {
            const Icon = item.icon;
            const expanded = openItem === item.id;
            return (
              <Card key={item.id} padding="none" className="overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenItem(expanded ? '' : item.id)}
                  aria-expanded={expanded}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#F8FAFC] sm:px-5 cursor-pointer"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="font-display text-sm font-semibold text-[#172033] sm:text-base">
                      {item.question}
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#64748B] transition-transform duration-150 ${
                      expanded ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {expanded ? (
                  <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3.5 text-sm leading-relaxed text-[#475569] sm:px-5">
                    {item.answer}
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      </section>
    </PublicLayout>
  );
}
