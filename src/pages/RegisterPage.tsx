import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, Lock } from 'lucide-react';
import { PublicLayout } from '../components/layout/PublicLayout';
import { BrandLogo } from '../components/brand/BrandLogo';
import { FirebaseConfigNotice } from '../components/common/FirebaseConfigNotice';
import {
  AlertBanner,
  Button,
  Card,
  FormInput,
  FormSelect,
  LoadingState,
} from '../components/ui';
import {
  ACADEMIC_COLLEGES,
  findProgrammePlacement,
  getDepartmentsForCollege,
  getProgrammesForDepartment,
} from '../constants/academicCatalogue';
import { normalizeEmail } from '../config/accessControl';
import { useAuth } from '../context/authContext';
import { useToast } from '../context/toastContext';
import { useSmoothLoading } from '../hooks/useSmoothLoading';
import { isFirebaseReady } from '../lib/firebase';
import {
  fetchRegistrationStatus,
  submitStudentRegistration,
} from '../services/registrationService';
import { getReadableAuthError } from '../utils/firebaseErrors';

const REGISTRATION_STEPS = [
  { id: 1, label: 'Personal & Account' },
  { id: 2, label: 'Academic Placement' },
  { id: 3, label: 'Review & Submit' },
] as const;

interface RegistrationFormValues {
  firstName: string;
  middleName: string;
  surname: string;
  whatsappNumber: string;
  email: string;
  password: string;
  confirmPassword: string;
  collegeId: string;
  departmentId: string;
  programmeId: string;
}

type FieldErrors = Partial<Record<keyof RegistrationFormValues, string>>;

const INITIAL_VALUES: RegistrationFormValues = {
  firstName: '',
  middleName: '',
  surname: '',
  whatsappNumber: '',
  email: '',
  password: '',
  confirmPassword: '',
  collegeId: '',
  departmentId: '',
  programmeId: '',
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validatePersonalSection(values: RegistrationFormValues): FieldErrors {
  const errors: FieldErrors = {};

  if (!values.firstName.trim()) {
    errors.firstName = 'First name is required.';
  }
  if (!values.surname.trim()) {
    errors.surname = 'Surname is required.';
  }

  const digits = values.whatsappNumber.replace(/[^\d]/g, '');
  if (!values.whatsappNumber.trim()) {
    errors.whatsappNumber = 'WhatsApp phone number is required.';
  } else if (digits.length < 10 || digits.length > 15) {
    errors.whatsappNumber = 'Enter a valid WhatsApp phone number (10 to 15 digits).';
  }

  const normalizedEmail = normalizeEmail(values.email);
  if (!normalizedEmail) {
    errors.email = 'Gmail or email address is required.';
  } else if (!EMAIL_REGEX.test(normalizedEmail)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!values.password) {
    errors.password = 'Create a password.';
  } else if (
    values.password.length < 8 ||
    !/[a-z]/.test(values.password) ||
    !/[A-Z]/.test(values.password) ||
    !/\d/.test(values.password)
  ) {
    errors.password =
      'Password must be at least 8 characters and include uppercase, lowercase, and a number.';
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = 'Confirm your password.';
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return errors;
}

function validateAcademicSection(values: RegistrationFormValues): FieldErrors {
  const errors: FieldErrors = {};

  if (!values.collegeId) {
    errors.collegeId = 'Select your college.';
  }
  if (!values.departmentId) {
    errors.departmentId = 'Select your department.';
  }
  if (!values.programmeId) {
    errors.programmeId = 'Select your academic programme.';
  } else if (
    !findProgrammePlacement(
      values.collegeId,
      values.departmentId,
      values.programmeId
    )
  ) {
    errors.programmeId =
      'Selected programme does not match the chosen college and department.';
  }

  return errors;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { user, role, refreshSession } = useAuth();

  const [checkingStatus, setCheckingStatus] = useState(true);
  const { showLoader: showStatusLoader, progress: statusProgress } =
    useSmoothLoading(checkingStatus);
  const [registrationOpen, setRegistrationOpen] = useState(true);
  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(1);

  const [values, setValues] = useState<RegistrationFormValues>(INITIAL_VALUES);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadStatus = async () => {
      try {
        const status = await fetchRegistrationStatus();
        if (active) {
          setRegistrationOpen(status.registrationOpen);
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

  const departments = useMemo(
    () => getDepartmentsForCollege(values.collegeId),
    [values.collegeId]
  );

  const programmes = useMemo(
    () => getProgrammesForDepartment(values.collegeId, values.departmentId),
    [values.collegeId, values.departmentId]
  );

  const selectedPlacement = useMemo(
    () =>
      findProgrammePlacement(
        values.collegeId,
        values.departmentId,
        values.programmeId
      ),
    [values.collegeId, values.departmentId, values.programmeId]
  );

  const updateField = <K extends keyof RegistrationFormValues>(
    field: K,
    value: RegistrationFormValues[K]
  ) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    if (submitError) {
      setSubmitError(null);
    }
  };

  const handleCollegeChange = (collegeId: string) => {
    setValues((prev) => ({
      ...prev,
      collegeId,
      departmentId: '',
      programmeId: '',
    }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next.collegeId;
      delete next.departmentId;
      delete next.programmeId;
      return next;
    });
    if (submitError) setSubmitError(null);
  };

  const handleDepartmentChange = (departmentId: string) => {
    setValues((prev) => ({
      ...prev,
      departmentId,
      programmeId: '',
    }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next.departmentId;
      delete next.programmeId;
      return next;
    });
    if (submitError) setSubmitError(null);
  };

  const handleNextStep = () => {
    if (activeStep === 1) {
      const stepErrors = validatePersonalSection(values);
      if (Object.keys(stepErrors).length > 0) {
        setErrors((prev) => ({ ...prev, ...stepErrors }));
        return;
      }
      setActiveStep(2);
      return;
    }

    if (activeStep === 2) {
      const stepErrors = validateAcademicSection(values);
      if (Object.keys(stepErrors).length > 0) {
        setErrors((prev) => ({ ...prev, ...stepErrors }));
        return;
      }
      setActiveStep(3);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);

    const personalErrors = validatePersonalSection(values);
    const academicErrors = validateAcademicSection(values);
    const combinedErrors: FieldErrors = {
      ...personalErrors,
      ...academicErrors,
    };

    if (Object.keys(combinedErrors).length > 0) {
      setErrors(combinedErrors);
      if (Object.keys(personalErrors).length > 0) {
        setActiveStep(1);
      } else if (Object.keys(academicErrors).length > 0) {
        setActiveStep(2);
      }
      setSubmitError('Review the highlighted registration fields before submitting.');
      return;
    }

    if (!isFirebaseReady) {
      setSubmitError('Registration is temporarily unavailable. Please try again later.');
      return;
    }

    setSubmitting(true);
    try {
      await submitStudentRegistration({
        firstName: values.firstName,
        middleName: values.middleName,
        surname: values.surname,
        whatsappNumber: values.whatsappNumber,
        email: values.email,
        password: values.password,
        collegeId: values.collegeId,
        departmentId: values.departmentId,
        programmeId: values.programmeId,
      });

      await refreshSession();

      showToast({
        tone: 'success',
        title: 'Registration submitted',
        description:
          'Check your email inbox to verify your email address and advance to approval.',
      });

      navigate('/account-status', { replace: true });
    } catch (error) {
      const message = getReadableAuthError(error);
      if (message.toLowerCase().includes('currently closed')) {
        setRegistrationOpen(false);
      }
      setSubmitError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const fullNamePreview = [
    values.firstName.trim(),
    values.middleName.trim(),
    values.surname.trim(),
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <PublicLayout>
      <section className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="mb-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <BrandLogo to="" size="lg" showWordmark={false} />
            <div>
              <p className="text-xs font-medium text-[#2563EB]">
                Web Development Skill Acquisition Programme
              </p>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#102A43] sm:text-3xl">
                Student Registration
              </h1>
            </div>
          </div>
          <p className="text-xs text-[#64748B]">
            Already registered?{' '}
            <Link to="/login" className="font-medium text-[#2563EB] hover:underline">
              Sign in
            </Link>
          </p>
        </div>

        <div className="mb-6">
          <FirebaseConfigNotice />
        </div>

        {user && !submitting ? (
          <div className="mb-6 space-y-2.5">
            <AlertBanner
              tone="info"
              title="Signed-in Session Active"
              message={`You are currently signed in as ${user.email}. Return to your ${
                role === 'TEACHER_ADMIN' ? 'Teacher Dashboard' : 'Account Portal'
              } or sign out before submitting a new student application.`}
            />
            <div>
              <Link
                to={role === 'TEACHER_ADMIN' ? '/teacher' : '/account-status'}
                className="inline-flex min-h-[36px] items-center rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                Open Portal
              </Link>
            </div>
          </div>
        ) : null}

        {showStatusLoader ? (
          <LoadingState
            title="Checking availability"
            description="Please wait..."
            progress={statusProgress}
          />
        ) : !registrationOpen ? (
          <Card padding="lg" className="text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-[#D97706]">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="font-display mt-4 text-xl font-semibold text-[#102A43]">
              Registration Closed
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#64748B]">
              Registration is currently closed. Please check back later.
            </p>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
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
          <>
            {/* Multi-Section Step Bar */}
            <div
              aria-label="Registration sections"
              className="mb-6 grid grid-cols-3 gap-2 rounded-xl border border-[#E2E8F0] bg-white p-2"
            >
              {REGISTRATION_STEPS.map((step) => {
                const active = activeStep === step.id;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setActiveStep(step.id)}
                    className={`flex min-h-[44px] flex-col items-start justify-center rounded-lg px-3 py-2 text-left transition-colors cursor-pointer sm:flex-row sm:items-center sm:gap-2 ${
                      active
                        ? 'bg-[#EFF6FF] text-[#2563EB]'
                        : 'text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#172033]'
                    }`}
                  >
                    <span className="font-mono text-xs font-semibold tabular-nums">
                      0{step.id}
                    </span>
                    <span className="text-xs font-medium truncate max-w-full">
                      {step.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <Card padding="lg">
              <form onSubmit={handleSubmit} noValidate className="space-y-8">
                {/* Section 1: Personal & Account Information */}
                <section
                  aria-labelledby="reg-section-1"
                  className={activeStep === 1 ? 'block' : 'hidden sm:block'}
                >
                  <div className="border-b border-[#E2E8F0] pb-3">
                    <p className="font-mono text-xs text-[#2563EB]">Section 01</p>
                    <h2
                      id="reg-section-1"
                      className="font-display mt-1 text-base font-semibold text-[#172033]"
                    >
                      Personal & Account Details
                    </h2>
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-3">
                    <FormInput
                      label="First Name"
                      name="firstName"
                      placeholder="e.g. Amina"
                      autoComplete="given-name"
                      value={values.firstName}
                      onChange={(e) => updateField('firstName', e.target.value)}
                      error={errors.firstName}
                      required
                    />
                    <FormInput
                      label="Middle Name (Optional)"
                      name="middleName"
                      placeholder="Optional"
                      autoComplete="additional-name"
                      value={values.middleName}
                      onChange={(e) => updateField('middleName', e.target.value)}
                      error={errors.middleName}
                    />
                    <FormInput
                      label="Surname"
                      name="surname"
                      placeholder="e.g. Adeyemi"
                      autoComplete="family-name"
                      value={values.surname}
                      onChange={(e) => updateField('surname', e.target.value)}
                      error={errors.surname}
                      required
                    />
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <FormInput
                      label="WhatsApp Phone Number"
                      name="whatsappNumber"
                      type="tel"
                      placeholder="e.g. +2348012345678"
                      autoComplete="tel"
                      hint="Include country code or local 11-digit number."
                      value={values.whatsappNumber}
                      onChange={(e) => updateField('whatsappNumber', e.target.value)}
                      error={errors.whatsappNumber}
                      required
                    />
                    <FormInput
                      label="Gmail / Email Address"
                      name="email"
                      type="email"
                      placeholder="student@gmail.com"
                      autoComplete="email"
                      hint="A verification link will be sent to this address."
                      value={values.email}
                      onChange={(e) => updateField('email', e.target.value)}
                      error={errors.email}
                      required
                    />
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="relative">
                      <FormInput
                        label="Password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Minimum 8 characters"
                        autoComplete="new-password"
                        hint="Use uppercase, lowercase, and at least one number."
                        value={values.password}
                        onChange={(e) => updateField('password', e.target.value)}
                        error={errors.password}
                        className="pr-11"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1.5 top-[30px] inline-flex h-10 w-10 items-center justify-center rounded-md text-[#64748B] hover:text-[#172033] cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>

                    <div className="relative">
                      <FormInput
                        label="Confirm Password"
                        name="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        placeholder="Re-enter your password"
                        autoComplete="new-password"
                        value={values.confirmPassword}
                        onChange={(e) => updateField('confirmPassword', e.target.value)}
                        error={errors.confirmPassword}
                        className="pr-11"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={
                          showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                        }
                        className="absolute right-1.5 top-[30px] inline-flex h-10 w-10 items-center justify-center rounded-md text-[#64748B] hover:text-[#172033] cursor-pointer"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </section>

                {/* Section 2: Academic Information */}
                <section
                  aria-labelledby="reg-section-2"
                  className={`border-t border-[#E2E8F0] pt-6 ${
                    activeStep === 2 ? 'block' : 'hidden sm:block'
                  }`}
                >
                  <div className="border-b border-[#E2E8F0] pb-3">
                    <p className="font-mono text-xs text-[#2563EB]">Section 02</p>
                    <h2
                      id="reg-section-2"
                      className="font-display mt-1 text-base font-semibold text-[#172033]"
                    >
                      Academic Information
                    </h2>
                    <p className="mt-0.5 text-xs text-[#64748B]">
                      Select your College, Department, and Programme.
                    </p>
                  </div>

                  <div className="mt-4 grid gap-4">
                    <FormSelect
                      label="College"
                      name="collegeId"
                      placeholder="Select a college"
                      value={values.collegeId}
                      onChange={(e) => handleCollegeChange(e.target.value)}
                      error={errors.collegeId}
                      options={ACADEMIC_COLLEGES.map((college) => ({
                        value: college.id,
                        label: college.name,
                      }))}
                      required
                    />

                    <FormSelect
                      label="Department"
                      name="departmentId"
                      placeholder={
                        values.collegeId
                          ? 'Select a department'
                          : 'Select a college first'
                      }
                      value={values.departmentId}
                      onChange={(e) => handleDepartmentChange(e.target.value)}
                      disabled={!values.collegeId}
                      error={errors.departmentId}
                      options={departments.map((department) => ({
                        value: department.id,
                        label: department.name,
                      }))}
                      required
                    />

                    <FormSelect
                      label="Programme"
                      name="programmeId"
                      placeholder={
                        values.departmentId
                          ? 'Select a programme'
                          : 'Select a department first'
                      }
                      value={values.programmeId}
                      onChange={(e) => updateField('programmeId', e.target.value)}
                      disabled={!values.departmentId}
                      error={errors.programmeId}
                      options={programmes.map((programme) => ({
                        value: programme.id,
                        label: programme.name,
                      }))}
                      required
                    />

                    {selectedPlacement?.programme.metadata?.placementNote ? (
                      <AlertBanner
                        tone="info"
                        title="Catalogue Placement Note"
                        message={selectedPlacement.programme.metadata.placementNote}
                      />
                    ) : null}
                  </div>
                </section>

                {/* Section 3: Review & Submission */}
                <section
                  aria-labelledby="reg-section-3"
                  className={`border-t border-[#E2E8F0] pt-6 ${
                    activeStep === 3 ? 'block' : 'hidden sm:block'
                  }`}
                >
                  <div className="border-b border-[#E2E8F0] pb-3">
                    <p className="font-mono text-xs text-[#2563EB]">Section 03</p>
                    <h2
                      id="reg-section-3"
                      className="font-display mt-1 text-base font-semibold text-[#172033]"
                    >
                      Review & Submit
                    </h2>
                    <p className="mt-0.5 text-xs text-[#64748B]">
                      Verify your email after submitting. Your Student ID will be issued upon approval.
                    </p>
                  </div>

                  <dl className="mt-4 grid gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="text-[#64748B]">Applicant Name</dt>
                      <dd className="mt-0.5 font-medium text-[#172033]">
                        {fullNamePreview || 'Not provided yet'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#64748B]">Email Address</dt>
                      <dd className="mt-0.5 font-medium text-[#172033] break-all">
                        {values.email.trim()
                          ? normalizeEmail(values.email)
                          : 'Not provided yet'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#64748B]">WhatsApp Number</dt>
                      <dd className="mt-0.5 font-medium text-[#172033] tabular-nums">
                        {values.whatsappNumber.trim() || 'Not provided yet'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#64748B]">Academic Placement</dt>
                      <dd className="mt-0.5 font-medium text-[#172033]">
                        {selectedPlacement
                          ? `${selectedPlacement.college.code} · ${selectedPlacement.department.name} · ${selectedPlacement.programme.name}`
                          : 'Select College, Department, and Programme'}
                      </dd>
                    </div>
                  </dl>

                  {submitError ? (
                    <div className="mt-4">
                      <AlertBanner tone="error" message={submitError} />
                    </div>
                  ) : null}

                  <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <Link
                      to="/login"
                      className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-5 py-2.5 text-sm font-medium text-[#172033] hover:bg-[#F8FAFC]"
                    >
                      Back to Sign In
                    </Link>
                    <Button
                      type="submit"
                      loading={submitting}
                      disabled={!isFirebaseReady}
                    >
                      {!submitting ? (
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      ) : null}
                      <span>
                        {submitting
                          ? 'Submitting...'
                          : 'Submit Registration'}
                      </span>
                    </Button>
                  </div>
                </section>

                {/* Mobile Step Switcher Controls */}
                <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-4 sm:hidden">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={activeStep === 1 || submitting}
                    onClick={() =>
                      setActiveStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3) : 1))
                    }
                  >
                    Previous Section
                  </Button>
                  {activeStep < 3 ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={submitting}
                      onClick={handleNextStep}
                    >
                      Next Section
                    </Button>
                  ) : null}
                </div>
              </form>
            </Card>
          </>
        )}
      </section>
    </PublicLayout>
  );
}
