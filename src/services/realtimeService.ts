import { ref, onValue, type Unsubscribe } from 'firebase/database';
import { rtdb } from '../lib/firebase';
import type {
  ActiveAttendanceSession,
  LiveClassState,
  LiveDashboardSnapshot,
} from '../types/programme';
import { reportRuntimeIssue } from './diagnosticsService';

/**
 * Firebase Realtime Database connection helper.
 * Reserved strictly for live application state (active attendance sessions,
 * current class states, and immediate live dashboard updates).
 * Permanent student profiles and attendance history reside in Cloud Firestore.
 */
export function subscribeToRealtimeConnection(
  callback: (connected: boolean) => void
): Unsubscribe {
  if (!rtdb) {
    callback(false);
    return () => {};
  }

  const connectedRef = ref(rtdb, '.info/connected');
  return onValue(
    connectedRef,
    (snapshot) => {
      callback(Boolean(snapshot.val()));
    },
    () => {
      callback(false);
    }
  );
}

export function subscribeToLiveClassState(
  callback: (state: LiveClassState | null) => void
): Unsubscribe {
  if (!rtdb) {
    callback(null);
    return () => {};
  }

  const liveClassRef = ref(rtdb, 'liveState/currentClass');
  return onValue(
    liveClassRef,
    (snapshot) => {
      callback(
        snapshot.exists() ? (snapshot.val() as LiveClassState) : null
      );
    },
    (err) => {
      reportRuntimeIssue(
        'rtdb-live-class',
        'rtdb-rules',
        'RTDB read failed on liveState/currentClass',
        err,
        'Deploy database.rules.json and verify VITE_FIREBASE_DATABASE_URL points to your RTDB instance.'
      );
      callback(null);
    }
  );
}

export function subscribeToLiveDashboardSnapshot(
  callback: (snapshotData: LiveDashboardSnapshot | null) => void
): Unsubscribe {
  if (!rtdb) {
    callback(null);
    return () => {};
  }

  const dashboardRef = ref(rtdb, 'liveDashboard');
  return onValue(
    dashboardRef,
    (snapshot) => {
      callback(
        snapshot.exists() ? (snapshot.val() as LiveDashboardSnapshot) : null
      );
    },
    (err) => {
      reportRuntimeIssue(
        'rtdb-live-dashboard',
        'rtdb-rules',
        'RTDB read failed on liveDashboard',
        err,
        'Deploy database.rules.json and verify VITE_FIREBASE_DATABASE_URL points to your RTDB instance.'
      );
      callback(null);
    }
  );
}

export function subscribeToActiveAttendanceSessions(
  callback: (sessions: ActiveAttendanceSession[]) => void
): Unsubscribe {
  if (!rtdb) {
    callback([]);
    return () => {};
  }

  const sessionsRef = ref(rtdb, 'activeAttendanceSessions');
  return onValue(
    sessionsRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        callback([]);
        return;
      }
      const raw = snapshot.val() as Record<string, ActiveAttendanceSession>;
      const list = Object.values(raw).filter(
        (session) => session && session.isOpen === true
      );
      callback(list);
    },
    (err) => {
      reportRuntimeIssue(
        'rtdb-active-sessions',
        'rtdb-rules',
        'RTDB read failed on activeAttendanceSessions',
        err,
        'Deploy database.rules.json and verify VITE_FIREBASE_DATABASE_URL points to your RTDB instance.'
      );
      callback([]);
    }
  );
}

export function subscribeToUnreadNotificationCount(
  uid: string,
  callback: (count: number | null) => void
): Unsubscribe {
  if (!rtdb || !uid) {
    callback(null);
    return () => {};
  }

  const unreadRef = ref(rtdb, `unreadNotificationCounts/${uid}`);
  return onValue(
    unreadRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        callback(null);
        return;
      }
      const value = snapshot.val() as { count?: unknown } | number | null;
      if (typeof value === 'number' && Number.isFinite(value)) {
        callback(Math.max(0, Math.floor(value)));
        return;
      }
      if (
        value &&
        typeof value === 'object' &&
        typeof value.count === 'number' &&
        Number.isFinite(value.count)
      ) {
        callback(Math.max(0, Math.floor(value.count)));
        return;
      }
      callback(null);
    },
    (err) => {
      reportRuntimeIssue(
        'rtdb-unread-notifications',
        'rtdb-rules',
        `RTDB read failed on unreadNotificationCounts/${uid}`,
        err,
        'Deploy database.rules.json allowing authenticated user read on unreadNotificationCounts/$uid.'
      );
      callback(null);
    }
  );
}

export function subscribeToLiveStatePath(
  path:
    | 'liveState/classesUpdatedAt'
    | 'liveState/announcementsUpdatedAt'
    | 'liveState/attendanceUpdatedAt'
    | 'liveDashboard/studentsUpdatedAt'
    | 'liveDashboard/codesUpdatedAt'
    | 'liveDashboard/settingsUpdatedAt',
  callback: (timestampMs: number | null) => void
): Unsubscribe {
  if (!rtdb) {
    callback(null);
    return () => {};
  }

  const targetRef = ref(rtdb, path);
  return onValue(
    targetRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        callback(null);
        return;
      }
      const val = snapshot.val();
      callback(typeof val === 'number' && Number.isFinite(val) ? val : Date.now());
    },
    () => {
      callback(null);
    }
  );
}
