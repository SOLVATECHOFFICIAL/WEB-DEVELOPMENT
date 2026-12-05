import express from 'express';
import { getLagosNow, PROGRAMME_TIMEZONE } from '../shared/classSchedule.js';
import {
  getAdminConfigurationMessage,
  getAdminServices,
  getSupporterAdminServices,
  getSupporterConfigError,
} from './firebaseAdmin.js';
import {
  getResolvedServerDatabaseUrl,
  getResolvedServerProjectId,
  getResolvedServerWebApiKey,
  getResolvedSupporterDatabaseUrl,
  getServerEnvDiagnostics,
} from './repoServerConfig.js';
import { getConfiguredTeacherEmails, verifyTeacherFromIdToken } from './teacherAuth.js';
import {
  HttpRouteError,
  assertSiteNotInMaintenance,
  handleGetMaintenanceStatus,
  handleGetRegistrationStatus,
  handleSubmitRegistration,
  handleTeacherDecision,
  handleUpdateMaintenanceSetting,
  handleUpdateRegistrationSetting,
  type SubmitRegistrationPayload,
  type TeacherDecisionAction,
} from './registrationHandlers.js';
import {
  handleCheckTeacherEligibility,
  handleGetTeacherSignupStatus,
  handleListTeacherAdmins,
  handleMutateTeacherAdmin,
  handleProvisionTeacher,
  handleUpdateTeacherSignupSetting,
} from './teacherHandlers.js';
import {
  handleUpdateStudentPersonalProfile,
  type UpdateStudentProfilePayload,
} from './studentHandlers.js';
import {
  handleCorrectAttendanceRecord,
  handleDeleteStudentAccount,
  handleTeacherAnnouncementMutation,
  handleTeacherClassMutation,
  handleUpdateProgrammePreferences,
  type ProgrammePreferencesPayload,
  type TeacherAnnouncementPayload,
  type TeacherClassPayload,
} from './teacherDashboardHandlers.js';
import {
  handleStudentOnlineAttendance,
  handleStudentPhysicalAttendance,
  handleSyncAttendanceEndpoint,
  handleTeacherAttendanceCodeMutation,
  type OnlineAttendancePayload,
  type PhysicalAttendancePayload,
  type TeacherAttendanceCodePayload,
} from './attendanceHandlers.js';
import {
  handleGetNotificationPreferences,
  handleGetUserNotifications,
  handleMarkNotificationsRead,
  handlePushSubscriptionMutation,
  handleUpdateNotificationPreferences,
  type MarkNotificationsReadPayload,
  type NotificationPreferencesPayload,
  type PushSubscriptionPayload,
} from './notificationHandlers.js';
import {
  handleGetAnnouncements,
  handleGetClasses,
  handleGetTeacherAuditLogs,
} from './globalReadHandlers.js';
import {
  handleGetStudentReport,
  handleGetTeacherReport,
  handleLogReportExportAudit,
} from './reportHandlers.js';
import { runBackgroundClassMaintenance } from './reminderService.js';

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue || !headerValue.startsWith('Bearer ')) {
    return null;
  }
  const token = headerValue.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function sendRouteError(res: express.Response, error: unknown) {
  if (error instanceof HttpRouteError) {
    res.status(error.status).json({ error: error.message, code: error.code });
    return;
  }
  res.status(500).json({
    error: error instanceof Error ? error.message : 'Internal server error.',
  });
}

export function createApiApp(): express.Express {
  const app = express();
  const jsonParser = express.json();

  app.use((req, res, next) => {
    if (Buffer.isBuffer(req.body)) {
      const contentType = (req.headers['content-type'] || '').toLowerCase();
      const raw = req.body.toString('utf8').trim();
      if (
        raw.length > 0 &&
        (contentType.includes('application/json') ||
          raw.startsWith('{') ||
          raw.startsWith('['))
      ) {
        try {
          req.body = JSON.parse(raw);
        } catch {
          res.status(400).json({
            error: 'Invalid JSON request payload.',
            code: 'INVALID_JSON',
          });
          return;
        }
      } else if (raw.length === 0) {
        req.body = {};
      }
      next();
      return;
    }

    if (typeof req.body === 'string') {
      const raw = req.body.trim();
      if (raw.startsWith('{') || raw.startsWith('[')) {
        try {
          req.body = JSON.parse(raw);
        } catch {
          res.status(400).json({
            error: 'Invalid JSON request payload.',
            code: 'INVALID_JSON',
          });
          return;
        }
      } else if (raw.length === 0) {
        req.body = {};
      }
      next();
      return;
    }

    if (req.body !== undefined) {
      next();
      return;
    }
    jsonParser(req, res, next);
  });

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');

    const p = req.path;
    if (p.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    if (
      p.startsWith('/api/') ||
      p === '/student' ||
      p.startsWith('/student/') ||
      p === '/teacher' ||
      p.startsWith('/teacher/') ||
      p === '/account-status' ||
      p === '/register'
    ) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      ok: true,
      status: 'healthy',
      service: 'webdev',
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/auth/verify-teacher', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await verifyTeacherFromIdToken(idToken);
      res.status(200).json({
        authorized: result.authorized,
        provisioned: result.provisioned,
        canManageTeachers: result.canManageTeachers,
        role: result.role,
      });
    } catch (error) {
      res.status(401).json({
        error:
          error instanceof Error
            ? error.message
            : 'Teacher verification failed.',
      });
    }
  });

  app.get('/api/time', (_req, res) => {
    void runBackgroundClassMaintenance(false).catch(() => undefined);
    const serverTimeMs = Date.now();
    const lagos = getLagosNow(serverTimeMs);
    res.status(200).json({
      serverTimeMs,
      timezone: PROGRAMME_TIMEZONE,
      lagosDate: lagos.date,
      lagosTime: lagos.time,
    });
  });

  app.all('/api/cron/notifications', async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }

    const configuredSecret = process.env.CRON_SECRET?.trim();
    if (configuredSecret) {
      const provided = extractBearerToken(req.headers.authorization);
      if (provided !== configuredSecret) {
        res.status(401).json({ error: 'Unauthorized cron invocation.' });
        return;
      }
    }

    try {
      const summary = await runBackgroundClassMaintenance(true);
      res.status(200).json({
        ok: true,
        ranAt: new Date().toISOString(),
        ...summary,
      });
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.get('/api/diagnostics', async (_req, res) => {
    const envDiag = getServerEnvDiagnostics();
    const admin = getAdminServices();
    const supporter = getSupporterAdminServices();
    const supporterError = getSupporterConfigError();
    const projectId = getResolvedServerProjectId() || null;
    const databaseUrl = getResolvedServerDatabaseUrl() || null;
    const supporterDatabaseUrl = getResolvedSupporterDatabaseUrl() || null;
    const hasWebApiKey = getResolvedServerWebApiKey().length > 0;
    const configuredTeacherEmails = getConfiguredTeacherEmails();

    const extractErr = (error: unknown) => {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code || '')
          : '';
      const message =
        error instanceof Error ? error.message : String(error || 'Unknown error');
      return { code: code || undefined, message };
    };

    const withTimeout = <T>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
      Promise.race([
        promise,
        new Promise<T>((_, reject) =>
          setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
        ),
      ]);

    let firestoreCheck: {
      ok: boolean;
      docExists?: boolean;
      code?: string;
      error?: string;
    } = { ok: false, error: 'Skipped (Firebase Admin SDK not initialized).' };

    let rtdbCheck: {
      ok: boolean;
      code?: string;
      error?: string;
    } = { ok: false, error: 'Skipped (Firebase Admin SDK not initialized).' };

    let authCheck: {
      ok: boolean;
      code?: string;
      error?: string;
    } = { ok: false, error: 'Skipped (Firebase Admin SDK not initialized).' };

    let supporterFirestoreCheck: {
      ok: boolean;
      code?: string;
      error?: string;
    } = {
      ok: false,
      error: 'Not configured (using Primary Firestore fallback).',
    };

    let supporterRtdbCheck: {
      ok: boolean;
      code?: string;
      error?: string;
    } = {
      ok: false,
      error: 'Not configured (optional).',
    };

    const checks: Array<Promise<void>> = [];

    if (admin) {
      checks.push(
        withTimeout(
          admin.db.collection('applicationSettings').doc('programme').get(),
          3500,
          'Firestore check'
        )
          .then((snap) => {
            firestoreCheck = { ok: true, docExists: snap.exists };
          })
          .catch((err) => {
            const info = extractErr(err);
            firestoreCheck = { ok: false, code: info.code, error: info.message };
          }),
        withTimeout(
          admin.rtdb.ref('liveDashboard').get(),
          2500,
          'Realtime Database check'
        )
          .then(() => {
            rtdbCheck = { ok: true };
          })
          .catch((err) => {
            const info = extractErr(err);
            rtdbCheck = { ok: false, code: info.code, error: info.message };
          }),
        withTimeout(admin.auth.listUsers(1), 3500, 'Firebase Auth check')
          .then(() => {
            authCheck = { ok: true };
          })
          .catch((err) => {
            const info = extractErr(err);
            authCheck = { ok: false, code: info.code, error: info.message };
          })
      );
    }

    if (supporter) {
      checks.push(
        withTimeout(
          supporter.db.collection('classes').limit(1).get(),
          3500,
          'Supporter Firestore check'
        )
          .then(() => {
            supporterFirestoreCheck = { ok: true };
          })
          .catch((err) => {
            const info = extractErr(err);
            supporterFirestoreCheck = {
              ok: false,
              code: info.code,
              error: info.message,
            };
          })
      );
      if (supporter.rtdb) {
        checks.push(
          withTimeout(
            supporter.rtdb.ref('globalMirror').get(),
            2500,
            'Supporter RTDB check'
          )
            .then(() => {
              supporterRtdbCheck = { ok: true };
            })
            .catch((err) => {
              const info = extractErr(err);
              supporterRtdbCheck = {
                ok: false,
                code: info.code,
                error: info.message,
              };
            })
        );
      }
    }

    await Promise.all(checks);

    res.status(200).json({
      serverTimeIso: new Date().toISOString(),
      adminConfigured: Boolean(admin),
      adminError: admin ? null : getAdminConfigurationMessage(),
      supporterConfigured: envDiag.supporterConfigured,
      supporterActive: Boolean(supporter),
      supporterProjectId: supporter?.projectId || null,
      supporterDatabaseUrl,
      supporterError,
      missingServerEnv: envDiag.missingRequired,
      configuredProjectId: projectId,
      configuredDatabaseUrl: databaseUrl,
      configuredWebApiKey: hasWebApiKey,
      authorizedTeacherEmailsSet: configuredTeacherEmails.length > 0,
      authorizedTeacherEmailsCount: configuredTeacherEmails.length,
      checks: {
        firestore: firestoreCheck,
        rtdb: rtdbCheck,
        auth: authCheck,
        supporterFirestore: supporterFirestoreCheck,
        supporterRtdb: supporterRtdbCheck,
      },
    });
  });

  app.get('/api/maintenance/status', async (_req, res) => {
    try {
      const status = await handleGetMaintenanceStatus();
      res.status(200).json(status);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.get('/api/registration/status', async (_req, res) => {
    try {
      const status = await handleGetRegistrationStatus();
      res.status(200).json(status);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/registration/submit', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleSubmitRegistration(
        idToken,
        req.body as SubmitRegistrationPayload
      );
      res.status(201).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/decision', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleTeacherDecision(
        idToken,
        req.body as {
          studentUid: string;
          action: TeacherDecisionAction;
          reason?: string;
        }
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/registration-setting', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const { registrationOpen } = req.body as { registrationOpen?: unknown };
      const result = await handleUpdateRegistrationSetting(
        idToken,
        Boolean(registrationOpen)
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/maintenance-setting', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    const { maintenanceMode } = (req.body ?? {}) as {
      maintenanceMode?: unknown;
    };
    if (typeof maintenanceMode !== 'boolean') {
      res.status(400).json({
        error: 'maintenanceMode must be a boolean.',
        code: 'VALIDATION_ERROR',
      });
      return;
    }

    try {
      const result = await handleUpdateMaintenanceSetting(
        idToken,
        maintenanceMode
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.get('/api/teacher/signup-status', async (_req, res) => {
    try {
      const status = await handleGetTeacherSignupStatus();
      res.status(200).json(status);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/check-eligibility', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleCheckTeacherEligibility(idToken);
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/provision', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const body = (req.body ?? {}) as { password?: unknown };
      const result = await handleProvisionTeacher(idToken, {
        password: body.password,
      });
      res.status(result.alreadyProvisioned ? 200 : 201).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/signup-setting', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    const { teacherSignupEnabled } = (req.body ?? {}) as {
      teacherSignupEnabled?: unknown;
    };
    if (typeof teacherSignupEnabled !== 'boolean') {
      res.status(400).json({
        error: 'teacherSignupEnabled must be a boolean.',
        code: 'VALIDATION_ERROR',
      });
      return;
    }

    try {
      const result = await handleUpdateTeacherSignupSetting(
        idToken,
        teacherSignupEnabled
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.get('/api/teacher/admins', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleListTeacherAdmins(idToken);
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/admins', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleMutateTeacherAdmin(
        idToken,
        (req.body ?? {}) as { action?: unknown; email?: unknown }
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/student/profile', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      await assertSiteNotInMaintenance();
      const result = await handleUpdateStudentPersonalProfile(
        idToken,
        (req.body ?? {}) as UpdateStudentProfilePayload
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/delete-student', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleDeleteStudentAccount(
        idToken,
        (req.body ?? {}) as { studentUid?: unknown; reason?: unknown }
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/classes', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleTeacherClassMutation(
        idToken,
        (req.body ?? {}) as TeacherClassPayload
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/attendance-correct', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleCorrectAttendanceRecord(
        idToken,
        (req.body ?? {}) as { recordId?: unknown; reason?: unknown }
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/attendance-codes', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleTeacherAttendanceCodeMutation(
        idToken,
        (req.body ?? {}) as TeacherAttendanceCodePayload
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/student/attendance/physical', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      await assertSiteNotInMaintenance();
      const result = await handleStudentPhysicalAttendance(
        idToken,
        (req.body ?? {}) as PhysicalAttendancePayload
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/student/attendance/online', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      await assertSiteNotInMaintenance();
      const result = await handleStudentOnlineAttendance(
        idToken,
        (req.body ?? {}) as OnlineAttendancePayload
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/attendance/sync', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleSyncAttendanceEndpoint(idToken);
      void runBackgroundClassMaintenance(false).catch(() => undefined);
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/announcements', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleTeacherAnnouncementMutation(
        idToken,
        (req.body ?? {}) as TeacherAnnouncementPayload
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/teacher/programme-preferences', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleUpdateProgrammePreferences(
        idToken,
        (req.body ?? {}) as ProgrammePreferencesPayload
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.get('/api/classes', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleGetClasses(idToken);
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.get('/api/announcements', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleGetAnnouncements(idToken);
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.get('/api/teacher/audit-logs', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleGetTeacherAuditLogs(idToken);
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.get('/api/notifications', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleGetUserNotifications(idToken);
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.get('/api/notifications/preferences', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleGetNotificationPreferences(idToken);
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/notifications/push-subscription', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handlePushSubscriptionMutation(
        idToken,
        (req.body ?? {}) as PushSubscriptionPayload
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/notifications/preferences', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleUpdateNotificationPreferences(
        idToken,
        (req.body ?? {}) as NotificationPreferencesPayload
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/notifications/read', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleMarkNotificationsRead(
        idToken,
        (req.body ?? {}) as MarkNotificationsReadPayload
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/reports/teacher', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleGetTeacherReport(
        idToken,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/reports/student', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      await assertSiteNotInMaintenance();
      const result = await handleGetStudentReport(
        idToken,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.post('/api/reports/audit-export', async (req, res) => {
    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({ error: 'Missing authentication bearer token.' });
      return;
    }

    try {
      const result = await handleLogReportExportAudit(
        idToken,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(200).json(result);
    } catch (error) {
      sendRouteError(res, error);
    }
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api/')) {
        if (err instanceof SyntaxError && 'body' in err) {
          res.status(400).json({
            error: 'Invalid JSON request payload.',
            code: 'INVALID_JSON',
          });
          return;
        }
        sendRouteError(res, err);
        return;
      }
      next(err);
    }
  );

  app.all('/api/*', (_req, res) => {
    res.status(404).json({
      error: 'API route not found or method not supported.',
      code: 'API_ROUTE_NOT_FOUND',
    });
  });

  return app;
}
