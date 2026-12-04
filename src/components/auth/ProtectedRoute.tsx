import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/authContext';
import type { UserRole } from '../../types/programme';
import { AppLoadingScreen } from '../ui/Loading';

interface ProtectedRouteProps {
  allowedRole: UserRole;
  children: ReactNode;
}

export function ProtectedRoute({ allowedRole, children }: ProtectedRouteProps) {
  const { user, role, studentStatus, loading, firebaseConfigured } = useAuth();
  const location = useLocation();

  if (loading) {
    return <AppLoadingScreen message="Verifying access..." />;
  }

  if (!firebaseConfigured || !user) {
    return (
      <Navigate
        to={allowedRole === 'TEACHER_ADMIN' ? '/teacher/login' : '/login'}
        state={{ from: `${location.pathname}${location.search}` }}
        replace
      />
    );
  }

  if (allowedRole === 'TEACHER_ADMIN') {
    if (role !== 'TEACHER_ADMIN') {
      const target = studentStatus === 'APPROVED' ? '/student' : '/account-status';
      return <Navigate to={target} replace />;
    }
    return <>{children}</>;
  }

  if (role === 'TEACHER_ADMIN') {
    return <Navigate to="/teacher" replace />;
  }

  if (!user.emailVerified || studentStatus !== 'APPROVED') {
    return <Navigate to="/account-status" replace />;
  }

  return <>{children}</>;
}
