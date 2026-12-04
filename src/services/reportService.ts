import type {
  AttendanceReportPayload,
  ReportFilters,
} from '../../shared/attendanceAnalytics';
import { auth } from '../lib/firebase';
import { parseApiResponse } from '../utils/apiResponse';

async function postReportApi<TResponse>(
  endpoint: string,
  body: unknown
): Promise<{ ok: true; data: TResponse } | { ok: false; code: string; error: string }> {
  if (!auth?.currentUser) {
    return {
      ok: false,
      code: 'NOT_AUTHENTICATED',
      error: 'Sign in with your verified account first.',
    };
  }

  try {
    const idToken = await auth.currentUser.getIdToken();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const parsed = await parseApiResponse<TResponse>(response);
    if (parsed.ok && parsed.data) {
      return { ok: true, data: parsed.data };
    }
    return {
      ok: false,
      code: parsed.code || 'REPORT_REQUEST_FAILED',
      error: parsed.error || 'Unable to generate attendance report.',
    };
  } catch (err) {
    return {
      ok: false,
      code: 'API_UNAVAILABLE',
      error: err instanceof Error ? err.message : 'Unable to reach reporting server.',
    };
  }
}

export async function fetchServerTeacherReport(
  filters: ReportFilters & { forceRefresh?: boolean }
): Promise<
  | { available: true; report: AttendanceReportPayload & { cached?: boolean } }
  | { available: false; unauthorized?: boolean; error?: string }
> {
  const result = await postReportApi<AttendanceReportPayload & { cached?: boolean }>(
    '/api/reports/teacher',
    filters
  );
  if (result.ok) {
    return { available: true, report: result.data };
  }
  if (result.code === 'UNAUTHORIZED_TEACHER') {
    return { available: false, unauthorized: true, error: result.error };
  }
  return { available: false, error: result.error };
}

export async function fetchServerStudentReport(
  filters: Pick<
    ReportFilters,
    'startDate' | 'endDate' | 'trackId' | 'status' | 'period' | 'searchQuery'
  >
): Promise<
  | { available: true; report: AttendanceReportPayload }
  | { available: false; unauthorized?: boolean; error?: string }
> {
  const result = await postReportApi<AttendanceReportPayload>(
    '/api/reports/student',
    filters
  );
  if (result.ok) {
    return { available: true, report: result.data };
  }
  if (
    result.code === 'FORBIDDEN_REPORT_ACCESS' ||
    result.code === 'STUDENT_NOT_APPROVED'
  ) {
    return { available: false, unauthorized: true, error: result.error };
  }
  return { available: false, error: result.error };
}

export async function logReportExportAudit(params: {
  format: 'csv' | 'xlsx' | 'pdf';
  scope: 'all' | 'assigned' | 'student';
  reportTitle: string;
  studentUid?: string;
}): Promise<void> {
  await postReportApi('/api/reports/audit-export', params).catch(() => undefined);
}
