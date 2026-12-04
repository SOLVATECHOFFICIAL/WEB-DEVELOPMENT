import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, isFirebaseReady } from '../lib/firebase';
import { isFirebaseConfigured } from '../config/firebaseConfig';
import {
  refreshVerificationStatus,
  resolveAccountState,
} from '../services/authService';
import type { StudentAccountStatus, UserRole } from '../types/programme';
import { getReadableAuthError } from '../utils/firebaseErrors';
import { useSmoothLoading } from '../hooks/useSmoothLoading';
import { AuthContext, type AuthContextValue } from './authContext';

export function AuthProvider({ children }: { children: ReactNode }) {
  const firebaseConfigured = isFirebaseConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [studentStatus, setStudentStatus] = useState<StudentAccountStatus | null>(null);
  const [studentId, setStudentId] = useState<string | undefined>(undefined);
  const [statusReason, setStatusReason] = useState<string | undefined>(undefined);
  const [rawLoading, setRawLoading] = useState<boolean>(isFirebaseReady);
  const [authError, setAuthError] = useState<string | null>(null);
  const { showLoader: loading, progress: loadingProgress } = useSmoothLoading(rawLoading);

  const syncUserState = useCallback(async (firebaseUser: User | null) => {
    setAuthError(null);

    if (!firebaseUser) {
      setUser(null);
      setRole(null);
      setStudentStatus(null);
      setStudentId(undefined);
      setStatusReason(undefined);
      setRawLoading(false);
      return;
    }

    try {
      const resolved = await resolveAccountState(firebaseUser);
      setUser(firebaseUser);
      setRole(resolved.role);
      setStudentStatus(resolved.studentStatus);
      setStudentId(resolved.studentId);
      setStatusReason(resolved.statusReason);
    } catch (error) {
      setUser(firebaseUser);
      setRole('STUDENT');
      setStudentStatus(
        firebaseUser.emailVerified
          ? 'AWAITING_APPROVAL'
          : 'EMAIL_VERIFICATION_PENDING'
      );
      setStudentId(undefined);
      setAuthError(getReadableAuthError(error));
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
        void syncUserState(firebaseUser);
      },
      (error) => {
        setAuthError(getReadableAuthError(error));
        setRawLoading(false);
      }
    );

    return () => unsubscribe();
  }, [syncUserState]);

  useEffect(() => {
    if (!db || !user || role !== 'STUDENT') return;

    const studentRef = doc(db, 'studentProfiles', user.uid);
    const unsubscribe = onSnapshot(
      studentRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        if (typeof data?.accountStatus === 'string') {
          setStudentStatus(data.accountStatus as StudentAccountStatus);
        }
        setStudentId(
          typeof data?.studentId === 'string' && data.studentId.length > 0
            ? data.studentId
            : undefined
        );
        setStatusReason(
          typeof data?.statusReason === 'string' && data.statusReason.length > 0
            ? data.statusReason
            : undefined
        );
      },
      () => {
        // Non-fatal if rules deny before verification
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
      setStudentStatus(accountState.studentStatus);
      setStudentId(accountState.studentId);
      setStatusReason(accountState.statusReason);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    if (!auth) return;
    await signOut(auth);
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
      refreshSession,
      signOutUser,
    }),
    [
      user,
      role,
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
