import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Lock, ShieldCheck } from 'lucide-react';
import { PublicLayout } from '../../components/layout/PublicLayout';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { SeoHead } from '../../components/seo/SeoHead';
import { FirebaseConfigNotice } from '../../components/common/FirebaseConfigNotice';
import {
  AlertBanner,
  AppLoadingScreen,
  Button,
  Card,
  LoadingState,
} from '../../components/ui';
import { getFirebaseConfigStatus } from '../../config/firebaseConfig';
import { useAuth } from '../../context/authContext';
import { useToast } from '../../context/toastContext';
import { useSmoothLoading } from '../../hooks/useSmoothLoading';
import {
  fetchTeacherSignupStatus,
  signupTeacherWithGoogle,
  type TeacherSignupStatus,
} from '../../services/authService';
import { getReadableAuthError } from '../../utils/firebaseErrors';

export function TeacherSignupPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    user,
    role,
    loading,
    loadingProgress,
    firebaseConfigured,
    refreshSession,
  } = useAuth();

  const [checkingStatus, setCheckingStatus] = useState(true);
  const { showLoader: showStatusLoader, progress: statusProgress } =
    useSmoothLoading(checkingStatus);
  const [signupStatus, setSignupStatus] = useState<TeacherSignupStatus>({
    teacherSignupEnabled: false,
    seatsFull: false,
    maxTeachers: 3,
    adminConfigured: false,
  });
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadStatus = async () => {
      try {
        const status = await fetchTeacherSignupStatus();
        if (active) {
          setSignupStatus(status);
        }
      } finally {
        if (active) {
          setCheckingStatus(false);
        }
      }
    };
    void loadStatus();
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

  if (!submitting && user && role) {
    return (
      <Navigate
        to={role === 'TEACHER_ADMIN' ? '/teacher' : '/student'}
        replace
      />
    );
  }

  const handleTeacherSignup = async () => {
    if (submitting) return;
    setErrorMessage(null);

    if (!firebaseConfigured) {
      const missing = getFirebaseConfigStatus().missingFields;
      setErrorMessage(
        missing.length > 0
          ? `Firebase client SDK is not initialized. Missing config fields: ${missing.join(', ')}.`
          : 'Firebase client SDK failed to initialize.'
      );
      return;
    }

    setSubmitting(true);
    try {
      await signupTeacherWithGoogle();
      await refreshSession();
      showToast({
        tone: 'success',
        title: 'Teacher Admin account activated',
        description:
          'You now have full access to the shared WEBDEV Teacher Dashboard.',
      });
      navigate('/teacher', { replace: true });
    } catch (error) {
      const readable = getReadableAuthError(error);
      setErrorMessage(readable);
      const refreshed = await fetchTeacherSignupStatus().catch(() => null);
      if (refreshed) {
        setSignupStatus(refreshed);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const signupAvailable =
    signupStatus.teacherSignupEnabled && !signupStatus.seatsFull;

  return (
    <PublicLayout>
      <SeoHead
        title="Create Teacher Account — WEBDEV"
        description="Authorized instructor account creation portal."
        noIndex
      />
      <section className="mx-auto max-w-md px-4 py-10 sm:px-6 sm:py-16">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandLogo to="" size="lg" showWordmark={false} />
          <p className="mt-4 text-xs font-semibold uppercase tracking-[0.08em] text-[#2563EB]">
            Instructor Onboarding
          </p>
          <h1 className="font-display mt-1.5 text-2xl font-bold tracking-tight text-[#102A43] sm:text-3xl">
            Create Teacher Account
          </h1>
          <p className="mt-2 text-sm text-[#64748B]">
            Activate an authorized Teacher Admin account for the WEBDEV Skill Acquisition Programme.
          </p>
        </div>

        <div className="mb-5">
          <FirebaseConfigNotice compact />
        </div>

        {showStatusLoader ? (
          <LoadingState
            title="Checking availability"
            description="Please wait..."
            progress={statusProgress}
          />
        ) : !signupAvailable ? (
          <Card padding="lg" className="text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-[#D97706]">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="font-display mt-4 text-xl font-semibold text-[#102A43]">
              Teacher Sign-Up Unavailable
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#64748B]">
              {signupStatus.seatsFull
                ? 'All three Teacher Admin seats are filled. New teacher sign-up is closed.'
                : 'Teacher sign-up is currently disabled. Existing teachers can sign in normally.'}
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <Link
                to="/teacher/login"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1D4ED8]"
              >
                Teacher Login
              </Link>
              <Link
                to="/"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-5 py-2.5 text-sm font-medium text-[#172033] hover:bg-[#F8FAFC]"
              >
                Return Home
              </Link>
            </div>
          </Card>
        ) : (
          <Card padding="lg" className="space-y-5">
            <div className="flex items-start gap-3 rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] p-3.5 text-xs leading-relaxed text-[#1E40AF]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
              <span>
                Only pre-authorized Gmail accounts (up to {signupStatus.maxTeachers} instructors) can complete setup.
              </span>
            </div>

            {errorMessage ? (
              <AlertBanner
                tone="error"
                title="Teacher Access Notice"
                message={errorMessage}
              />
            ) : null}

            <Button
              fullWidth
              onClick={handleTeacherSignup}
              loading={submitting}
              disabled={!firebaseConfigured}
            >
              {!submitting ? (
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#FFFFFF"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#E2E8F0"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#CBD5E1"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#F8FAFC"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
              ) : null}
              <span>
                {submitting ? 'Completing setup...' : 'Continue with Google'}
              </span>
            </Button>

            <div className="space-y-2 border-t border-[#E2E8F0] pt-4 text-center text-xs text-[#64748B]">
              <div>
                <span>Already have a teacher account? </span>
                <Link
                  to="/teacher/login"
                  className="font-medium text-[#2563EB] hover:underline"
                >
                  Instructor Sign In
                </Link>
              </div>
              <div>
                <span>Registering as a student? </span>
                <Link
                  to="/register"
                  className="font-medium text-[#102A43] hover:text-[#2563EB] hover:underline"
                >
                  Student Registration
                </Link>
              </div>
            </div>
          </Card>
        )}
      </section>
    </PublicLayout>
  );
}
