import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  KeyRound,
  RefreshCw,
} from 'lucide-react';
import {
  MAX_STUDENT_GPS_ACCURACY_METERS,
  calculateDistanceMeters,
  getAttendanceWindowState,
  isValidOnlineCodeFormat,
  normalizeOnlineCode,
} from '../../../shared/attendance';
import {
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  formatLagosDateDisplay,
} from '../../../shared/classSchedule';
import { useToast } from '../../context/toastContext';
import {
  getClassZoneStatus,
  pushSharedGpsReading,
  useStudentLiveGps,
} from '../../hooks/useStudentLiveGps';
import { submitOnlineAttendance } from '../../services/attendanceService';
import type { ClassRecord } from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';
import { InteractiveRadiusMap } from '../maps/InteractiveRadiusMap';
import { AlertBanner, Button, Modal, StatusBadge } from '../ui';

export type StudentCheckInMode = 'auto' | 'preview';

interface StudentCheckInModalProps {
  open: boolean;
  onClose: () => void;
  classItem: ClassRecord | null;
  trustedNowMs: number;
  initialMode?: StudentCheckInMode;
}

function StudentCheckInContent({
  classItem,
  trustedNowMs,
  onClose,
}: {
  classItem: ClassRecord;
  trustedNowMs: number;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const { liveGps, previousGps, refreshing, gpsError, refresh } =
    useStudentLiveGps(false);

  const isOnline =
    classItem.attendanceType === 'online' ||
    classItem.deliveryMode === 'virtual';
  const hasCoordinates =
    typeof classItem.latitude === 'number' &&
    typeof classItem.longitude === 'number';
  const windowInfo = getAttendanceWindowState(classItem, trustedNowMs);
  const permittedRadius =
    classItem.attendanceRadiusMeters || DEFAULT_ATTENDANCE_RADIUS_METERS;

  const [submittingOnline, setSubmittingOnline] = useState(false);
  const [onlineErrorMsg, setOnlineErrorMsg] = useState<string | null>(null);
  const [onlineSuccessMsg, setOnlineSuccessMsg] = useState<string | null>(null);
  const [codeInput, setCodeInput] = useState('');

  const watchRef = useRef<number | null>(null);
  const liveGpsRef = useRef(liveGps);

  useEffect(() => {
    liveGpsRef.current = liveGps;
  }, [liveGps]);

  // Trigger an initial strong GPS refresh on opening preview if no recent GPS reading exists yet
  useEffect(() => {
    if (isOnline || !hasCoordinates) return;
    if (!liveGpsRef.current || Date.now() - liveGpsRef.current.timestamp > 10_000) {
      void refresh();
    }
    // Only trigger when preview opens for this class
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classItem.id, isOnline, hasCoordinates]);

  // Keep live dot updating smoothly on the map while Preview is open (never restart watchPosition on each reading)
  useEffect(() => {
    if (
      isOnline ||
      !hasCoordinates ||
      typeof navigator === 'undefined' ||
      !navigator.geolocation
    ) {
      return;
    }

    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const accuracy =
          typeof pos.coords.accuracy === 'number' &&
          Number.isFinite(pos.coords.accuracy) &&
          pos.coords.accuracy > 0
            ? pos.coords.accuracy
            : 250;

        const current = liveGpsRef.current;
        if (
          current &&
          Date.now() - current.timestamp < 12_000 &&
          current.accuracy <= 40 &&
          accuracy > 100
        ) {
          return;
        }

        pushSharedGpsReading({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(accuracy),
          timestamp: Date.now(),
          sampleCount: 1,
        });
      },
      () => undefined,
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15_000,
      }
    );

    return () => {
      if (watchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchRef.current);
        watchRef.current = null;
      }
    };
  }, [isOnline, hasCoordinates]);

  const zoneStatus = getClassZoneStatus(classItem, liveGps);
  const movementDeltaMeters =
    hasCoordinates && liveGps && previousGps
      ? Math.round(
          calculateDistanceMeters(
            classItem.latitude!,
            classItem.longitude!,
            liveGps.latitude,
            liveGps.longitude
          )
        ) -
        Math.round(
          calculateDistanceMeters(
            classItem.latitude!,
            classItem.longitude!,
            previousGps.latitude,
            previousGps.longitude
          )
        )
      : null;

  const handleClose = () => {
    if (submittingOnline) return;
    if (
      watchRef.current !== null &&
      typeof navigator !== 'undefined' &&
      navigator.geolocation
    ) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
    onClose();
  };

  const handleOnlineCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingOnline) return;
    setOnlineErrorMsg(null);
    setOnlineSuccessMsg(null);

    if (windowInfo.state !== 'open') {
      setOnlineErrorMsg(
        windowInfo.state === 'before_open'
          ? `Attendance opens at ${classItem.attendanceOpensAt || classItem.startTime} WAT.`
          : 'The attendance window for this class has closed.'
      );
      return;
    }

    const normalized = normalizeOnlineCode(codeInput);
    if (!isValidOnlineCodeFormat(normalized)) {
      setOnlineErrorMsg(
        'Enter the exact 12-character alphanumeric code shared by your instructor.'
      );
      return;
    }

    setSubmittingOnline(true);
    try {
      await submitOnlineAttendance({
        classId: classItem.id,
        code: normalized,
      });
      const confirmation =
        'Your attendance has been recorded as Present for this online session.';
      setOnlineSuccessMsg(confirmation);
      showToast({
        tone: 'success',
        title: 'Online attendance recorded',
        description: `${classItem.title} marked Present.`,
      });
    } catch (error) {
      setOnlineErrorMsg(getReadableAuthError(error));
    } finally {
      setSubmittingOnline(false);
    }
  };

  if (isOnline) {
    return (
      <Modal
        open
        onClose={handleClose}
        title="Mark Online Attendance"
        description={`${classItem.title} · ${formatLagosDateDisplay(classItem.scheduledDate)} · ${classItem.attendanceOpensAt || classItem.startTime}–${classItem.attendanceClosesAt || classItem.endTime} WAT`}
        size="sm"
        footer={
          <Button
            variant={onlineSuccessMsg ? 'primary' : 'outline'}
            onClick={handleClose}
            disabled={submittingOnline}
          >
            {onlineSuccessMsg ? 'Done' : 'Close'}
          </Button>
        }
      >
        {onlineSuccessMsg ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-7 text-center text-emerald-950">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#16A34A] text-white shadow-sm animate-webdev-tick">
              <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
            </div>
            <p className="mt-4 font-display text-lg font-bold text-emerald-950">
              Present Recorded
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-emerald-900">
              {onlineSuccessMsg}
            </p>
          </div>
        ) : (
          <form onSubmit={handleOnlineCodeSubmit} className="space-y-4">
            {onlineErrorMsg ? (
              <AlertBanner tone="error" message={onlineErrorMsg} />
            ) : null}

            <div>
              <label
                htmlFor="student-online-attendance-code"
                className="block text-sm font-semibold text-[#172033]"
              >
                12-Character Attendance Code
              </label>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Enter the code shared by your instructor during the session.
              </p>
              <div className="relative mt-2">
                <KeyRound
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  id="student-online-attendance-code"
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={16}
                  value={codeInput}
                  onChange={(e) => {
                    setCodeInput(e.target.value.toUpperCase());
                    if (onlineErrorMsg) setOnlineErrorMsg(null);
                  }}
                  placeholder="ABCD1234EFGH"
                  className="block min-h-[48px] w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-4 py-2.5 text-center font-mono text-base font-semibold tracking-[0.18em] text-[#102A43] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>
              <p className="mt-1.5 text-right font-mono text-[11px] text-[#64748B] tabular-nums">
                {normalizeOnlineCode(codeInput).length} / 12 characters
              </p>
            </div>

            <Button
              type="submit"
              fullWidth
              loading={submittingOnline}
              disabled={windowInfo.state !== 'open'}
            >
              Submit Attendance Code
            </Button>
          </form>
        )}
      </Modal>
    );
  }

  // Minimal Visual-Only Preview: small "Refresh My Location" button + status right above the map
  return (
    <Modal
      open
      onClose={handleClose}
      title="Preview Location"
      description={`${classItem.title} · ${permittedRadius} m circle`}
      size="md"
      footer={
        <Button variant="outline" onClick={handleClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {zoneStatus.hasGps ? (
              zoneStatus.isInside ? (
                <StatusBadge
                  label={`Inside Circle (${zoneStatus.distanceMeters} m)`}
                  tone="success"
                />
              ) : !zoneStatus.isAccurate ? (
                <StatusBadge
                  label={`Weak GPS (±${zoneStatus.accuracyMeters} m)`}
                  tone="warning"
                />
              ) : (
                <StatusBadge
                  label={`${zoneStatus.metersOutside} m outside`}
                  tone="danger"
                />
              )
            ) : (
              <StatusBadge
                label={refreshing ? 'Locating...' : 'Tap Refresh'}
                tone="neutral"
              />
            )}

            {movementDeltaMeters !== null && Math.abs(movementDeltaMeters) >= 2 ? (
              <span
                className={`inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                  movementDeltaMeters < 0
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-red-100 text-red-800'
                }`}
              >
                {movementDeltaMeters < 0 ? (
                  <>
                    <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
                    <span>{Math.abs(movementDeltaMeters)} m closer</span>
                  </>
                ) : (
                  <>
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    <span>{movementDeltaMeters} m farther</span>
                  </>
                )}
              </span>
            ) : null}
          </div>

          <Button
            type="button"
            size="sm"
            variant="outline"
            loading={refreshing}
            onClick={() => void refresh()}
            disabled={!hasCoordinates}
          >
            {!refreshing ? (
              <RefreshCw className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
            ) : null}
            <span>Refresh My Location</span>
          </Button>
        </div>

        {gpsError && !zoneStatus.hasGps ? (
          <AlertBanner tone="warning" message={gpsError} />
        ) : zoneStatus.hasGps && !zoneStatus.isAccurate ? (
          <AlertBanner
            tone="warning"
            message={`GPS signal is ±${zoneStatus.accuracyMeters} m (coarse Wi-Fi/network estimate; needs ≤ ${MAX_STUDENT_GPS_ACCURACY_METERS} m GPS lock). Turn on phone GPS outdoors or near a window and tap Refresh My Location.`}
          />
        ) : null}

        {hasCoordinates ? (
          <div className="overflow-hidden rounded-xl border border-[#CBD5E1]">
            <InteractiveRadiusMap
              latitude={classItem.latitude!}
              longitude={classItem.longitude!}
              radiusMeters={permittedRadius}
              circleTone="green"
              secondaryPoint={
                liveGps
                  ? {
                      latitude: liveGps.latitude,
                      longitude: liveGps.longitude,
                      accuracyMeters: liveGps.accuracy,
                      label: 'Your position',
                    }
                  : null
              }
              showRadiusLine
              heightClassName="h-72 sm:h-80"
            />
          </div>
        ) : (
          <AlertBanner
            tone="warning"
            message="Classroom coordinates have not been pinned yet."
          />
        )}
      </div>
    </Modal>
  );
}

export function StudentCheckInModal({
  open,
  onClose,
  classItem,
  trustedNowMs,
}: StudentCheckInModalProps) {
  if (!open || !classItem) return null;

  return (
    <StudentCheckInContent
      key={classItem.id}
      classItem={classItem}
      trustedNowMs={trustedNowMs}
      onClose={onClose}
    />
  );
}
