import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { PublicLayout } from '../../components/layout/PublicLayout';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { SeoHead } from '../../components/seo/SeoHead';
import { FirebaseConfigNotice } from '../../components/common/FirebaseConfigNotice';
import { TeacherSignupFlow } from '../../components/auth/TeacherSignupFlow';
import {
  AppLoadingScreen,
  Card,
  LoadingState,
} from '../../components/ui';
import { useAuth } from '../../context/authContext';
import { useSmoothLoading } from '../../hooks/useSmoothLoading';
import {
  fetchTeacherSignupStatus,
  type TeacherSignupStatus,
} from '../../services/authService';

export function TeacherSignupPage() {
  const navigate = useNavigate();
  const { user, role, loading, loadingProgress, firebaseConfigured } =
    useAuth();

  const [checkingStatus, setCheckingStatus] = useState(true);
  const { showLoader: showStatusLoader, progress: statusProgress } =
    useSmoothLoading(checkingStatus);
  const [signupStatus, setSignupStatus] = useState<TeacherSignupStatus>({
    teacherSignupEnabled: false,
    seatsFull: false,
    maxTeachers: 3,
    adminConfigured: false,
  });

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

  if (user && role) {
    return (
      <Navigate
        to={role === 'TEACHER_ADMIN' ? '/teacher' : '/student'}
        replace
      />
    );
  }

  const signupAvailable =
    signupStatus.teacherSignupEnabled && !signupStatus.seatsFull;

  return (
    <PublicLayout>
      <SeoHead
        title="Teacher Sign-Up — WEBDEV"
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
            Teacher Sign-Up
          </h1>
          <p className="mt-2 text-sm text-[#64748B]">
            Verify your authorized Gmail and set your password to sign in at WEBDEV.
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
                : 'Teacher sign-up is currently disabled. Existing teachers can sign in using email and password.'}
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <Link
                to="/login"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1D4ED8]"
              >
                Go to Sign In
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
            <TeacherSignupFlow
              firebaseConfigured={firebaseConfigured}
              onSuccess={() => navigate('/teacher', { replace: true })}
              onUnavailable={() =>
                setSignupStatus((prev) => ({
                  ...prev,
                  teacherSignupEnabled: false,
                }))
              }
            />

            <div className="border-t border-[#E2E8F0] pt-4 text-center text-xs text-[#64748B]">
              Already have an account?{' '}
              <Link to="/login" className="font-medium text-[#2563EB] hover:underline">
                Sign In
              </Link>
            </div>
          </Card>
        )}
      </section>
    </PublicLayout>
  );
}
