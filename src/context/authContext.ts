import { createContext, useContext } from 'react';
import type { User } from 'firebase/auth';
import type { StudentAccountStatus, UserRole } from '../types/programme';

export interface AuthContextValue {
  user: User | null;
  role: UserRole | null;
  studentStatus: StudentAccountStatus | null;
  studentId?: string;
  statusReason?: string;
  loading: boolean;
  loadingProgress: number;
  firebaseConfigured: boolean;
  authError: string | null;
  isTeacher: boolean;
  isStudent: boolean;
  canManageTeachers: boolean;
  refreshSession: () => Promise<void>;
  signOutUser: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return ctx;
}
