import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { auth, isFirebaseReady } from '../lib/firebase';
import { isFirebaseConfigured } from '../config/firebaseConfig';
import { clearApiSubscriptionCache } from '../services/apiSubscription';
import {
  isTeacherAuthFlowActive,
  refreshVerificationStatus,
  resolveAccountState,
} from '../services/authService';
import { reportRuntimeIssue } from '../services/diagnosticsService';
import {
  disableBrowserPushNotifications,
  syncExistingPushTokenIfGranted,
} from '../services/pushNotificationService';
import { subscribeToStudentProfile } from '../services/studentService';
import type { StudentAccountStatus, UserRole } from '../types/programme';
import { getReadableAuthError } from '../utils/firebaseErrors';
import { useSmoothLoading } from '../hooks/useSmoothLoading';
import { AuthContext, type AuthContextValue } from './authContext';

const DEVICE_ACCOUNT_STORAGE_KEY = 'webdev_saved_device_account_v1';

interface SavedDeviceAccount {
  uid: string;
  email: string;
  role: UserRole;
  canManageTeachers?: boolean;
  studentStatus: StudentAccountStatus | null;
  studentId?: string;
  statusReason?: string;
  savedAt: string;
}

function readSavedDeviceAccount(uid: string): SavedDeviceAccount | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(DEVICE_ACCOUNT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDeviceAccount>;
    if (
      parsed.uid !== uid ||
      (parsed.role !== 'STUDENT' && parsed.role !== 'TEACHER_ADMIN')
    ) {
      return null;
    }
    return {
      uid: parsed.uid,
      email: typeof parsed.email === 'string' ? parsed.email : '',
      role: parsed.role,
      canManageTeachers:
        parsed.role === 'TEACHER_ADMIN' && parsed.canManageTeachers === true,
      studentStatus: parsed.studentStatus ?? null,
      studentId: parsed.studentId,
      statusReason: parsed.statusReason,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
    };
  } catch {
    return null;
  }
}

function writeSavedDeviceAccount(account: SavedDeviceAccount): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      DEVICE_ACCOUNT_STORAGE_KEY,
      JSON.stringify(account)
    );
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

function clearSavedDeviceAccount(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DEVICE_ACCOUNT_STORAGE_KEY);
    window.localStorage.removeItem('webdev_last_route_v1');
  } catch {
    // Ignore
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const firebaseConfigured = isFirebaseConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [canManageTeachers, setCanManageTeachers] = useState<boolean>(false);
  const [studentStatus, setStudentStatus] = useState<StudentAccountStatus | null>(null);
  const [studentId, setStudentId] = useState<string | undefined>(undefined);
  const [statusReason, setStatusReason] = useState<string | undefined>(undefined);
  const [rawLoading, setRawLoading] = useState<boolean>(isFirebaseReady);
  const [authError, setAuthError] = useState<string | null>(null);
  const { showLoader: loading, progress: loadingProgress } = useSmoothLoading(rawLoading);

  const syncUserState = useCallback(async (firebaseUser: User | null) => {
    setAuthError(null);

    if (!firebaseUser) {
      clearApiSubscriptionCache();
      clearSavedDeviceAccount();
      setUser(null);
      setRole(null);
      setCanManageTeachers(false);
      setStudentStatus(null);
      setStudentId(undefined);
      setStatusReason(undefined);
      setRawLoading(false);
      return;
    }

    const cached = readSavedDeviceAccount(firebaseUser.uid);
    if (cached) {
      setUser(firebaseUser);
      setRole(cached.role);
      setCanManageTeachers(Boolean(cached.canManageTeachers));
      setStudentStatus(cached.studentStatus);
      setStudentId(cached.studentId);
      setStatusReason(cached.statusReason);
      setRawLoading(false);
    }

    try {
      const resolved = await resolveAccountState(firebaseUser);
      setUser(firebaseUser);
      setRole(resolved.role);
      setCanManageTeachers(resolved.canManageTeachers);
      setStudentStatus(resolved.studentStatus);
      setStudentId(resolved.studentId);
      setStatusReason(resolved.statusReason);
      writeSavedDeviceAccount({
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        role: resolved.role,
        canManageTeachers: resolved.canManageTeachers,
        studentStatus: resolved.studentStatus,
        studentId: resolved.studentId,
        statusReason: resolved.statusReason,
        savedAt: new Date().toISOString(),
      });
    } catch (error) {
      reportRuntimeIssue(
        'auth-session-sync',
        'runtime',
        'Failed to resolve signed-in account state',
        error
      );
      setUser(firebaseUser);
      if (cached) {
        setRole(cached.role);
        setCanManageTeachers(Boolean(cached.canManageTeachers));
        setStudentStatus(cached.studentStatus);
        setStudentId(cached.studentId);
        setStatusReason(cached.statusReason);
        setAuthError(getReadableAuthError(error));
      } else {
        setRole('STUDENT');
        setCanManageTeachers(false);
        setStudentStatus(
          firebaseUser.emailVerified
            ? 'AWAITING_APPROVAL'
            : 'EMAIL_VERIFICATION_PENDING'
        );
        setStudentId(undefined);
        setAuthError(getReadableAuthError(error));
      }
    } finally {
      setRawLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isFirebaseReady || !auth) {
      return;
    }

    const unsubscribe = onAuthStateChanged(
      auth,
      (firebaseUser) => {
        if (isTeacherAuthFlowActive()) {
          return;
        }
        void syncUserState(firebaseUser);
      },
      (error) => {
        setAuthError(getReadableAuthError(error));
        setRawLoading(false);
      }
    );

    return () => unsubscribe();
  }, [syncUserState]);

  // Keep push notifications synced on the device whenever a verified account is active
  useEffect(() => {
    if (!user?.emailVerified) return;
    void syncExistingPushTokenIfGranted().catch(() => undefined);
  }, [user?.uid, user?.emailVerified]);

  useEffect(() => {
    if (!user || role !== 'STUDENT') return;

    const unsubscribe = subscribeToStudentProfile(
      user.uid,
      (profile) => {
        if (!profile) return;
        const nextStatus =
          typeof profile.accountStatus === 'string'
            ? (profile.accountStatus as StudentAccountStatus)
            : null;
        const nextStudentId =
          typeof profile.studentId === 'string' && profile.studentId.length > 0
            ? profile.studentId
            : undefined;
        const nextReason =
          typeof profile.statusReason === 'string' &&
          profile.statusReason.length > 0
            ? profile.statusReason
            : undefined;

        if (nextStatus) {
          setStudentStatus(nextStatus);
        }
        setStudentId(nextStudentId);
        setStatusReason(nextReason);

        writeSavedDeviceAccount({
          uid: user.uid,
          email: user.email || '',
          role: 'STUDENT',
          studentStatus:
            nextStatus ?? readSavedDeviceAccount(user.uid)?.studentStatus ?? null,
          studentId: nextStudentId,
          statusReason: nextReason,
          savedAt: new Date().toISOString(),
        });
      },
      (err) => {
        reportRuntimeIssue(
          'auth-student-profile-listener',
          'runtime',
          `Student profile sync error for ${user.uid}`,
          err
        );
      }
    );

    return () => unsubscribe();
  }, [user, role]);

  const refreshSession = useCallback(async () => {
    if (!auth || !auth.currentUser) return;
    const { accountState } = await refreshVerificationStatus();
    if (auth.currentUser && accountState) {
      setUser(auth.currentUser);
      setRole(accountState.role);
      setCanManageTeachers(accountState.canManageTeachers);
      setStudentStatus(accountState.studentStatus);
      setStudentId(accountState.studentId);
      setStatusReason(accountState.statusReason);
      writeSavedDeviceAccount({
        uid: auth.currentUser.uid,
        email: auth.currentUser.email || '',
        role: accountState.role,
        canManageTeachers: accountState.canManageTeachers,
        studentStatus: accountState.studentStatus,
        studentId: accountState.studentId,
        statusReason: accountState.statusReason,
        savedAt: new Date().toISOString(),
      });
    }
  }, []);

  const signOutPromiseRef = useRef<Promise<void> | null>(null);

  const signOutUser = useCallback(async () => {
    if (signOutPromiseRef.current) {
      return signOutPromiseRef.current;
    }

    const task = (async () => {
      try {
        clearApiSubscriptionCache();
        clearSavedDeviceAccount();
        await Promise.race([
          disableBrowserPushNotifications().catch(() => undefined),
          new Promise<void>((resolve) => {
            window.setTimeout(resolve, 1200);
          }),
        ]);
        if (!auth) return;
        await signOut(auth);
      } finally {
        signOutPromiseRef.current = null;
      }
    })();

    signOutPromiseRef.current = task;
    return task;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      role,
      studentStatus,
      studentId,
      statusReason,
      loading,
      loadingProgress,
      firebaseConfigured,
      authError,
      isTeacher: role === 'TEACHER_ADMIN',
      isStudent: role === 'STUDENT',
      canManageTeachers: role === 'TEACHER_ADMIN' && canManageTeachers,
      refreshSession,
      signOutUser,
    }),
    [
      user,
      role,
      canManageTeachers,
      studentStatus,
      studentId,
      statusReason,
      loading,
      loadingProgress,
      firebaseConfigured,
      authError,
      refreshSession,
      signOutUser,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
