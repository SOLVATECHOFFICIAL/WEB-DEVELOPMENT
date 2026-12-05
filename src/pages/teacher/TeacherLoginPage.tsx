import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { PublicLayout } from '../../components/layout/PublicLayout';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { SeoHead } from '../../components/seo/SeoHead';
import { FirebaseConfigNotice } from '../../components/common/FirebaseConfigNotice';
import {
  AlertBanner,
  AppLoadingScreen,
  Button,
  Card,
} from '../../components/ui';
import { getFirebaseConfigStatus } from '../../config/firebaseConfig';
import { useAuth } from '../../context/authContext';
import {
  fetchTeacherSignupStatus,
  loginTeacherWithGoogle,
} from '../../services/authService';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface LocationState {
  from?: string;
}

export function TeacherLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    user,
    role,
    loading,
    loadingProgress,
    firebaseConfigured,
    authError,
    refreshSession,
  } = useAuth();

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [teacherSignupVisible, setTeacherSignupVisible] = useState(false);

  const requestedPath = (location.state as LocationState | null)?.from;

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

  if (!submitting && user && role) {
    const target =
      role === 'TEACHER_ADMIN'
        ? requestedPath && requestedPath.startsWith('/teacher')
          ? requestedPath
          : '/teacher'
        : '/student';
    return <Navigate to={target} replace />;
  }

  const handleTeacherGoogleLogin = async () => {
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

    setSubmitting(true);
    try {
      await loginTeacherWithGoogle();
      await refreshSession();
      const target =
        requestedPath && requestedPath.startsWith('/teacher')
          ? requestedPath
          : '/teacher';
      navigate(target, { replace: true });
    } catch (error) {
      setFeedback(getReadableAuthError(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicLayout>
      <SeoHead
        title="Instructor Sign In — WEBDEV"
        description="Authorized instructor portal access for WEBDEV."
        noIndex
      />
      <section className="mx-auto max-w-md px-4 py-10 sm:px-6 sm:py-16">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandLogo to="" size="lg" showWordmark={false} />
          <p className="mt-4 text-xs font-semibold uppercase tracking-[0.08em] text-[#2563EB]">
            Instructor Administration
          </p>
          <h1 className="font-display mt-1.5 text-2xl font-bold tracking-tight text-[#102A43] sm:text-3xl">
            Instructor Sign In
          </h1>
          <p className="mt-1.5 text-sm text-[#64748B]">
            Sign in with your authorized Teacher Admin Google account.
          </p>
        </div>

        <div className="mb-5">
          <FirebaseConfigNotice compact />
        </div>

        <Card padding="lg" className="space-y-5">
          <div className="flex items-start gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs leading-relaxed text-[#475569]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
            <span>
              Access is restricted to authorized WEBDEV Teacher Admins.
            </span>
          </div>

          {feedback || authError ? (
            <AlertBanner
              tone="error"
              title="Teacher Access Notice"
              message={feedback ?? authError ?? ''}
            />
          ) : null}

          <Button
            fullWidth
            onClick={handleTeacherGoogleLogin}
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
              {submitting ? 'Signing in...' : 'Continue with Google'}
            </span>
          </Button>

          <div className="space-y-2 border-t border-[#E2E8F0] pt-4 text-center text-xs text-[#64748B]">
            {teacherSignupVisible ? (
              <div>
                <span>New authorized instructor? </span>
                <Link
                  to="/teacher/signup"
                  className="font-medium text-[#2563EB] hover:underline"
                >
                  Create Teacher Account
                </Link>
              </div>
            ) : null}
            <div>
              <span>Student participant? </span>
              <Link to="/login" className="font-medium text-[#2563EB] hover:underline">
                Use Student Sign In
              </Link>
            </div>
          </div>
        </Card>
      </section>
    </PublicLayout>
  );
}
