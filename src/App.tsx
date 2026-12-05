import { Suspense, lazy, useEffect, useRef } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { useAuth } from './context/authContext';
import { ToastProvider } from './components/ui/Toast';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { MaintenanceScreen } from './components/common/MaintenanceScreen';
import { InAppAppPrompt } from './components/pwa/InAppAppPrompt';
import { ScreenBorderFrame } from './components/theme/ScreenBorderFrame';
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

const LAST_ROUTE_STORAGE_KEY = 'webdev_last_route_v1';
const SCROLL_MAP_STORAGE_KEY = 'webdev_scroll_positions_v1';

function readScrollMap(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SCROLL_MAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        clean[key] = val;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveScrollPosition(routeKey: string, y: number): void {
  if (typeof window === 'undefined' || !routeKey) return;
  try {
    const map = readScrollMap();
    map[routeKey] = Math.max(0, Math.round(y));
    window.localStorage.setItem(SCROLL_MAP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

function isProtectedPath(path: string): boolean {
  return path.startsWith('/student') || path.startsWith('/teacher');
}

function RouteAndScrollPersistence() {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const { user, role, loading: authLoading } = useAuth();
  const initialBootPathRef = useRef<string | null>(null);
  const restoredInitialRouteRef = useRef(false);
  const routeKey = `${pathname}${search}`;

  // Capture initial entry path once on boot
  if (initialBootPathRef.current === null) {
    initialBootPathRef.current = `${pathname}${search}${hash}`;
  }

  // Restore last route on fresh return to root '/'
  useEffect(() => {
    if (restoredInitialRouteRef.current) return;
    if (initialBootPathRef.current !== '/') {
      restoredInitialRouteRef.current = true;
      return;
    }

    try {
      const savedRoute = window.localStorage.getItem(LAST_ROUTE_STORAGE_KEY);
      if (!savedRoute || savedRoute === '/' || savedRoute === '/teacher/login') {
        restoredInitialRouteRef.current = true;
        return;
      }

      if (isProtectedPath(savedRoute)) {
        if (authLoading) return;
        restoredInitialRouteRef.current = true;
        if (user && role) {
          navigate(savedRoute, { replace: true });
        }
        return;
      }

      restoredInitialRouteRef.current = true;
      navigate(savedRoute, { replace: true });
    } catch {
      restoredInitialRouteRef.current = true;
    }
  }, [authLoading, user, role, navigate]);

  // Persist active route (once initial boot check completes)
  useEffect(() => {
    if (!restoredInitialRouteRef.current) return;
    try {
      window.localStorage.setItem(
        LAST_ROUTE_STORAGE_KEY,
        `${pathname}${search}${hash}`
      );
    } catch {
      // Ignore storage errors
    }
  }, [pathname, search, hash]);

  // Restore scroll position or jump to hash, and persist scroll position on scroll/hide
  useEffect(() => {
    if (hash) {
      const targetId = hash.replace(/^#/, '');
      const timer = window.setTimeout(() => {
        const element = document.getElementById(targetId);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 40);
      return () => window.clearTimeout(timer);
    }

    const savedY = readScrollMap()[routeKey] ?? 0;
    if (savedY > 0) {
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: savedY, left: 0, behavior: 'auto' });
      });
    } else {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }

    let saveTimer: number | null = null;
    const persistNow = () => {
      saveScrollPosition(routeKey, window.scrollY || 0);
    };
    const handleScroll = () => {
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(persistNow, 120);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pagehide', persistNow);
    return () => {
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      persistNow();
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pagehide', persistNow);
    };
  }, [routeKey, hash]);

  return null;
}

function IdleRoutePrefetcher() {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import('./pages/LoginPage').catch(() => undefined);
      void import('./pages/AboutPage').catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(timer);
  }, []);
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
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <ScreenBorderFrame />
            <RouteAndScrollPersistence />
            <IdleRoutePrefetcher />
            <NotificationNavigationBridge />
            <AppContent />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
