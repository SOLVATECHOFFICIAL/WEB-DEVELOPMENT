import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './components/ui/Toast';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { AccountStatusPage } from './pages/AccountStatusPage';
import { StudentModulePage } from './pages/student/StudentModulePage';
import { TeacherLoginPage } from './pages/teacher/TeacherLoginPage';
import { TeacherModulePage } from './pages/teacher/TeacherModulePage';
import { TeacherSignupPage } from './pages/teacher/TeacherSignupPage';

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Routes */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/account-status" element={<AccountStatusPage />} />
            <Route path="/teacher/login" element={<TeacherLoginPage />} />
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
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
