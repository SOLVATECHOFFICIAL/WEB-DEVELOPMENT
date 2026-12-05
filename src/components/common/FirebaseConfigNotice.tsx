import { AlertTriangle } from 'lucide-react';
import { isFirebaseConfigured } from '../../config/firebaseConfig';
import { Card } from '../ui/Card';

interface FirebaseConfigNoticeProps {
  compact?: boolean;
}

export function FirebaseConfigNotice({
  compact = false,
}: FirebaseConfigNoticeProps) {
  if (isFirebaseConfigured()) {
    return null;
  }

  return (
    <Card
      padding={compact ? 'sm' : 'md'}
      className="border-amber-200 bg-amber-50/90 text-left"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-1 text-sm text-[#102A43]">
          <p className="font-bold">Portal Temporarily Unavailable</p>
          <p className="text-xs leading-relaxed text-[#475569]">
            This service is currently completing setup. Please try again shortly or contact your programme instructor.
          </p>
        </div>
      </div>
    </Card>
  );
}
