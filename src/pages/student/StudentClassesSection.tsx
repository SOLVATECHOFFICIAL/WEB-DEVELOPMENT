import { useMemo, useState } from 'react';
import { Calendar, Clock, ExternalLink, MapPin, MessageSquare } from 'lucide-react';
import {
  Card,
  EmptyState,
  FilterBar,
  SegmentedFilter,
  StatusBadge,
  type StatusTone,
} from '../../components/ui';
import { classifyClasses } from '../../services/studentService';
import type { ClassRecord, ClassSessionStatus } from '../../types/programme';

type ClassesTab = 'upcoming' | 'previous';

function getClassStatusMeta(status: ClassSessionStatus): {
  label: string;
  tone: StatusTone;
} {
  switch (status) {
    case 'live':
      return { label: 'Live Now', tone: 'success' };
    case 'rescheduled':
      return { label: 'Rescheduled', tone: 'warning' };
    case 'completed':
      return { label: 'Completed', tone: 'neutral' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'danger' };
    default:
      return { label: 'Scheduled', tone: 'info' };
  }
}

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function formatDateDisplay(dateStr: string): string {
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function StudentClassesSection({ classes }: { classes: ClassRecord[] }) {
  const [tab, setTab] = useState<ClassesTab>('upcoming');

  const { upcoming, previous } = useMemo(
    () => classifyClasses(classes),
    [classes]
  );

  const displayedClasses = tab === 'upcoming' ? upcoming : previous;

  return (
    <div className="space-y-6">
      <FilterBar>
        <SegmentedFilter
          ariaLabel="Filter classes by timeline"
          value={tab}
          onChange={(val) => setTab(val as ClassesTab)}
          options={[
            { value: 'upcoming', label: `Upcoming Classes (${upcoming.length})` },
            { value: 'previous', label: `Previous Classes (${previous.length})` },
          ]}
        />
        <p className="text-xs text-[#64748B]">
          Cancelled classes appear under Previous Classes.
        </p>
      </FilterBar>

      {displayedClasses.length === 0 ? (
        <EmptyState
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
          title={
            tab === 'upcoming'
              ? 'No upcoming classes'
              : 'No previous classes'
          }
          description={
            tab === 'upcoming'
              ? 'Scheduled and live classes will appear here.'
              : 'Completed and cancelled classes will appear here.'
          }
        />
      ) : (
        <div className="grid gap-4">
          {displayedClasses.map((item) => {
            const statusMeta = getClassStatusMeta(item.status);
            const isOnline =
              item.attendanceType === 'online' ||
              item.deliveryMode === 'virtual';
            const physicalLocation = item.location || item.locationOrLink;
            const joinUrl = isOnline
              ? getSafeExternalUrl(item.meetingLink || item.locationOrLink)
              : null;

            return (
              <Card key={item.id} padding="md" interactive>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-base font-semibold text-[#172033]">
                        {item.title}
                      </h2>
                      <StatusBadge
                        label={isOnline ? 'Online' : 'Physical'}
                        tone={isOnline ? 'info' : 'neutral'}
                        withIcon={false}
                      />
                    </div>
                    {item.description ? (
                      <p className="text-sm leading-relaxed text-[#64748B]">
                        {item.description}
                      </p>
                    ) : null}
                  </div>
                  <div className="shrink-0">
                    <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
                  </div>
                </div>

                <dl className="mt-4 grid gap-3 border-t border-[#E2E8F0] pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-[#64748B]">Date</dt>
                    <dd className="mt-1 flex items-center gap-1.5 font-medium text-[#172033]">
                      <Calendar className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                      <span>{formatDateDisplay(item.scheduledDate)}</span>
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[#64748B]">Class Time</dt>
                    <dd className="mt-1 flex items-center gap-1.5 font-medium text-[#172033] tabular-nums">
                      <Clock className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                      <span>
                        {item.startTime} – {item.endTime}
                      </span>
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[#64748B]">Attendance Window</dt>
                    <dd className="mt-1 font-medium text-[#172033] tabular-nums">
                      {item.attendanceOpensAt || item.attendanceClosesAt
                        ? `${item.attendanceOpensAt || '—'} – ${
                            item.attendanceClosesAt || '—'
                          }`
                        : 'Set by instructor'}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[#64748B]">Instructor</dt>
                    <dd className="mt-1 font-medium text-[#172033]">
                      {item.instructorName || 'WEBDEV Instructor'}
                    </dd>
                  </div>
                </dl>

                {!isOnline && physicalLocation ? (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#172033]">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
                    <span>
                      <span className="font-semibold">Location:</span>{' '}
                      {physicalLocation}
                    </span>
                  </div>
                ) : null}

                {isOnline && (item.whatsappInstructions || joinUrl) ? (
                  <div className="mt-3 flex flex-col gap-2 rounded-lg border border-blue-200 bg-[#EFF6FF] px-3.5 py-2.5 text-xs text-[#1E40AF] sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-2">
                      <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
                      <span>
                        <span className="font-semibold">Online Instructions:</span>{' '}
                        {item.whatsappInstructions ||
                          'Use the official class link when the session opens.'}
                      </span>
                    </div>
                    {joinUrl ? (
                      <a
                        href={joinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                      >
                        <span>Open Class Link</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
