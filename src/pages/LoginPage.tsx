import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { PublicLayout } from '../components/layout/PublicLayout';
import { BrandLogo } from '../components/brand/BrandLogo';
import { SeoHead } from '../components/seo/SeoHead';
import { FirebaseConfigNotice } from '../components/common/FirebaseConfigNotice';
import { TeacherSignupFlow } from '../components/auth/TeacherSignupFlow';
import {
  AlertBanner,
  AppLoadingScreen,
  Button,
  Card,
  FormInput,
  Modal,
} from '../components/ui';
import { useAuth } from '../context/authContext';
import { useToast } from '../context/toastContext';
import { useMaintenanceMode } from '../hooks/useMaintenanceMode';
import { useRegistrationStatus } from '../hooks/useRegistrationStatus';
import {
  cancelTeacherSignupFlow,
  fetchTeacherSignupStatus,
  loginWithEmailPassword,
  sendStudentPasswordReset,
} from '../services/authService';
import { getReadableAuthError } from '../utils/firebaseErrors';

interface LocationState {
  from?: string;
  registrationClosedNotice?: boolean;
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const {
    user,
    role,
    loading,
    loadingProgress,
    firebaseConfigured,
    authError,
    signOutUser,
  } = useAuth();
  const { maintenanceMode } = useMaintenanceMode();
  const { loading: regStatusLoading, registrationOpen } =
    useRegistrationStatus();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [teacherSignupVisible, setTeacherSignupVisible] = useState(false);
  const [teacherModalOpen, setTeacherModalOpen] = useState(false);
  const [closingTeacherModal, setClosingTeacherModal] = useState(false);
  const [showClosedNoticeFromClick, setShowClosedNoticeFromClick] =
    useState(false);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const locationState = location.state as LocationState | null;
  const requestedPath = locationState?.from;
  const shouldShowClosedNotice =
    !regStatusLoading &&
    !registrationOpen &&
    (Boolean(locationState?.registrationClosedNotice) ||
      showClosedNoticeFromClick);

  useEffect(() => {
    let active = true;
    const loadVisibility = async () => {
      try {
        const status = await fetchTeacherSignupStatus();
        if (active) {
          setTeacherSignupVisible(
            status.teacherSignupEnabled && !status.seatsFull
          );
        }
      } catch {
        if (active) {
          setTeacherSignupVisible(false);
        }
      }
    };
    void loadVisibility();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <AppLoadingScreen
        message="Opening your account..."
        progress={loadingProgress}
      />
    );
  }

  if (!submitting && !teacherModalOpen && user && role) {
    if (role === 'TEACHER_ADMIN') {
      const target =
        requestedPath && requestedPath.startsWith('/teacher')
          ? requestedPath
          : '/teacher';
      return <Navigate to={target} replace />;
    }
    if (!maintenanceMode) {
      const target =
        requestedPath && requestedPath.startsWith('/student')
          ? requestedPath
          : '/student';
      return <Navigate to={target} replace />;
    }
  }

  const handleUnifiedLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setFeedback(null);

    if (!firebaseConfigured) {
      setFeedback(
        'This portal is currently completing configuration. Please try again shortly.'
      );
      return;
    }

    if (!email.trim() || !password) {
      setFeedback('Enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      const accountState = await loginWithEmailPassword(email, password);
      if (maintenanceMode && accountState.role !== 'TEACHER_ADMIN') {
        await signOutUser();
        setFeedback(
          'Scheduled system maintenance is currently active. Only authorized administrators may sign in at this time.'
        );
        return;
      }
      if (accountState.role === 'TEACHER_ADMIN') {
        const target =
          requestedPath && requestedPath.startsWith('/teacher')
            ? requestedPath
            : '/teacher';
        navigate(target, { replace: true });
      } else {
        const target =
          requestedPath && requestedPath.startsWith('/student')
            ? requestedPath
            : '/student';
        navigate(target, { replace: true });
      }
    } catch (error) {
      setFeedback(getReadableAuthError(error));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (resetSubmitting) return;
    setResetFeedback(null);

    if (!resetEmail.trim()) {
      setResetFeedback({
        tone: 'error',
        message: 'Enter the email address associated with your account.',
      });
      return;
    }

    setResetSubmitting(true);
    try {
      await sendStudentPasswordReset(resetEmail);
      setResetFeedback({
        tone: 'success',
        message:
          'Password reset instructions have been sent if an account exists for that email address.',
      });
      showToast({
        tone: 'success',
        title: 'Password reset email sent',
        description: 'Check your inbox for reset instructions.',
      });
    } catch (error) {
      setResetFeedback({
        tone: 'error',
        message: getReadableAuthError(error),
      });
    } finally {
      setResetSubmitting(false);
    }
  };

  const closeTeacherModal = async () => {
    if (closingTeacherModal) return;
    setClosingTeacherModal(true);
    try {
      await cancelTeacherSignupFlow();
      setTeacherModalOpen(false);
    } finally {
      setClosingTeacherModal(false);
    }
  };

  return (
    <PublicLayout>
      <SeoHead
        title="Sign In — WEBDEV Smart Attendance Management System"
        description="Sign in to the WEBDEV portal to view scheduled classes, mark attendance, read announcements, and review attendance reports."
        canonicalPath="/login"
      />
      <section className="mx-auto max-w-md px-4 py-10 sm:px-6 sm:py-16">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandLogo to="" size="lg" showWordmark={false} />
          <h1 className="font-display mt-4 text-2xl font-extrabold tracking-tight text-[#102A43] sm:text-3xl">
            Sign in to WEBDEV
          </h1>
          <p className="mt-1.5 text-sm font-medium text-[#64748B]">
            Sign in with your email address and password.
          </p>
        </div>

        <FirebaseConfigNotice compact />

        <Card padding="lg">
          {maintenanceMode ? (
            <div className="mb-5 space-y-3">
              <AlertBanner
                tone="warning"
                title="Scheduled System Maintenance"
                message="The portal is temporarily unavailable while scheduled maintenance is underway. Only authorized administrators may sign in at this time."
              />
              {user && role !== 'TEACHER_ADMIN' ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569]">
                  <span className="truncate">
                    Signed in as {user.email || 'student'}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void signOutUser()}
                  >
                    Sign Out
                  </Button>
                </div>
              ) : null}
            </div>
          ) : shouldShowClosedNotice ? (
            <div className="mb-5">
              <AlertBanner
                tone="warning"
                title="Registration Form Closed"
                message="The student registration form has been closed for now. Please sign in if you already have an account, or check back later when registration reopens."
              />
            </div>
          ) : null}

          <form onSubmit={handleUnifiedLogin} className="space-y-4" noValidate>
            <FormInput
              label="Email Address"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="login-password"
                  className="block text-sm font-medium text-[#172033]"
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(email);
                    setResetFeedback(null);
                    setResetOpen(true);
                  }}
                  className="text-xs font-medium text-[#2563EB] hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="block w-full min-h-[44px] rounded-lg border border-[#E2E8F0] bg-white pl-3.5 pr-11 py-2.5 text-sm text-[#172033] placeholder:text-[#64748B]/70 transition-colors focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-md text-[#64748B] hover:text-[#172033] cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {feedback || authError ? (
              <AlertBanner tone="error" message={feedback ?? authError ?? ''} />
            ) : null}

            <Button type="submit" fullWidth loading={submitting}>
              {submitting ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>

          {!maintenanceMode || teacherSignupVisible ? (
            <div className="mt-6 space-y-3 border-t border-[#E2E8F0] pt-5 text-center text-xs text-[#64748B]">
              {!maintenanceMode ? (
                <div>
                  <span>New student? </span>
                  {!regStatusLoading && registrationOpen ? (
                    <Link
                      to="/register"
                      className="font-medium text-[#2563EB] hover:underline"
                    >
                      Create an account
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowClosedNoticeFromClick(true)}
                      className="font-medium text-[#2563EB] hover:underline cursor-pointer"
                    >
                      Create an account
                    </button>
                  )}
                </div>
              ) : null}

              {teacherSignupVisible ? (
                <div className="pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setTeacherModalOpen(true)}
                  >
                    Teacher
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </Card>
      </section>

      <Modal
        open={teacherModalOpen}
        onClose={() => void closeTeacherModal()}
        title="Teacher Sign-Up"
        description="Verify your authorized Teacher Gmail and create your login password."
        size="sm"
      >
        <TeacherSignupFlow
          firebaseConfigured={firebaseConfigured}
          onSuccess={() => {
            setTeacherModalOpen(false);
            navigate('/teacher', { replace: true });
          }}
          onCancel={() => void closeTeacherModal()}
          onUnavailable={() => setTeacherSignupVisible(false)}
        />
      </Modal>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset Password"
        description="Enter your registered email address to receive a password reset link."
        size="sm"
      >
        <form onSubmit={handlePasswordReset} className="space-y-4" noValidate>
          <FormInput
            label="Email Address"
            name="resetEmail"
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            value={resetEmail}
            onChange={(e) => setResetEmail(e.target.value)}
            required
          />

          {resetFeedback ? (
            <AlertBanner tone={resetFeedback.tone} message={resetFeedback.message} />
          ) : null}

          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              onClick={() => setResetOpen(false)}
              disabled={resetSubmitting}
            >
              Close
            </Button>
            <Button type="submit" loading={resetSubmitting}>
              {resetSubmitting ? 'Sending...' : 'Send Reset Link'}
            </Button>
          </div>
        </form>
      </Modal>
    </PublicLayout>
  );
}
