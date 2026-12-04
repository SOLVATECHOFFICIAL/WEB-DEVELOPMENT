import { useEffect } from 'react';
import { AlertCircle } from 'lucide-react';
import { getFirebaseConfigStatus } from '../../config/firebaseConfig';
import { Card } from '../ui/Card';

interface FirebaseConfigNoticeProps {
  compact?: boolean;
}

export function FirebaseConfigNotice({ compact = false }: FirebaseConfigNoticeProps) {
  const { configured, missingFields } = getFirebaseConfigStatus();

  useEffect(() => {
    if (!configured && missingFields.length > 0) {
      console.warn('WEBDEV service configuration missing fields:', missingFields.join(', '));
    }
  }, [configured, missingFields]);

  if (configured) {
    return null;
  }

  return (
    <Card padding={compact ? 'sm' : 'md'} className="border-amber-200 bg-amber-50/70">
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-sm text-slate-800">
          <p className="font-medium text-amber-950">
            Service temporarily unavailable
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-amber-900">
            Sign-in and account services are momentarily offline. Please try again later.
          </p>
        </div>
      </div>
    </Card>
  );
}
