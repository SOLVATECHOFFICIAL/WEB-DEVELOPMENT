import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Lock,
  LockOpen,
  MapPin,
  Power,
  ShieldCheck,
  Trash2,
  UserPlus,
  Wrench,
} from 'lucide-react';
import {
  ALLOWED_ATTENDANCE_RADII,
  DEFAULT_ATTENDANCE_RADIUS_METERS,
} from '../../../shared/classSchedule';
import {
  PhysicalLocationPicker,
  type ConfirmedClassroomCoordinates,
} from '../../components/maps/PhysicalLocationPicker';
import { AppearanceSettingsCard } from '../../components/theme/ThemeControls';
import {
  AlertBanner,
  Button,
  ConfirmDialog,
  FormInput,
  FormSelect,
  LoadingState,
  SectionCard,
  StatusBadge,
} from '../../components/ui';
import { PROGRAMME_BRAND } from '../../constants/programme';
import { useAuth } from '../../context/authContext';
import { useToast } from '../../context/toastContext';
import { useMaintenanceMode } from '../../hooks/useMaintenanceMode';
import { useSmoothLoading } from '../../hooks/useSmoothLoading';
import {
  fetchTeacherAdmins,
  fetchTeacherSignupStatus,
  mutateTeacherAdminEmail,
  updateTeacherSignupSetting,
  type TeacherAdminEntry,
  type TeacherAdminsResponse,
} from '../../services/authService';
import {
  fetchRegistrationStatus,
  updateMaintenanceSetting,
  updateRegistrationSetting,
} from '../../services/registrationService';
import { updateProgrammePreferences } from '../../services/teacherService';
import type { ApplicationSettings } from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';

export function TeacherSettingsPanel({
  sharedSettings,
}: {
  sharedSettings?: ApplicationSettings | null;
}) {
  const { canManageTeachers } = useAuth();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const { showLoader, progress } = useSmoothLoading(loading, {
    maxWaitMs: 4_500,
  });
  const [localRegistrationOpen, setLocalRegistrationOpen] = useState<
    boolean | null
  >(null);
  const registrationOpen =
    localRegistrationOpen ??
    (sharedSettings ? sharedSettings.registrationOpen !== false : true);
  const setRegistrationOpen = (value: boolean) => {
    setLocalRegistrationOpen(value);
  };
  const [teacherSignupEnabled, setTeacherSignupEnabled] = useState(false);
  const [teacherSeatsFull, setTeacherSeatsFull] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [confirmRegOpen, setConfirmRegOpen] = useState(false);
  const [updatingReg, setUpdatingReg] = useState(false);

  const {
    maintenanceMode: liveMaintenanceMode,
    updatedByEmail: liveMaintenanceUpdatedByEmail,
  } = useMaintenanceMode();
  const maintenanceMode = sharedSettings
    ? sharedSettings.maintenanceMode === true
    : liveMaintenanceMode;
  const maintenanceUpdatedByEmail =
    sharedSettings?.maintenanceUpdatedByEmail || liveMaintenanceUpdatedByEmail;
  const [confirmMaintenanceOpen, setConfirmMaintenanceOpen] = useState(false);
  const [updatingMaintenance, setUpdatingMaintenance] = useState(false);

  const [confirmTeacherOpen, setConfirmTeacherOpen] = useState(false);
  const [updatingTeacher, setUpdatingTeacher] = useState(false);

  const [teacherAdmins, setTeacherAdmins] =
    useState<TeacherAdminsResponse | null>(null);
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [mutatingAdmin, setMutatingAdmin] = useState(false);
  const [adminToRemove, setAdminToRemove] = useState<TeacherAdminEntry | null>(
    null
  );

  // Permitted programme preferences (attendance type, physical location & radius)
  const [prefsDraft, setPrefsDraft] = useState<{
    defaultAttendanceType?: 'physical' | 'online';
    physicalLocationName?: string;
    physicalLocationAddress?: string;
    defaultAttendanceRadiusMeters?: string;
    defaultAttendanceWindowMinutes?: string;
    supportContactEmail?: string;
    pinnedCoords?: ConfirmedClassroomCoordinates;
  }>({});
  const [savingPrefs, setSavingPrefs] = useState(false);

  const defaultAttendanceType: 'physical' | 'online' =
    prefsDraft.defaultAttendanceType ??
    (sharedSettings?.defaultAttendanceType === 'online' ? 'online' : 'physical');
  const physicalLocationName =
    prefsDraft.physicalLocationName ??
    (sharedSettings?.physicalLocationName ?? '');
  const physicalLocationAddress =
    prefsDraft.physicalLocationAddress ??
    (sharedSettings?.physicalLocationAddress ?? '');
  const defaultAttendanceRadiusMeters =
    prefsDraft.defaultAttendanceRadiusMeters ??
    String(
      sharedSettings?.defaultAttendanceRadiusMeters ||
        DEFAULT_ATTENDANCE_RADIUS_METERS
    );
  const defaultAttendanceWindowMinutes =
    prefsDraft.defaultAttendanceWindowMinutes ??
    String(sharedSettings?.defaultAttendanceWindowMinutes || 30);
  const supportContactEmail =
    prefsDraft.supportContactEmail ??
    (sharedSettings?.supportContactEmail ?? '');

  const activeCoords = prefsDraft.pinnedCoords
    ? {
        latitude: prefsDraft.pinnedCoords.latitude,
        longitude: prefsDraft.pinnedCoords.longitude,
        accuracyMeters: prefsDraft.pinnedCoords.accuracyMeters,
        confirmedAt: prefsDraft.pinnedCoords.confirmedAt,
        name: physicalLocationName || 'Classroom Location',
        address: physicalLocationAddress,
      }
    : typeof sharedSettings?.physicalLatitude === 'number' &&
        typeof sharedSettings?.physicalLongitude === 'number'
      ? {
          latitude: sharedSettings.physicalLatitude,
          longitude: sharedSettings.physicalLongitude,
          accuracyMeters: sharedSettings.physicalLocationAccuracyMeters,
          confirmedAt: sharedSettings.physicalLocationConfirmedAt,
          name:
            sharedSettings.physicalLocationName ||
            physicalLocationName ||
            'Saved Classroom Location',
          address:
            sharedSettings.physicalLocationAddress || physicalLocationAddress,
        }
      : null;

  const sharedSettingsRef = useRef(sharedSettings);
  useEffect(() => {
    sharedSettingsRef.current = sharedSettings;
  }, [sharedSettings]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const currentShared = sharedSettingsRef.current;
        const regPromise = currentShared
          ? Promise.resolve({
              registrationOpen: currentShared.registrationOpen !== false,
            })
          : fetchRegistrationStatus();
        if (canManageTeachers) {
          const [regStatus, teacherStatus, adminsData] = await Promise.all([
            regPromise,
            fetchTeacherSignupStatus(),
            fetchTeacherAdmins().catch(() => null),
          ]);
          if (!active) return;
          setRegistrationOpen(regStatus.registrationOpen);
          setTeacherSignupEnabled(teacherStatus.teacherSignupEnabled);
          setTeacherSeatsFull(teacherStatus.seatsFull);
          if (adminsData) {
            setTeacherAdmins(adminsData);
          }
        } else {
          const regStatus = await regPromise;
          if (!active) return;
          setRegistrationOpen(regStatus.registrationOpen);
          setTeacherAdmins(null);
        }
      } catch (err) {
        if (active) {
          setError(getReadableAuthError(err));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [canManageTeachers]);

  const handleSavePreferences = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingPrefs) return;
    setSavingPrefs(true);
    setError(null);
    try {
      await updateProgrammePreferences({
        defaultAttendanceType,
        physicalLocationName,
        physicalLocationAddress,
        defaultAttendanceRadiusMeters:
          Number(defaultAttendanceRadiusMeters) ||
          DEFAULT_ATTENDANCE_RADIUS_METERS,
        ...(activeCoords
          ? {
              physicalLatitude: activeCoords.latitude,
              physicalLongitude: activeCoords.longitude,
              physicalLocationAccuracyMeters: activeCoords.accuracyMeters,
              physicalLocationConfirmedAt: activeCoords.confirmedAt,
            }
          : {}),
        defaultAttendanceWindowMinutes:
          Number(defaultAttendanceWindowMinutes) || 30,
        supportContactEmail,
      });
      setPrefsDraft({});
      showToast({
        tone: 'success',
        title: 'Programme preferences saved',
        description: activeCoords
          ? 'Default attendance mode and confirmed classroom location updated.'
          : `Default attendance mode set to ${defaultAttendanceType === 'online' ? 'Online' : 'Physical'}.`,
      });
    } catch (err) {
      setError(getReadableAuthError(err));
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleConfirmRegistrationToggle = async () => {
    const nextValue = !registrationOpen;
    setUpdatingReg(true);
    setError(null);
    try {
      const updated = await updateRegistrationSetting(nextValue);
      setRegistrationOpen(updated.registrationOpen);
      setConfirmRegOpen(false);
      showToast({
        tone: updated.registrationOpen ? 'success' : 'warning',
        title: updated.registrationOpen
          ? 'Student registration opened'
          : 'Student registration closed',
        description: updated.registrationOpen
          ? 'New students can now register.'
          : 'New registrations are paused.',
      });
    } catch (err) {
      setError(getReadableAuthError(err));
      setConfirmRegOpen(false);
    } finally {
      setUpdatingReg(false);
    }
  };

  const handleConfirmMaintenanceToggle = async () => {
    const nextValue = !maintenanceMode;
    setUpdatingMaintenance(true);
    setError(null);
    try {
      const updated = await updateMaintenanceSetting(nextValue);
      setConfirmMaintenanceOpen(false);
      showToast({
        tone: updated.maintenanceMode ? 'warning' : 'success',
        title: updated.maintenanceMode
          ? 'Maintenance Mode activated'
          : 'Portal access restored',
        description: updated.maintenanceMode
          ? 'Student and public routes now display the scheduled maintenance notice.'
          : 'The portal is now accessible to students and visitors.',
      });
    } catch (err) {
      setError(getReadableAuthError(err));
      setConfirmMaintenanceOpen(false);
    } finally {
      setUpdatingMaintenance(false);
    }
  };

  const handleConfirmTeacherSignupToggle = async () => {
    const nextValue = !teacherSignupEnabled;
    setUpdatingTeacher(true);
    setError(null);
    try {
      const updated = await updateTeacherSignupSetting(nextValue);
      setTeacherSignupEnabled(updated.teacherSignupEnabled);
      setTeacherSeatsFull(updated.seatsFull);
      setConfirmTeacherOpen(false);
      showToast({
        tone: updated.teacherSignupEnabled ? 'info' : 'success',
        title: updated.teacherSignupEnabled
          ? 'Instructor onboarding enabled'
          : 'Instructor onboarding closed',
        description: updated.teacherSignupEnabled
          ? 'Pre-authorized instructors may now complete account setup.'
          : 'Instructor sign-up is hidden from public sign-in pages.',
      });
    } catch (err) {
      setError(getReadableAuthError(err));
      setConfirmTeacherOpen(false);
    } finally {
      setUpdatingTeacher(false);
    }
  };

  const handleAddAdminEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = adminEmailInput.trim().toLowerCase();
    if (!trimmed || mutatingAdmin) return;
    setMutatingAdmin(true);
    setError(null);
    try {
      const updated = await mutateTeacherAdminEmail({
        action: 'ADD',
        email: trimmed,
      });
      setTeacherAdmins(updated);
      setAdminEmailInput('');
      showToast({
        tone: 'success',
        title: 'Admin email authorized',
        description: `${trimmed} can now sign in with Google to activate their Teacher Admin badge.`,
      });
    } catch (err) {
      setError(getReadableAuthError(err));
    } finally {
      setMutatingAdmin(false);
    }
  };

  const handleConfirmRemoveAdmin = async () => {
    if (!adminToRemove || mutatingAdmin) return;
    setMutatingAdmin(true);
    setError(null);
    try {
      const updated = await mutateTeacherAdminEmail({
        action: 'REMOVE',
        email: adminToRemove.email,
      });
      setTeacherAdmins(updated);
      setTeacherSeatsFull(
        updated.activeTeacherCount >= updated.maxTeachers
      );
      showToast({
        tone: 'warning',
        title: 'Admin email removed',
        description: `${adminToRemove.email} no longer has Teacher Admin access.`,
      });
      setAdminToRemove(null);
    } catch (err) {
      setError(getReadableAuthError(err));
      setAdminToRemove(null);
    } finally {
      setMutatingAdmin(false);
    }
  };

  if (showLoader) {
    return (
      <LoadingState
        title="Loading settings"
        description="Please wait..."
        progress={progress}
      />
    );
  }

  return (
    <div className="space-y-6">
      {error ? <AlertBanner tone="error" message={error} /> : null}

      <SectionCard
        title="Portal Maintenance Mode"
        description="Pause public and student portal access across all devices during scheduled system maintenance."
        action={
          <StatusBadge
            label={maintenanceMode ? 'Maintenance Active' : 'Portal Operational'}
            tone={maintenanceMode ? 'warning' : 'success'}
          />
        }
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1 text-sm text-[#64748B]">
            <p className="font-medium text-[#172033]">
              {maintenanceMode
                ? 'Scheduled Maintenance Mode is currently active.'
                : 'Portal services are operating normally.'}
            </p>
            <p className="text-xs leading-relaxed">
              {maintenanceMode
                ? 'Students and visitors see the scheduled maintenance notice. Sign In and Administrative Controls remain available so access can be restored once updates finish.'
                : 'Activate Maintenance Mode to temporarily pause student and public access while keeping administrative sign-in available.'}
            </p>
            {maintenanceUpdatedByEmail ? (
              <p className="text-[11px] text-[#64748B]">
                Last updated by {maintenanceUpdatedByEmail}
              </p>
            ) : null}
          </div>

          <Button
            type="button"
            variant={maintenanceMode ? 'success' : 'danger'}
            onClick={() => setConfirmMaintenanceOpen(true)}
            loading={updatingMaintenance}
            className="shrink-0"
          >
            {maintenanceMode ? (
              <>
                <Power className="h-4 w-4" aria-hidden="true" />
                <span>Restore Portal Access</span>
              </>
            ) : (
              <>
                <Wrench className="h-4 w-4" aria-hidden="true" />
                <span>Activate Maintenance Mode</span>
              </>
            )}
          </Button>
        </div>
      </SectionCard>

      {canManageTeachers ? (
        <SectionCard
          title="Instructor Onboarding Access"
          description="Control whether pre-authorized instructors can complete Google account verification."
          action={
            teacherSeatsFull ? (
              <StatusBadge label="3 of 3 Seats Filled" tone="neutral" />
            ) : (
              <StatusBadge
                label={teacherSignupEnabled ? 'Enabled' : 'Disabled'}
                tone={teacherSignupEnabled ? 'info' : 'success'}
              />
            )
          }
        >
          {teacherSeatsFull ? (
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs leading-relaxed text-[#64748B]">
              All {PROGRAMME_BRAND.maxTeacherAccounts} instructor administrator seats are allocated. Existing instructors can continue signing in anytime.
            </div>
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1 text-sm text-[#64748B]">
                <p className="font-medium text-[#172033]">
                  {teacherSignupEnabled
                    ? 'Instructor onboarding is enabled'
                    : 'Instructor onboarding is disabled'}
                </p>
                <p className="text-xs leading-relaxed">
                  {teacherSignupEnabled
                    ? 'Pre-authorized email accounts (up to 3 total) can complete setup. Disable once onboarding is complete.'
                    : 'Hidden from all public sign-in pages. Existing instructors can continue signing in normally.'}
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  role="switch"
                  aria-checked={teacherSignupEnabled}
                  aria-label="Instructor Onboarding Access"
                  disabled={updatingTeacher}
                  onClick={() => setConfirmTeacherOpen(true)}
                  className={`relative inline-flex h-11 w-20 shrink-0 cursor-pointer items-center rounded-full border p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] disabled:cursor-not-allowed disabled:opacity-60 ${
                    teacherSignupEnabled
                      ? 'border-[#2563EB] bg-[#2563EB]'
                      : 'border-[#CBD5E1] bg-[#E2E8F0]'
                  }`}
                >
                  <span
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-full bg-white text-[11px] font-bold shadow-xs transition-transform ${
                      teacherSignupEnabled
                        ? 'translate-x-9 text-[#2563EB]'
                        : 'translate-x-0 text-[#64748B]'
                    }`}
                  >
                    {teacherSignupEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </SectionCard>
      ) : null}

      <SectionCard
        title="Student Registration Availability"
        description="Open or close new student applications."
        action={
          <StatusBadge
            label={registrationOpen ? 'Registration Open' : 'Registration Closed'}
            tone={registrationOpen ? 'success' : 'warning'}
          />
        }
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 text-sm text-[#64748B]">
            <p className="font-medium text-[#172033]">
              {registrationOpen
                ? 'Student registration is open.'
                : 'Student registration is closed.'}
            </p>
            <p className="text-xs leading-relaxed">
              {registrationOpen
                ? 'New applicants can register and enter the review queue.'
                : 'New registrations are paused. Approved students can still sign in.'}
            </p>
          </div>

          <Button
            variant={registrationOpen ? 'danger' : 'primary'}
            onClick={() => setConfirmRegOpen(true)}
            loading={updatingReg}
            className="shrink-0"
          >
            {registrationOpen ? (
              <>
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>Close Registration</span>
              </>
            ) : (
              <>
                <LockOpen className="h-4 w-4" aria-hidden="true" />
                <span>Open Registration</span>
              </>
            )}
          </Button>
        </div>
      </SectionCard>

      <SectionCard
        title="Default Class & Attendance Settings"
        description="Configure default delivery mode, venue location, and check-in window."
        action={
          <MapPin className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
        }
      >
        <form
          onSubmit={(e) => void handleSavePreferences(e)}
          className="space-y-4"
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <FormSelect
              label="Default Attendance Type"
              value={defaultAttendanceType}
              onChange={(e) =>
                setPrefsDraft((prev) => ({
                  ...prev,
                  defaultAttendanceType:
                    e.target.value === 'online' ? 'online' : 'physical',
                }))
              }
              options={[
                { value: 'physical', label: 'Physical (In-Person)' },
                { value: 'online', label: 'Online (Virtual)' },
              ]}
            />
            <FormSelect
              label="Default Attendance Window"
              value={defaultAttendanceWindowMinutes}
              onChange={(e) =>
                setPrefsDraft((prev) => ({
                  ...prev,
                  defaultAttendanceWindowMinutes: e.target.value,
                }))
              }
              options={[
                { value: '15', label: '15 minutes' },
                { value: '30', label: '30 minutes' },
                { value: '45', label: '45 minutes' },
                { value: '60', label: '60 minutes' },
                { value: '90', label: '90 minutes' },
              ]}
            />
            <FormSelect
              label="Default Attendance Radius"
              value={defaultAttendanceRadiusMeters}
              onChange={(e) =>
                setPrefsDraft((prev) => ({
                  ...prev,
                  defaultAttendanceRadiusMeters: e.target.value,
                }))
              }
              options={ALLOWED_ATTENDANCE_RADII.map((radius) => ({
                value: String(radius),
                label:
                  radius === 30
                    ? '30 metres (Strict)'
                    : radius === 50
                      ? '50 metres (Recommended)'
                      : `${radius} metres`,
              }))}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormInput
              label="Physical Class Location Name"
              value={physicalLocationName}
              onChange={(e) =>
                setPrefsDraft((prev) => ({
                  ...prev,
                  physicalLocationName: e.target.value,
                }))
              }
              placeholder="e.g. WEBDEV Training Lab"
            />
            <FormInput
              label="Programme Support Email (Optional)"
              type="email"
              value={supportContactEmail}
              onChange={(e) =>
                setPrefsDraft((prev) => ({
                  ...prev,
                  supportContactEmail: e.target.value,
                }))
              }
              placeholder="support@example.com"
            />
          </div>

          <FormInput
            label="Physical Class Address / Directions"
            value={physicalLocationAddress}
            onChange={(e) =>
              setPrefsDraft((prev) => ({
                ...prev,
                physicalLocationAddress: e.target.value,
              }))
            }
            placeholder="Building, room number, or campus landmark"
          />

          <PhysicalLocationPicker
            title="Default Physical Classroom Pin"
            description="Pin and confirm your classroom GPS coordinates so they can be reused in future physical classes."
            savedCoordinates={activeCoords}
            radiusMeters={
              Number(defaultAttendanceRadiusMeters) ||
              DEFAULT_ATTENDANCE_RADIUS_METERS
            }
            onConfirmLocation={(coords) =>
              setPrefsDraft((prev) => ({
                ...prev,
                pinnedCoords: coords,
              }))
            }
          />

          <div className="flex justify-end">
            <Button type="submit" loading={savingPrefs}>
              Save Preferences
            </Button>
          </div>
        </form>
      </SectionCard>

      {canManageTeachers ? (
        <SectionCard
          title="Instructor Access & Authorized Emails"
          description={`Authorize up to ${PROGRAMME_BRAND.maxTeacherAccounts} Google accounts as equal instructors.`}
          action={
            teacherAdmins ? (
              <StatusBadge
                label={`${teacherAdmins.reservedSeatsCount} of ${teacherAdmins.maxTeachers} Seats Allocated`}
                tone={
                  teacherAdmins.remainingSeats === 0 ? 'neutral' : 'info'
                }
              />
            ) : (
              <ShieldCheck className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
            )
          }
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1 text-sm">
                <p className="font-medium text-[#172033]">
                  Up to {PROGRAMME_BRAND.maxTeacherAccounts} authorized instructor seats
                </p>
                <p className="text-xs leading-relaxed text-[#64748B]">
                  Authorize an instructor&apos;s Google email below. While instructor onboarding is enabled, they can verify via the &ldquo;Teacher&rdquo; option on the Sign In page and set a password.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleAddAdminEmail(e)}
              className="flex flex-col gap-2.5 sm:flex-row sm:items-end"
            >
              <div className="min-w-0 flex-1">
                <FormInput
                  label="Add Authorized Instructor Email"
                  name="adminEmail"
                  type="email"
                  placeholder="instructor@gmail.com"
                  value={adminEmailInput}
                  onChange={(e) => setAdminEmailInput(e.target.value)}
                  disabled={
                    mutatingAdmin ||
                    (teacherAdmins !== null && teacherAdmins.remainingSeats === 0)
                  }
                />
              </div>
              <Button
                type="submit"
                loading={mutatingAdmin}
                disabled={
                  !adminEmailInput.trim() ||
                  (teacherAdmins !== null && teacherAdmins.remainingSeats === 0)
                }
                className="shrink-0"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>Authorize Instructor</span>
              </Button>
            </form>

            {teacherAdmins &&
            teacherAdmins.admins.some((entry) => entry.status === 'PENDING') &&
            !teacherSignupEnabled &&
            !teacherSeatsFull ? (
              <AlertBanner
                tone="info"
                message="Pending instructor accounts require Instructor Onboarding Access to be enabled above before they can complete password setup."
              />
            ) : null}

            {teacherAdmins && teacherAdmins.admins.length > 0 ? (
              <div className="divide-y divide-[#E2E8F0] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
                {teacherAdmins.admins.map((entry) => (
                  <div
                    key={entry.email}
                    className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-[#172033]">
                          {entry.displayName || entry.email}
                        </span>
                        <StatusBadge
                          label={
                            entry.status === 'ACTIVE'
                              ? 'Active'
                              : 'Pending Sign-In'
                          }
                          tone={
                            entry.status === 'ACTIVE' ? 'success' : 'warning'
                          }
                        />
                        {entry.isSelf ? (
                          <StatusBadge label="Primary Account" tone="info" />
                        ) : null}
                        {entry.source === 'ENV' && !entry.isSelf ? (
                          <StatusBadge label="Configured" tone="neutral" />
                        ) : null}
                      </div>
                      {entry.displayName ? (
                        <p className="mt-0.5 truncate text-xs text-[#64748B]">
                          {entry.email}
                        </p>
                      ) : null}
                    </div>

                    {!entry.isSelf && entry.source !== 'ENV' ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={mutatingAdmin}
                        onClick={() => setAdminToRemove(entry)}
                        className="shrink-0 text-red-600 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </SectionCard>
      ) : null}

      {canManageTeachers ? (
        <ConfirmDialog
          open={confirmTeacherOpen}
          onClose={() => {
            if (!updatingTeacher) setConfirmTeacherOpen(false);
          }}
          onConfirm={() => void handleConfirmTeacherSignupToggle()}
          tone={teacherSignupEnabled ? 'danger' : 'primary'}
          title={
            teacherSignupEnabled
              ? 'Disable Instructor Onboarding?'
              : 'Enable Instructor Onboarding?'
          }
          message={
            teacherSignupEnabled
              ? 'This hides instructor onboarding from public sign-in pages. Existing instructors can continue signing in normally.'
              : 'This allows pre-authorized instructors (up to 3 total) to complete Google verification and account setup.'
          }
          confirmLabel={
            teacherSignupEnabled
              ? 'Disable Onboarding'
              : 'Enable Onboarding'
          }
          loading={updatingTeacher}
        />
      ) : null}

      <ConfirmDialog
        open={confirmRegOpen}
        onClose={() => {
          if (!updatingReg) setConfirmRegOpen(false);
        }}
        onConfirm={() => void handleConfirmRegistrationToggle()}
        tone={registrationOpen ? 'danger' : 'primary'}
        title={
          registrationOpen
            ? 'Close Student Registration?'
            : 'Open Student Registration?'
        }
        message={
          registrationOpen
            ? 'New applicants will see that registration is closed. Approved students can still sign in.'
            : 'New student applicants will be able to submit registrations.'
        }
        confirmLabel={
          registrationOpen ? 'Close Registration' : 'Open Registration'
        }
        loading={updatingReg}
      />

      <ConfirmDialog
        open={confirmMaintenanceOpen}
        onClose={() => {
          if (!updatingMaintenance) setConfirmMaintenanceOpen(false);
        }}
        onConfirm={() => void handleConfirmMaintenanceToggle()}
        tone={maintenanceMode ? 'primary' : 'danger'}
        title={
          maintenanceMode
            ? 'Restore Portal Access?'
            : 'Activate Maintenance Mode?'
        }
        message={
          maintenanceMode
            ? 'This will immediately reopen the portal for students and visitors across all devices.'
            : 'This will temporarily suspend public and student pages and display the scheduled maintenance notice. Sign In and the administrative portal remain accessible to restore service.'
        }
        confirmLabel={
          maintenanceMode
            ? 'Restore Portal Access'
            : 'Activate Maintenance Mode'
        }
        loading={updatingMaintenance}
      />

      {canManageTeachers ? (
        <ConfirmDialog
          open={adminToRemove !== null}
          onClose={() => {
            if (!mutatingAdmin) setAdminToRemove(null);
          }}
          onConfirm={() => void handleConfirmRemoveAdmin()}
          tone="danger"
          title="Revoke Instructor Access?"
          message={
            adminToRemove
              ? `Remove ${adminToRemove.email} from authorized instructor access? Their administrative privileges will be revoked immediately.`
              : ''
          }
          confirmLabel="Revoke Access"
          loading={mutatingAdmin}
        />
      ) : null}

      <AppearanceSettingsCard />
    </div>
  );
}
