import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  clearRuntimeIssues,
  collectSiteDiagnostics,
  getRuntimeIssues,
  subscribeRuntimeIssues,
  type DiagnosticIssue,
  type SiteDiagnosticsReport,
} from '../../services/diagnosticsService';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

interface FirebaseConfigNoticeProps {
  compact?: boolean;
}

export function FirebaseConfigNotice({
  compact = false,
}: FirebaseConfigNoticeProps) {
  const [report, setReport] = useState<SiteDiagnosticsReport | null>(null);
  const [runtimeIssues, setRuntimeIssues] = useState<DiagnosticIssue[]>(() =>
    getRuntimeIssues()
  );
  const [checking, setChecking] = useState(true);

  const runDiagnostics = useCallback(async () => {
    setChecking(true);
    try {
      const next = await collectSiteDiagnostics();
      setReport(next);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void collectSiteDiagnostics()
      .then((next) => {
        if (active) {
          setReport(next);
        }
      })
      .finally(() => {
        if (active) {
          setChecking(false);
        }
      });
    const unsub = subscribeRuntimeIssues(() => {
      setRuntimeIssues(getRuntimeIssues());
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Merge live report issues + latest runtime issues without duplicates
  const allIssues: DiagnosticIssue[] = (() => {
    const map = new Map<string, DiagnosticIssue>();
    for (const issue of report?.issues ?? []) {
      map.set(issue.id, issue);
    }
    for (const issue of runtimeIssues) {
      map.set(issue.id, issue);
    }
    return Array.from(map.values());
  })();

  if (!checking && allIssues.length === 0) {
    return null;
  }

  if (checking && !report && runtimeIssues.length === 0) {
    return null;
  }

  return (
    <Card
      padding={compact ? 'sm' : 'md'}
      className="border-amber-300 bg-amber-50/90 text-left"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-2.5 text-sm text-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-amber-950">
                Live System &amp; Firebase Diagnostics ({allIssues.length}{' '}
                {allIssues.length === 1 ? 'issue' : 'issues'} detected)
              </p>
              {report ? (
                <p className="mt-0.5 font-mono text-[11px] text-amber-900/90 break-all">
                  Host: {report.hostname}
                  {report.server?.configuredProjectId
                    ? ` · Project: ${report.server.configuredProjectId}`
                    : ''}
                  {report.inIframe ? ' · Embedded iframe' : ''}
                </p>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              {runtimeIssues.length > 0 ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => clearRuntimeIssues()}
                >
                  Clear Alerts
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                onClick={() => void runDiagnostics()}
                loading={checking}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{checking ? 'Checking...' : 'Re-check'}</span>
              </Button>
            </div>
          </div>

          <ul className="space-y-2">
            {allIssues.map((issue) => (
              <li
                key={issue.id}
                className="rounded-lg border border-amber-200/90 bg-white/85 px-3 py-2 text-xs leading-relaxed"
              >
                <p className="font-semibold text-slate-900">{issue.title}</p>
                <p className="mt-0.5 font-mono text-[11px] text-red-700 break-words">
                  {issue.detail}
                </p>
                {issue.action ? (
                  <p className="mt-1 text-slate-700">Fix: {issue.action}</p>
                ) : null}
              </li>
            ))}
          </ul>

          {report ? (
            <p className="text-[11px] leading-relaxed text-amber-950/90">
              Auth Domain Note: For Google Sign-In &amp; Firebase Auth on this URL,
              make sure{' '}
              <span className="font-mono font-semibold">{report.hostname}</span>{' '}
              is listed in Firebase Console → Authentication → Settings →
              Authorized domains.
            </p>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
