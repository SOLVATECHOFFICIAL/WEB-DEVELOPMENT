import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { PublicLayout } from '../components/layout/PublicLayout';
import { BrandLogo } from '../components/brand/BrandLogo';
import { SeoHead } from '../components/seo/SeoHead';
import { FirebaseConfigNotice } from '../components/common/FirebaseConfigNotice';
import { getFirebaseConfigStatus } from '../config/firebaseConfig';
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
import { useRegistrationStatus } from '../hooks/useRegistrationStatus';
import {
  fetchTeacherSignupStatus,
  loginStudentWithEmail,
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
  } = useAuth();
  const { loading: regStatusLoading, registrationOpen } =
    useRegistrationStatus();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [teacherSignupVisible, setTeacherSignupVisible] = useState(false);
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

  if (user && role) {
    const target =
      role === 'TEACHER_ADMIN'
        ? requestedPath && requestedPath.startsWith('/teacher')
          ? requestedPath
          : '/teacher'
        : requestedPath && requestedPath.startsWith('/student')
          ? requestedPath
          : '/student';
    return <Navigate to={target} replace />;
  }

  const handleStudentLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setFeedback(null);

    if (!firebaseConfigured) {
      const missing = getFirebaseConfigStatus().missingFields;
      setFeedback(
        missing.length > 0
          ? `Firebase client SDK is not initialized. Missing config fields: ${missing.join(', ')}.`
          : 'Firebase client SDK failed to initialize.'
      );
      return;
    }

    if (!email.trim() || !password) {
      setFeedback('Enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      const accountState = await loginStudentWithEmail(email, password);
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
        message: 'Enter the email address associated with your student account.',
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
          <h1 className="font-display mt-4 text-2xl font-bold tracking-tight text-[#102A43] sm:text-3xl">
            Sign in to WEBDEV
          </h1>
          <p className="mt-1.5 text-sm text-[#64748B]">
            Enter your email and password to access your portal.
          </p>
        </div>

        <div className="mb-5">
          <FirebaseConfigNotice compact />
        </div>

        <Card padding="lg">
          {shouldShowClosedNotice ? (
            <div className="mb-5">
              <AlertBanner
                tone="warning"
                title="Registration Form Closed"
                message="The student registration form has been closed for now. Please sign in if you already have an account, or check back later when registration reopens."
              />
            </div>
          ) : null}

          <form onSubmit={handleStudentLogin} className="space-y-4" noValidate>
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
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="block w-full min-h-[44px] rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#172033] placeholder:text-[#64748B]/70 transition-colors focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
              />
            </div>

            {feedback || authError ? (
              <AlertBanner tone="error" message={feedback ?? authError ?? ''} />
            ) : null}

            <Button type="submit" fullWidth loading={submitting}>
              {submitting ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>

          <div className="mt-6 space-y-2.5 border-t border-[#E2E8F0] pt-5 text-center text-xs text-[#64748B]">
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
            <div>
              <span>Programme instructor? </span>
              <Link
                to="/teacher/login"
                className="font-medium text-[#102A43] hover:text-[#2563EB] hover:underline"
              >
                Instructor Sign In
              </Link>
            </div>
          </div>

          {teacherSignupVisible ? (
            <div className="mt-5 rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] p-3.5 text-center">
              <p className="text-xs font-medium text-[#102A43]">
                Teacher Account Creation Open
              </p>
              <Link
                to="/teacher/signup"
                className="mt-2 inline-flex min-h-[40px] items-center justify-center rounded-lg border border-[#2563EB] bg-white px-4 py-1.5 text-xs font-medium text-[#2563EB] transition-colors hover:bg-[#EFF6FF]"
              >
                Create Teacher Account
              </Link>
            </div>
          ) : null}
        </Card>
      </section>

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
            placeholder="student@example.com"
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
