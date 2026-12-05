import { Suspense, lazy, useEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/authContext';
import { ToastProvider } from './components/ui/Toast';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { MaintenanceScreen } from './components/common/MaintenanceScreen';
import { InAppAppPrompt } from './components/pwa/InAppAppPrompt';
import { AppLoadingScreen } from './components/ui/Loading';
import { useMaintenanceMode } from './hooks/useMaintenanceMode';
import { LandingPage } from './pages/LandingPage';
import { subscribeServiceWorkerNavigation } from './services/pushNotificationService';

const AboutPage = lazy(() =>
  import('./pages/AboutPage').then((m) => ({ default: m.AboutPage }))
);
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const RegisterPage = lazy(() =>
  import('./pages/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const AccountStatusPage = lazy(() =>
  import('./pages/AccountStatusPage').then((m) => ({
    default: m.AccountStatusPage,
  }))
);
const StudentModulePage = lazy(() =>
  import('./pages/student/StudentModulePage').then((m) => ({
    default: m.StudentModulePage,
  }))
);
const TeacherModulePage = lazy(() =>
  import('./pages/teacher/TeacherModulePage').then((m) => ({
    default: m.TeacherModulePage,
  }))
);
const TeacherSignupPage = lazy(() =>
  import('./pages/teacher/TeacherSignupPage').then((m) => ({
    default: m.TeacherSignupPage,
  }))
);

function ScrollManager() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      const targetId = hash.replace(/^#/, '');
      const timer = window.setTimeout(() => {
        const element = document.getElementById(targetId);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
      return () => window.clearTimeout(timer);
    }

    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    return undefined;
  }, [pathname, hash]);

  return null;
}

function NotificationNavigationBridge() {
  const navigate = useNavigate();

  useEffect(() => {
    return subscribeServiceWorkerNavigation((route) => {
      navigate(route);
    });
  }, [navigate]);

  return null;
}

function AppContent() {
  const { pathname } = useLocation();
  const { user, role, loading: authLoading } = useAuth();
  const { loading: maintenanceLoading, maintenanceMode } = useMaintenanceMode();

  if (maintenanceLoading) {
    return <AppLoadingScreen message="Loading site..." />;
  }

  const isSignInPath = pathname === '/login' || pathname === '/teacher/login';
  const isTeacherPath =
    pathname === '/teacher' || pathname.startsWith('/teacher/');

  if (maintenanceMode) {
    if (!isSignInPath) {
      if (isTeacherPath) {
        if (authLoading) {
          return <AppLoadingScreen message="Checking administrator access..." />;
        }
        if (!user || role !== 'TEACHER_ADMIN') {
          return <MaintenanceScreen />;
        }
      } else {
        return <MaintenanceScreen />;
      }
    }
  }

  return (
    <>
      {!maintenanceMode ? <InAppAppPrompt /> : null}
      <Suspense fallback={<AppLoadingScreen message="Loading page..." />}>
        <Routes>
              {/* Public Routes */}
              <Route path="/" element={<LandingPage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/account-status" element={<AccountStatusPage />} />
              <Route path="/teacher/login" element={<Navigate to="/login" replace />} />
              <Route path="/teacher/signup" element={<TeacherSignupPage />} />

              {/* Student Portal Routes */}
              <Route
                path="/student"
                element={
                  <ProtectedRoute allowedRole="STUDENT">
                    <StudentModulePage section="overview" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/classes"
                element={
                  <ProtectedRoute allowedRole="STUDENT">
                    <StudentModulePage section="classes" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/attendance"
                element={
                  <ProtectedRoute allowedRole="STUDENT">
                    <StudentModulePage section="attendance" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/announcements"
                element={
                  <ProtectedRoute allowedRole="STUDENT">
                    <StudentModulePage section="announcements" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/notifications"
                element={
                  <ProtectedRoute allowedRole="STUDENT">
                    <StudentModulePage section="notifications" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/profile"
                element={
                  <ProtectedRoute allowedRole="STUDENT">
                    <StudentModulePage section="profile" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/settings"
                element={
                  <ProtectedRoute allowedRole="STUDENT">
                    <StudentModulePage section="profile" />
                  </ProtectedRoute>
                }
              />

              {/* Teacher Admin Portal Routes */}
              <Route
                path="/teacher"
                element={
                  <ProtectedRoute allowedRole="TEACHER_ADMIN">
                    <TeacherModulePage section="overview" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/participants"
                element={
                  <ProtectedRoute allowedRole="TEACHER_ADMIN">
                    <TeacherModulePage section="participants" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/classes"
                element={
                  <ProtectedRoute allowedRole="TEACHER_ADMIN">
                    <TeacherModulePage section="classes" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/attendance"
                element={
                  <ProtectedRoute allowedRole="TEACHER_ADMIN">
                    <TeacherModulePage section="attendance" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/announcements"
                element={
                  <ProtectedRoute allowedRole="TEACHER_ADMIN">
                    <TeacherModulePage section="announcements" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/notifications"
                element={
                  <ProtectedRoute allowedRole="TEACHER_ADMIN">
                    <TeacherModulePage section="notifications" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/reports"
                element={
                  <ProtectedRoute allowedRole="TEACHER_ADMIN">
                    <TeacherModulePage section="reports" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/settings"
                element={
                  <ProtectedRoute allowedRole="TEACHER_ADMIN">
                    <TeacherModulePage section="settings" />
                  </ProtectedRoute>
                }
              />

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
    </>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <ScrollManager />
          <NotificationNavigationBridge />
          <AppContent />
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
