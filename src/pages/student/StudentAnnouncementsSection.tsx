import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Megaphone, Pin } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  Modal,
  SearchInput,
  SegmentedFilter,
  StatusBadge,
} from '../../components/ui';
import { useTrustedNow } from '../../hooks/useTrustedNow';
import type {
  AnnouncementCategory,
  AnnouncementRecord,
} from '../../types/programme';

function formatPublishedDate(iso?: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isNewAnnouncement(item: AnnouncementRecord, nowMs: number): boolean {
  const timestamp = item.publishedAt || item.createdAt;
  if (!timestamp) return false;
  const ms = Date.parse(timestamp);
  if (Number.isNaN(ms)) return false;
  return nowMs - ms <= 48 * 60 * 60 * 1000;
}

const CATEGORY_LABELS: Record<AnnouncementCategory, string> = {
  general: 'General',
  schedule: 'Class Schedule',
  attendance: 'Attendance',
  programme: 'Programme',
};

type StudentAnnouncementFilter = 'ALL' | 'pinned' | 'new';

export function StudentAnnouncementsSection({
  announcements,
}: {
  announcements: AnnouncementRecord[];
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const trustedNowMs = useTrustedNow();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<StudentAnnouncementFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const activeAnnouncementId = selectedId ?? searchParams.get('announcementId');
  const selected = useMemo(
    () => announcements.find((item) => item.id === activeAnnouncementId) ?? null,
    [announcements, activeAnnouncementId]
  );

  const pinnedCount = useMemo(
    () => announcements.filter((a) => a.pinned).length,
    [announcements]
  );
  const newCount = useMemo(
    () => announcements.filter((a) => isNewAnnouncement(a, trustedNowMs)).length,
    [announcements, trustedNowMs]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return announcements.filter((item) => {
      if (filter === 'pinned' && !item.pinned) return false;
      if (filter === 'new' && !isNewAnnouncement(item, trustedNowMs)) return false;
      if (q) {
        const text = `${item.title} ${item.body}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [announcements, filter, searchQuery, trustedNowMs]);

  const handleCloseModal = () => {
    setSelectedId(null);
    if (searchParams.has('announcementId')) {
      const next = new URLSearchParams(searchParams);
      next.delete('announcementId');
      setSearchParams(next, { replace: true });
    }
  };

  if (announcements.length === 0) {
    return (
      <EmptyState
        icon={<Megaphone className="h-5 w-5" aria-hidden="true" />}
        title="No announcements yet"
        description="Official programme notices will appear here once published."
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedFilter
          ariaLabel="Filter published announcements"
          value={filter}
          onChange={(val) => setFilter(val as StudentAnnouncementFilter)}
          options={[
            { value: 'ALL', label: `All (${announcements.length})` },
            { value: 'pinned', label: `Pinned (${pinnedCount})` },
            { value: 'new', label: `New (${newCount})` },
          ]}
        />

        <div className="w-full sm:w-64">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search announcements..."
            label="Search published announcements"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Megaphone className="h-5 w-5" aria-hidden="true" />}
          title="No matching announcements"
          description="Try clearing your filter or search terms."
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const recent = isNewAnnouncement(item, trustedNowMs);
            const categoryLabel =
              CATEGORY_LABELS[item.category || 'general'] || 'General';
            return (
              <Card
                key={item.id}
                padding="md"
                interactive
                className={item.pinned ? 'border-blue-200 bg-[#EFF6FF]/25' : ''}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.pinned ? (
                        <Pin
                          className="h-3.5 w-3.5 text-[#2563EB] shrink-0"
                          aria-label="Pinned announcement"
                        />
                      ) : null}
                      <h2 className="font-display text-base font-semibold text-[#172033]">
                        {item.title}
                      </h2>
                      {item.pinned ? (
                        <StatusBadge label="Pinned" tone="info" withIcon={false} />
                      ) : null}
                      {recent ? (
                        <StatusBadge label="New" tone="success" withIcon={false} />
                      ) : null}
                      {item.priority === 'important' ? (
                        <StatusBadge
                          label="Important"
                          tone="warning"
                          withIcon={false}
                        />
                      ) : null}
                    </div>
                    <p className="line-clamp-3 text-sm leading-relaxed text-[#64748B]">
                      {item.body}
                    </p>
                    <p className="text-xs text-[#64748B]">
                      {categoryLabel} · Published{' '}
                      {formatPublishedDate(item.publishedAt || item.createdAt)} ·{' '}
                      {item.authorName}
                    </p>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedId(item.id)}
                    className="shrink-0"
                  >
                    Read Full Notice
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={handleCloseModal}
        title={selected?.title ?? 'Announcement'}
        description={
          selected
            ? `${CATEGORY_LABELS[selected.category || 'general'] || 'General'} · Published ${formatPublishedDate(
                selected.publishedAt || selected.createdAt
              )} by ${selected.authorName}`
            : undefined
        }
        size="md"
        footer={
          <Button variant="outline" onClick={handleCloseModal}>
            Close
          </Button>
        }
      >
        {selected ? (
          <div className="space-y-3">
            {selected.pinned || selected.priority === 'important' ? (
              <div className="flex flex-wrap gap-2">
                {selected.pinned ? (
                  <StatusBadge label="Pinned" tone="info" />
                ) : null}
                {selected.priority === 'important' ? (
                  <StatusBadge label="Important Notice" tone="warning" />
                ) : null}
              </div>
            ) : null}
            <p className="whitespace-pre-line text-sm leading-relaxed text-[#172033]">
              {selected.body}
            </p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
