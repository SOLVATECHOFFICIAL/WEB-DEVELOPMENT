import { useState, type FormEvent } from 'react';
import { CheckCircle2, Lock, PencilLine } from 'lucide-react';
import {
  AlertBanner,
  Button,
  FormInput,
  SectionCard,
  StatusBadge,
} from '../../components/ui';
import { AppearanceSettingsCard } from '../../components/theme/ThemeControls';
import { useToast } from '../../context/toastContext';
import { updateStudentPersonalProfile } from '../../services/studentService';
import type { StudentProfile } from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface ProfileFormState {
  firstName: string;
  middleName: string;
  surname: string;
  whatsappNumber: string;
}

export function StudentProfileSection({
  profile,
  studentId,
}: {
  profile: StudentProfile | null;
  studentId?: string;
}) {
  const { showToast } = useToast();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<ProfileFormState>({
    firstName: profile?.firstName ?? '',
    middleName: profile?.middleName ?? '',
    surname: profile?.surname ?? '',
    whatsappNumber: profile?.whatsappNumber ?? '',
  });

  if (!profile) {
    return (
      <div className="space-y-6">
        <AlertBanner
          tone="warning"
          title="Profile Unavailable"
          message="Unable to load your profile right now. Refresh the page or try again shortly."
        />
        <AppearanceSettingsCard />
      </div>
    );
  }

  const assignedId = profile.studentId || studentId || 'Assigned';

  const startEditing = () => {
    setForm({
      firstName: profile.firstName || '',
      middleName: profile.middleName || '',
      surname: profile.surname || '',
      whatsappNumber: profile.whatsappNumber || '',
    });
    setError(null);
    setEditing(true);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setError(null);

    const firstName = form.firstName.trim();
    const middleName = form.middleName.trim();
    const surname = form.surname.trim();
    const whatsappNumber = form.whatsappNumber.trim();
    const digits = whatsappNumber.replace(/[^\d]/g, '');

    if (!firstName || firstName.length > 60) {
      setError('First name is required (maximum 60 characters).');
      return;
    }
    if (middleName.length > 60) {
      setError('Middle name must be 60 characters or fewer.');
      return;
    }
    if (!surname || surname.length > 60) {
      setError('Surname is required (maximum 60 characters).');
      return;
    }
    if (digits.length < 10 || digits.length > 15) {
      setError('Enter a valid WhatsApp phone number (10 to 15 digits).');
      return;
    }

    setSaving(true);
    try {
      await updateStudentPersonalProfile({
        firstName,
        middleName,
        surname,
        whatsappNumber,
      });
      setEditing(false);
      showToast({
        tone: 'success',
        title: 'Personal details updated',
        description: 'Your personal profile details have been saved.',
      });
    } catch (err) {
      setError(getReadableAuthError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionCard
        title="Personal Information"
        description="Update your name or WhatsApp number."
        action={
          !editing ? (
            <Button variant="outline" size="sm" onClick={startEditing}>
              <PencilLine className="h-4 w-4" aria-hidden="true" />
              <span>Edit Personal Details</span>
            </Button>
          ) : undefined
        }
      >
        {editing ? (
          <form onSubmit={handleSave} className="space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormInput
                label="First Name"
                name="firstName"
                value={form.firstName}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, firstName: e.target.value }))
                }
                required
              />
              <FormInput
                label="Middle Name"
                name="middleName"
                value={form.middleName}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, middleName: e.target.value }))
                }
              />
              <FormInput
                label="Surname"
                name="surname"
                value={form.surname}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, surname: e.target.value }))
                }
                required
              />
            </div>

            <div className="max-w-sm">
              <FormInput
                label="WhatsApp Phone Number"
                name="whatsappNumber"
                type="tel"
                value={form.whatsappNumber}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, whatsappNumber: e.target.value }))
                }
                hint="10 to 15 digits including country or local prefix."
                required
              />
            </div>

            {error ? <AlertBanner tone="error" message={error} /> : null}

            <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEditing(false);
                  setError(null);
                }}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button type="submit" loading={saving}>
                {!saving ? (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                ) : null}
                <span>{saving ? 'Saving...' : 'Save Changes'}</span>
              </Button>
            </div>
          </form>
        ) : (
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[#64748B]">First Name</dt>
              <dd className="mt-0.5 font-medium text-[#172033]">
                {profile.firstName}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Middle Name</dt>
              <dd className="mt-0.5 font-medium text-[#172033]">
                {profile.middleName || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Surname</dt>
              <dd className="mt-0.5 font-medium text-[#172033]">
                {profile.surname}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">WhatsApp Phone Number</dt>
              <dd className="mt-0.5 font-medium text-[#172033] tabular-nums">
                {profile.whatsappNumber}
              </dd>
            </div>
          </dl>
        )}
      </SectionCard>

      <SectionCard
        title="Programme & Academic Identity"
        description="Official records managed by programme instructors."
        action={<StatusBadge label="Approved" tone="success" />}
      >
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[#64748B]">Student ID</dt>
            <dd className="font-mono mt-0.5 font-semibold text-[#2563EB] tabular-nums">
              {assignedId}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#64748B]">Email Address</dt>
            <dd className="mt-0.5 font-medium text-[#172033] break-all">
              {profile.email}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-[#64748B]">College</dt>
            <dd className="mt-0.5 font-medium text-[#172033]">
              {profile.academic?.collegeName ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#64748B]">Department</dt>
            <dd className="mt-0.5 font-medium text-[#172033]">
              {profile.academic?.departmentName ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#64748B]">Programme</dt>
            <dd className="mt-0.5 font-medium text-[#172033]">
              {profile.academic?.programmeName ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#64748B]">Account Status</dt>
            <dd className="mt-1">
              <StatusBadge label="Approved · Active" tone="success" />
            </dd>
          </div>
        </dl>

        <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#64748B]">
          <Lock className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
          <span>
            Student ID and academic placement are read-only.
          </span>
        </div>
      </SectionCard>

      <AppearanceSettingsCard />
    </div>
  );
}
