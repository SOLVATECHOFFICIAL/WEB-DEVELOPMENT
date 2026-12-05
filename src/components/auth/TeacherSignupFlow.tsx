import { useState, type FormEvent } from 'react';
import { CheckCircle2, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { AlertBanner, Button, FormInput } from '../ui';
import { getFirebaseConfigStatus } from '../../config/firebaseConfig';
import { useAuth } from '../../context/authContext';
import { useToast } from '../../context/toastContext';
import {
  cancelTeacherSignupFlow,
  completeTeacherSignupWithPassword,
  verifyTeacherGoogleEligibility,
  type TeacherEligibilityResult,
} from '../../services/authService';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface TeacherSignupFlowProps {
  firebaseConfigured: boolean;
  onSuccess: () => void;
  onCancel?: () => void;
  onUnavailable?: () => void;
}

export function TeacherSignupFlow({
  firebaseConfigured,
  onSuccess,
  onCancel,
  onUnavailable,
}: TeacherSignupFlowProps) {
  const { showToast } = useToast();
  const { refreshSession } = useAuth();

  const [step, setStep] = useState<'verify' | 'password'>('verify');
  const [verifiedInfo, setVerifiedInfo] =
    useState<TeacherEligibilityResult | null>(null);
  const [checkingValidity, setCheckingValidity] = useState(false);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleCheckValidity = async () => {
    if (checkingValidity || submitting) return;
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

    setCheckingValidity(true);
    try {
      const eligibility = await verifyTeacherGoogleEligibility();
      setVerifiedInfo(eligibility);
      setStep('password');
    } catch (error) {
      const readable = getReadableAuthError(error);
      setErrorMessage(readable);
      if (
        readable.toLowerCase().includes('disabled') ||
        readable.toLowerCase().includes('filled')
      ) {
        onUnavailable?.();
      }
    } finally {
      setCheckingValidity(false);
    }
  };

  const handleCreatePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setErrorMessage(null);

    if (
      password.length < 8 ||
      !/[a-z]/.test(password) ||
      !/[A-Z]/.test(password) ||
      !/\d/.test(password)
    ) {
      setErrorMessage(
        'Password must be at least 8 characters and include uppercase, lowercase, and a number.'
      );
      return;
    }

    if (confirmPassword !== password) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await completeTeacherSignupWithPassword(password);
      await refreshSession();
      showToast({
        tone: 'success',
        title: 'Teacher account ready',
        description:
          'You can now sign in anytime from the Sign In page using your email and password.',
      });
      onSuccess();
    } catch (error) {
      setErrorMessage(getReadableAuthError(error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (checkingValidity || submitting) return;
    await cancelTeacherSignupFlow();
    onCancel?.();
  };

  if (step === 'password' && verifiedInfo) {
    return (
      <form onSubmit={(e) => void handleCreatePassword(e)} className="space-y-4" noValidate>
        <div className="flex items-start gap-2.5 rounded-lg border border-green-200 bg-green-50 p-3 text-xs text-green-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold">Teacher Gmail Verified</p>
            <p className="mt-0.5 truncate text-green-800">{verifiedInfo.email}</p>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-[#475569]">
          Set a password for this Teacher account. You will use your email and this password on the main Sign In page.
        </p>

        <div className="relative">
          <FormInput
            label="Create Password"
            name="teacherPassword"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Minimum 8 characters"
            hint="Use uppercase, lowercase, and at least one number."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="pr-11"
            required
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-1.5 top-[30px] inline-flex h-10 w-10 items-center justify-center rounded-md text-[#64748B] hover:text-[#172033] cursor-pointer"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        <div className="relative">
          <FormInput
            label="Confirm Password"
            name="teacherConfirmPassword"
            type={showConfirmPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Re-enter your password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="pr-11"
            required
          />
          <button
            type="button"
            onClick={() => setShowConfirmPassword((prev) => !prev)}
            aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
            className="absolute right-1.5 top-[30px] inline-flex h-10 w-10 items-center justify-center rounded-md text-[#64748B] hover:text-[#172033] cursor-pointer"
          >
            {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        {errorMessage ? (
          <AlertBanner
            tone="error"
            title="Teacher Setup Notice"
            message={errorMessage}
          />
        ) : null}

        <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:justify-end">
          {onCancel ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleCancel()}
              disabled={submitting}
            >
              Cancel
            </Button>
          ) : null}
          <Button type="submit" loading={submitting} fullWidth={!onCancel}>
            {submitting
              ? 'Activating account...'
              : verifiedInfo.alreadyProvisioned
                ? 'Save Password & Continue'
                : 'Complete Teacher Sign Up'}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] p-3.5 text-xs leading-relaxed text-[#1E40AF]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
        <span>
          Only pre-authorized instructor Gmail accounts can sign up. Verify your Gmail first, then choose your login password.
        </span>
      </div>

      {errorMessage ? (
        <AlertBanner
          tone="error"
          title="Teacher Access Notice"
          message={errorMessage}
        />
      ) : null}

      <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        {onCancel ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleCancel()}
            disabled={checkingValidity}
          >
            Cancel
          </Button>
        ) : null}
        <Button
          type="button"
          fullWidth={!onCancel}
          onClick={() => void handleCheckValidity()}
          loading={checkingValidity}
          disabled={!firebaseConfigured}
        >
          {!checkingValidity ? (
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
            {checkingValidity ? 'Checking validity...' : 'Verify Teacher Gmail'}
          </span>
        </Button>
      </div>
    </div>
  );
}
