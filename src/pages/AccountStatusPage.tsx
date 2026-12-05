import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MailCheck, RefreshCw } from 'lucide-react';
import { PublicLayout } from '../components/layout/PublicLayout';
import { BrandLogo } from '../components/brand/BrandLogo';
import { SeoHead } from '../components/seo/SeoHead';
import { FirebaseConfigNotice } from '../components/common/FirebaseConfigNotice';
import {
  AlertBanner,
  AppLoadingScreen,
  Button,
  Card,
  StatusBadge,
} from '../components/ui';
import { useAuth } from '../context/authContext';
import { useToast } from '../context/toastContext';
import { resendVerificationEmail } from '../services/authService';
import { getReadableAuthError } from '../utils/firebaseErrors';

export function AccountStatusPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    user,
    role,
    studentStatus,
    statusReason,
    loading,
    refreshSession,
    signOutUser,
  } = useAuth();

  const [resending, setResending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'info' | 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      navigate('/login', { replace: true });
      return;
    }
    if (role === 'TEACHER_ADMIN') {
      navigate('/teacher', { replace: true });
      return;
    }
    navigate('/student', { replace: true });
  }, [loading, user, role, studentStatus, navigate]);

  if (loading || !user) {
    return <AppLoadingScreen message="Checking your account status..." />;
  }

  const handleResendVerification = async () => {
    setFeedback(null);
    setResending(true);
    try {
      await resendVerificationEmail();
      setFeedback({
        tone: 'success',
        message: `A verification link has been sent to ${user.email}. Open your inbox and verify your email address, then click Refresh Status below.`,
      });
      showToast({
        tone: 'success',
        title: 'Verification email sent',
        description: 'Check your inbox and spam folder.',
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: getReadableAuthError(error),
      });
    } finally {
      setResending(false);
    }
  };

  const handleRefreshStatus = async () => {
    setFeedback(null);
    setRefreshing(true);
    try {
      await refreshSession();
      setFeedback({
        tone: 'info',
        message: 'Account status refreshed.',
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: getReadableAuthError(error),
      });
    } finally {
      setRefreshing(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutUser();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  const statusMeta = (() => {
    switch (studentStatus) {
      case 'EMAIL_VERIFICATION_PENDING':
        return {
          badgeLabel: 'Email Verification Pending',
          badgeTone: 'warning' as const,
          heading: 'Please verify your email to continue',
          description:
            'Open the verification link sent to your inbox, then refresh your status below.',
        };
      case 'AWAITING_APPROVAL':
        return {
          badgeLabel: 'Pending Approval',
          badgeTone: 'info' as const,
          heading: 'Application pending instructor approval',
          description: 'Your email is verified. Access begins once approved.',
        };
      case 'REJECTED':
        return {
          badgeLabel: 'Application Not Approved',
          badgeTone: 'danger' as const,
          heading: 'Application not approved',
          description:
            'Your application was not approved. Contact a programme instructor if you need assistance.',
        };
      case 'SUSPENDED':
        return {
          badgeLabel: 'Account Suspended',
          badgeTone: 'danger' as const,
          heading: 'Account suspended',
          description:
            'Your student access is currently suspended until restored by an instructor.',
        };
      default:
        return {
          badgeLabel: 'Status Pending',
          badgeTone: 'neutral' as const,
          heading: 'Checking account status',
          description: 'Please wait while we check your application.',
        };
    }
  })();

  return (
    <PublicLayout>
      <SeoHead
        title="Account Status — WEBDEV"
        description="Student account verification and approval portal."
        noIndex
      />
      <section className="mx-auto max-w-lg px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandLogo to="" size="lg" showWordmark={false} />
          <div className="mt-4">
            <StatusBadge label={statusMeta.badgeLabel} tone={statusMeta.badgeTone} />
          </div>
          <h1 className="font-display mt-3 text-2xl font-bold tracking-tight text-[#102A43]">
            {statusMeta.heading}
          </h1>
          <p className="mt-2 text-sm text-[#64748B]">{user.email}</p>
        </div>

        <div className="mb-5">
          <FirebaseConfigNotice compact />
        </div>

        <Card padding="lg" className="space-y-5">
          <p className="text-sm leading-relaxed text-[#172033]">
            {statusMeta.description}
          </p>

          {statusReason ? (
            <AlertBanner
              tone={
                studentStatus === 'REJECTED' || studentStatus === 'SUSPENDED'
                  ? 'error'
                  : 'info'
              }
              title="Instructor Note"
              message={statusReason}
            />
          ) : null}

          {feedback ? (
            <AlertBanner tone={feedback.tone} message={feedback.message} />
          ) : null}

          <div className="flex flex-col gap-3 border-t border-[#E2E8F0] pt-5">
            {studentStatus === 'EMAIL_VERIFICATION_PENDING' ? (
              <>
                <Button
                  fullWidth
                  onClick={handleResendVerification}
                  loading={resending}
                  disabled={refreshing || signingOut}
                >
                  {!resending ? (
                    <MailCheck className="h-4 w-4" aria-hidden="true" />
                  ) : null}
                  <span>
                    {resending ? 'Sending...' : 'Resend Verification Email'}
                  </span>
                </Button>
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={handleRefreshStatus}
                  loading={refreshing}
                  disabled={resending || signingOut}
                >
                  {!refreshing ? (
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  ) : null}
                  <span>
                    {refreshing
                      ? 'Refreshing...'
                      : "I've Verified — Refresh Status"}
                  </span>
                </Button>
              </>
            ) : studentStatus === 'AWAITING_APPROVAL' ? (
              <Button
                variant="secondary"
                fullWidth
                onClick={handleRefreshStatus}
                loading={refreshing}
                disabled={signingOut}
              >
                {!refreshing ? (
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                ) : null}
                <span>{refreshing ? 'Checking...' : 'Check Approval Status'}</span>
              </Button>
            ) : null}

            <Button
              variant="outline"
              fullWidth
              loading={signingOut}
              disabled={signingOut}
              onClick={() => void handleSignOut()}
            >
              <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
            </Button>
          </div>
        </Card>
      </section>
    </PublicLayout>
  );
}
