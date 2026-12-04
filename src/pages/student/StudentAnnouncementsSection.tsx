import { useState } from 'react';
import { Megaphone } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  Modal,
  StatusBadge,
} from '../../components/ui';
import type { AnnouncementRecord } from '../../types/programme';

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

export function StudentAnnouncementsSection({
  announcements,
}: {
  announcements: AnnouncementRecord[];
}) {
  const [selected, setSelected] = useState<AnnouncementRecord | null>(null);

  if (announcements.length === 0) {
    return (
      <EmptyState
        icon={<Megaphone className="h-5 w-5" aria-hidden="true" />}
        title="No announcements yet"
        description="Official programme notices will appear here."
      />
    );
  }

  return (
    <div className="space-y-4">
      {announcements.map((item) => (
        <Card key={item.id} padding="md" interactive>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-semibold text-[#172033]">
                  {item.title}
                </h2>
                {item.priority === 'important' ? (
                  <StatusBadge label="Important" tone="warning" withIcon={false} />
                ) : null}
              </div>
              <p className="line-clamp-3 text-sm leading-relaxed text-[#64748B]">
                {item.body}
              </p>
              <p className="text-xs text-[#64748B]">
                Published {formatPublishedDate(item.publishedAt || item.createdAt)} ·{' '}
                {item.authorName}
              </p>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelected(item)}
              className="shrink-0"
            >
              Read Full Notice
            </Button>
          </div>
        </Card>
      ))}

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.title ?? 'Announcement'}
        description={
          selected
            ? `Published ${formatPublishedDate(
                selected.publishedAt || selected.createdAt
              )} by ${selected.authorName}`
            : undefined
        }
        size="md"
        footer={
          <Button variant="outline" onClick={() => setSelected(null)}>
            Close
          </Button>
        }
      >
        {selected ? (
          <div className="space-y-3">
            {selected.priority === 'important' ? (
              <div>
                <StatusBadge label="Important Notice" tone="warning" />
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
