import { BarChart3 } from 'lucide-react';
import type {
  AttendanceDistributionStats,
  ClassAttendanceSummary,
  PeriodAttendanceTrend,
  ReportOverviewStats,
  SubjectAttendanceSummary,
} from '../../../shared/attendanceAnalytics';
import { EmptyState, SectionCard } from '../ui';

interface AttendanceOverviewVisualProps {
  overview: ReportOverviewStats;
  title?: string;
}

export function AttendanceOverviewVisual({
  overview,
  title = 'Attendance Rate & Status Split',
}: AttendanceOverviewVisualProps) {
  const total = Math.max(1, overview.eligibleSessions);
  const directPresent = Math.max(0, overview.presentCount - overview.excusedCount);
  const excused = overview.excusedCount;
  const absent = overview.absentCount;

  const directPct = overview.eligibleSessions > 0 ? (directPresent / total) * 100 : 0;
  const excusedPct = overview.eligibleSessions > 0 ? (excused / total) * 100 : 0;
  const absentPct = overview.eligibleSessions > 0 ? (absent / total) * 100 : 0;

  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const strokeOffset =
    circumference - (overview.attendancePercentage / 100) * circumference;

  const rateColor =
    overview.attendancePercentage >= 75
      ? '#16A34A'
      : overview.attendancePercentage >= 50
        ? '#D97706'
        : '#DC2626';

  return (
    <SectionCard
      title={title}
      description="Calculated from eligible, non-cancelled attendance sessions."
    >
      {overview.eligibleSessions === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
          title="No attendance data yet"
          description="Charts populate automatically once scheduled sessions close or receive check-ins."
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
              <svg
                viewBox="0 0 100 100"
                className="h-28 w-28 -rotate-90"
                role="img"
                aria-label={`Overall attendance rate ${overview.attendancePercentage} percent`}
              >
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="#E2E8F0"
                  strokeWidth="10"
                />
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke={rateColor}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeOffset}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-display text-xl font-bold text-[#102A43] tabular-nums">
                  {overview.attendancePercentage}%
                </span>
                <span className="text-[10px] font-medium text-[#64748B]">
                  Attendance
                </span>
              </div>
            </div>

            <div className="flex-1 space-y-3">
              <div
                className="flex h-3.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]"
                role="img"
                aria-label={`Present: ${directPresent}, Excused: ${excused}, Absent: ${absent}`}
              >
                {directPct > 0 ? (
                  <div
                    className="h-full bg-[#16A34A]"
                    style={{ width: `${directPct}%` }}
                    title={`Verified Present: ${directPresent}`}
                  />
                ) : null}
                {excusedPct > 0 ? (
                  <div
                    className="h-full bg-[#2563EB]"
                    style={{ width: `${excusedPct}%` }}
                    title={`Present (Excused): ${excused}`}
                  />
                ) : null}
                {absentPct > 0 ? (
                  <div
                    className="h-full bg-[#DC2626]"
                    style={{ width: `${absentPct}%` }}
                    title={`Absent: ${absent}`}
                  />
                ) : null}
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
                  <div className="flex items-center gap-1.5 text-[#64748B]">
                    <span className="h-2 w-2 rounded-full bg-[#16A34A]" />
                    <span>Present</span>
                  </div>
                  <p className="mt-1 font-semibold text-[#172033] tabular-nums">
                    {directPresent}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
                  <div className="flex items-center gap-1.5 text-[#64748B]">
                    <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
                    <span>Excused</span>
                  </div>
                  <p className="mt-1 font-semibold text-[#172033] tabular-nums">
                    {excused}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
                  <div className="flex items-center gap-1.5 text-[#64748B]">
                    <span className="h-2 w-2 rounded-full bg-[#DC2626]" />
                    <span>Absent</span>
                  </div>
                  <p className="mt-1 font-semibold text-[#172033] tabular-nums">
                    {absent}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

export function MonthlyAttendanceTrendChart({
  trends,
}: {
  trends: PeriodAttendanceTrend[];
}) {
  const recentTrends = trends.slice(0, 8);

  return (
    <SectionCard
      title="Monthly Attendance Trends"
      description="Monthly Present vs Absent sessions and attendance percentage."
    >
      {recentTrends.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
          title="No monthly trend data yet"
          description="Monthly attendance comparisons will appear once classes are held."
        />
      ) : (
        <div className="space-y-3">
          {recentTrends.map((item) => {
            const total = Math.max(1, item.eligible);
            const presentPct = item.eligible > 0 ? (item.present / total) * 100 : 0;
            const absentPct = item.eligible > 0 ? (item.absent / total) * 100 : 0;
            return (
              <div key={item.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#172033]">{item.label}</span>
                  <span className="text-[#64748B] tabular-nums">
                    {item.present} present · {item.absent} absent ·{' '}
                    <span className="font-semibold text-[#102A43]">
                      {item.eligible > 0 ? `${item.rate}%` : '—'}
                    </span>
                  </span>
                </div>
                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                  {presentPct > 0 ? (
                    <div
                      className="h-full bg-[#2563EB]"
                      style={{ width: `${presentPct}%` }}
                    />
                  ) : null}
                  {absentPct > 0 ? (
                    <div
                      className="h-full bg-[#FCA5A5]"
                      style={{ width: `${absentPct}%` }}
                    />
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}

export function ClassComparisonChart({
  classes,
}: {
  classes: ClassAttendanceSummary[];
}) {
  const displayClasses = classes.filter((c) => c.eligible > 0).slice(0, 7);

  return (
    <SectionCard
      title="Class Attendance Comparison"
      description="Recent held sessions compared by completion rate."
    >
      {displayClasses.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
          title="No held classes to compare"
          description="Completed sessions with attendance records appear here."
        />
      ) : (
        <div className="space-y-3">
          {displayClasses.map((cls) => (
            <div key={cls.classId} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-[#172033]">
                  {cls.title}
                </span>
                <span className="shrink-0 text-[#64748B] tabular-nums">
                  {cls.present}/{cls.eligible} ({cls.rate}%)
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                <div
                  className={`h-full rounded-full ${
                    cls.rate >= 75
                      ? 'bg-[#16A34A]'
                      : cls.rate >= 50
                        ? 'bg-[#D97706]'
                        : 'bg-[#DC2626]'
                  }`}
                  style={{ width: `${cls.rate}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

export function SubjectComparisonChart({
  subjects,
}: {
  subjects: SubjectAttendanceSummary[];
}) {
  const activeSubjects = subjects.filter((s) => s.classCount > 0);

  return (
    <SectionCard
      title="Attendance by Subject / Track"
      description="Comparison across WEBDEV curriculum tracks."
    >
      {activeSubjects.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
          title="No subject data yet"
          description="Track statistics update automatically as classes are scheduled."
        />
      ) : (
        <div className="space-y-3">
          {activeSubjects.map((subj) => (
            <div key={subj.trackId} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-[#172033]">
                  {subj.trackTitle}
                </span>
                <span className="shrink-0 text-[#64748B] tabular-nums">
                  {subj.classCount} class{subj.classCount === 1 ? '' : 'es'} ·{' '}
                  {subj.eligible > 0 ? `${subj.rate}%` : '—'}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                <div
                  className="h-full rounded-full bg-[#2563EB]"
                  style={{ width: `${subj.eligible > 0 ? subj.rate : 0}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

export function CohortDistributionCard({
  distribution,
}: {
  distribution: AttendanceDistributionStats;
}) {
  const total = Math.max(1, distribution.totalTrackedStudents);
  const rows = [
    {
      label: '90% – 100% (Excellent)',
      count: distribution.excellent90Plus,
      color: 'bg-[#16A34A]',
    },
    {
      label: '75% – 89% (On Track)',
      count: distribution.good75To89,
      color: 'bg-[#2563EB]',
    },
    {
      label: '50% – 74% (Needs Attention)',
      count: distribution.fair50To74,
      color: 'bg-[#D97706]',
    },
    {
      label: 'Below 50% (Critical)',
      count: distribution.lowBelow50,
      color: 'bg-[#DC2626]',
    },
  ];

  return (
    <SectionCard
      title="Cohort Attendance Distribution"
      description="Participants grouped by attendance band."
    >
      {distribution.totalTrackedStudents === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
          title="No participant distribution yet"
          description="Bands populate once approved students have eligible attendance sessions."
        />
      ) : (
        <div className="space-y-3">
          {rows.map((band) => {
            const pct = Math.round((band.count / total) * 100);
            return (
              <div key={band.label} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#172033]">{band.label}</span>
                  <span className="text-[#64748B] tabular-nums">
                    {band.count} student{band.count === 1 ? '' : 's'} ({pct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                  <div
                    className={`h-full rounded-full ${band.color}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
          <p className="pt-1 text-xs text-[#64748B] tabular-nums">
            Students with frequent absences (2+ missed or &lt;60%):{' '}
            <span className="font-semibold text-[#102A43]">
              {distribution.frequentAbsenceStudents}
            </span>
          </p>
        </div>
      )}
    </SectionCard>
  );
}
