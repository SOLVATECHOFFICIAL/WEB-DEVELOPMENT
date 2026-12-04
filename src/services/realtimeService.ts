import { ref, onValue, type Unsubscribe } from 'firebase/database';
import { rtdb } from '../lib/firebase';
import type {
  ActiveAttendanceSession,
  LiveClassState,
  LiveDashboardSnapshot,
} from '../types/programme';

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
    () => {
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
    () => {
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
    () => {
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
    () => {
      callback(null);
    }
  );
}
