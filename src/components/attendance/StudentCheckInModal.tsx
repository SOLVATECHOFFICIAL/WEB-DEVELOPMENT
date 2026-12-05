import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  KeyRound,
  MapPin,
  Minus,
  RefreshCw,
} from 'lucide-react';
import {
  IDEAL_GPS_ACCURACY_METERS,
  MAX_STUDENT_GPS_ACCURACY_METERS,
  aggregateGpsSamples,
  calculateDistanceMeters,
  getAttendanceWindowState,
  isValidOnlineCodeFormat,
  normalizeOnlineCode,
  type AggregatedGpsSample,
  type GpsReadingSample,
} from '../../../shared/attendance';
import {
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  formatLagosDateDisplay,
} from '../../../shared/classSchedule';
import { useToast } from '../../context/toastContext';
import {
  submitOnlineAttendance,
  submitPhysicalAttendance,
} from '../../services/attendanceService';
import type { ClassRecord } from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';
import { InteractiveRadiusMap } from '../maps/InteractiveRadiusMap';
import {
  AlertBanner,
  Button,
  Modal,
  StatusBadge,
  WebdevMarkLoader,
} from '../ui';

export type StudentCheckInMode = 'auto' | 'preview';

interface StudentCheckInModalProps {
  open: boolean;
  onClose: () => void;
  classItem: ClassRecord | null;
  trustedNowMs: number;
  initialMode?: StudentCheckInMode;
}

function formatGeolocationError(err: unknown): Error {
  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'number'
  ) {
    const code = (err as { code: number }).code;
    if (code === 1) {
      return new Error(
        'Location permission was denied. Allow precise location access in your browser settings and retry.'
      );
    }
    if (code === 2) {
      return new Error(
        'Your device GPS position is unavailable. Turn on GPS / Location Services and retry.'
      );
    }
    if (code === 3) {
      return new Error(
        'GPS signal timed out. Step near a window or outdoors and tap Refresh Location.'
      );
    }
  }
  return err instanceof Error
    ? err
    : new Error('Unable to read a precise GPS location right now. Please retry.');
}

/**
 * Captures a burst of strict high-accuracy GPS readings (no coarse IP/cell fallback),
 * filters out noisy outliers, and computes an inverse-variance weighted fix.
 */
function captureStrictStudentGps(durationMs = 3200): Promise<AggregatedGpsSample> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(
        new Error(
          'Location services are not supported by this browser. Open on a GPS-enabled mobile browser.'
        )
      );
      return;
    }

    const samples: GpsReadingSample[] = [];
    let lastError: GeolocationPositionError | null = null;
    let watchId: number | null = null;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
      }

      const aggregated = aggregateGpsSamples(samples);
      if (!aggregated) {
        reject(
          lastError
            ? formatGeolocationError(lastError)
            : new Error(
                'No GPS fix received. Turn on GPS / High Accuracy mode and move near a window or outdoors.'
              )
        );
        return;
      }
      resolve(aggregated);
    };

    const timer = window.setTimeout(finish, durationMs);

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const accuracy =
          typeof pos.coords.accuracy === 'number' &&
          Number.isFinite(pos.coords.accuracy) &&
          pos.coords.accuracy > 0
            ? pos.coords.accuracy
            : 150;

        samples.push({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy,
          timestamp: Date.now(),
        });

        const verySharpCount = samples.filter((s) => s.accuracy <= 15).length;
        const solidCount = samples.filter((s) => s.accuracy <= 25).length;
        if (verySharpCount >= 2 || solidCount >= 3) {
          finish();
        }
      },
      (err) => {
        lastError = err;
        if (err.code === err.PERMISSION_DENIED) {
          finish();
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: durationMs + 3000,
      }
    );
  });
}

type ModalViewPhase = 'auto_checking' | 'preview' | 'success';

function StudentCheckInContent({
  classItem,
  trustedNowMs,
  initialMode,
  onClose,
}: {
  classItem: ClassRecord;
  trustedNowMs: number;
  initialMode: StudentCheckInMode;
  onClose: () => void;
}) {
  const { showToast } = useToast();

  const isOnline =
    classItem.attendanceType === 'online' ||
    classItem.deliveryMode === 'virtual';
  const hasCoordinates =
    typeof classItem.latitude === 'number' &&
    typeof classItem.longitude === 'number';
  const geolocationSupported =
    typeof navigator !== 'undefined' && 'geolocation' in navigator;
  const windowInfo = getAttendanceWindowState(classItem, trustedNowMs);
  const permittedRadius =
    classItem.attendanceRadiusMeters || DEFAULT_ATTENDANCE_RADIUS_METERS;

  const shouldAutoCheckOnOpen =
    !isOnline &&
    hasCoordinates &&
    initialMode === 'auto' &&
    windowInfo.state === 'open';

  const [viewPhase, setViewPhase] = useState<ModalViewPhase>(
    shouldAutoCheckOnOpen ? 'auto_checking' : 'preview'
  );
  const [directedFromMarkAttendance, setDirectedFromMarkAttendance] =
    useState(false);
  const [redirectNotice, setRedirectNotice] = useState<{
    tone: 'warning' | 'error';
    message: string;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState(
    shouldAutoCheckOnOpen ? 'Checking your live GPS location...' : ''
  );
  const [onlineErrorMsg, setOnlineErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [liveGps, setLiveGps] = useState<AggregatedGpsSample | null>(null);
  const [movementDeltaMeters, setMovementDeltaMeters] = useState<number | null>(
    null
  );
  const [locatingLive, setLocatingLive] = useState(false);
  const [liveGeoWarning, setLiveGeoWarning] = useState<string | null>(null);

  const [codeInput, setCodeInput] = useState('');
  const watchRef = useRef<number | null>(null);
  const liveGpsRef = useRef<AggregatedGpsSample | null>(null);

  const updateGpsWithMovement = useCallback(
    (nextSample: AggregatedGpsSample) => {
      const prev = liveGpsRef.current;
      if (prev && hasCoordinates) {
        const prevDist = Math.round(
          calculateDistanceMeters(
            classItem.latitude!,
            classItem.longitude!,
            prev.latitude,
            prev.longitude
          )
        );
        const nextDist = Math.round(
          calculateDistanceMeters(
            classItem.latitude!,
            classItem.longitude!,
            nextSample.latitude,
            nextSample.longitude
          )
        );
        setMovementDeltaMeters(nextDist - prevDist);
      }
      liveGpsRef.current = nextSample;
      setLiveGps(nextSample);
    },
    [hasCoordinates, classItem.latitude, classItem.longitude]
  );

  const stopLiveWatch = useCallback(() => {
    if (
      watchRef.current !== null &&
      typeof navigator !== 'undefined' &&
      navigator.geolocation
    ) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
  }, []);

  // When tapping Mark Attendance (auto mode): check GPS immediately.
  // If inside the circle with accurate GPS -> record Present immediately.
  // Otherwise -> direct straight into the single Preview mode (never creating a separate Mark preview).
  useEffect(() => {
    if (!shouldAutoCheckOnOpen) {
      return;
    }

    let cancelled = false;

    const runAutoCheckIn = async () => {
      try {
        const gps = await captureStrictStudentGps(3200);
        if (cancelled) return;
        updateGpsWithMovement(gps);

        if (gps.accuracy > MAX_STUDENT_GPS_ACCURACY_METERS) {
          setDirectedFromMarkAttendance(true);
          setRedirectNotice({
            tone: 'warning',
            message: `Location precision is ±${gps.accuracy} m (likely Wi-Fi/network rather than GPS). Directed to Preview — turn on phone GPS or step near a window and tap Refresh Location.`,
          });
          setViewPhase('preview');
          return;
        }

        const distance = calculateDistanceMeters(
          classItem.latitude!,
          classItem.longitude!,
          gps.latitude,
          gps.longitude
        );
        const roundedDistance = Math.round(distance);

        if (distance > permittedRadius) {
          const outsideBy = Math.max(1, roundedDistance - permittedRadius);
          setDirectedFromMarkAttendance(true);
          setRedirectNotice({
            tone: 'warning',
            message: `You are ${outsideBy} m outside the circle (${roundedDistance} m from center). Walk inside the blue circle using Refresh Location, then close Preview and tap Mark Attendance.`,
          });
          setViewPhase('preview');
          return;
        }

        setPhaseLabel('Inside circle — marking Present...');
        const res = await submitPhysicalAttendance({
          classId: classItem.id,
          latitude: gps.latitude,
          longitude: gps.longitude,
          accuracyMeters: gps.accuracy,
          sampledAtMs: gps.timestamp,
          sampleCount: gps.sampleCount,
        });
        if (cancelled) return;

        const confirmation = `Present recorded (${res.distanceMeters} m from center pin, within ${res.permittedRadiusMeters} m circle).`;
        setSuccessMsg(confirmation);
        setViewPhase('success');
        showToast({
          tone: 'success',
          title: 'Attendance recorded',
          description: confirmation,
        });
      } catch (err) {
        if (cancelled) return;
        setDirectedFromMarkAttendance(true);
        setRedirectNotice({
          tone: 'error',
          message: getReadableAuthError(err),
        });
        setViewPhase('preview');
      } finally {
        if (!cancelled) {
          setPhaseLabel('');
        }
      }
    };

    void runAutoCheckIn();

    return () => {
      cancelled = true;
    };
  }, [
    shouldAutoCheckOnOpen,
    classItem.id,
    classItem.latitude,
    classItem.longitude,
    permittedRadius,
    showToast,
    updateGpsWithMovement,
  ]);

  // Continuous live GPS watch while in Preview mode, filtering out sudden coarse jumps
  useEffect(() => {
    if (
      isOnline ||
      !hasCoordinates ||
      viewPhase !== 'preview' ||
      !geolocationSupported
    ) {
      stopLiveWatch();
      return;
    }

    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setLocatingLive(false);
        setLiveGeoWarning(null);
        const accuracy =
          typeof pos.coords.accuracy === 'number' &&
          Number.isFinite(pos.coords.accuracy) &&
          pos.coords.accuracy > 0
            ? pos.coords.accuracy
            : 150;

        const currentBest = liveGpsRef.current;
        // Do not let a coarse network glitch overwrite a sharp recent GPS fix
        if (
          currentBest &&
          Date.now() - currentBest.timestamp < 15_000 &&
          currentBest.accuracy <= 40 &&
          accuracy > 100
        ) {
          return;
        }

        const nextSample: AggregatedGpsSample = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(accuracy),
          timestamp: Date.now(),
          sampleCount: 1,
        };
        updateGpsWithMovement(nextSample);
      },
      (err) => {
        setLocatingLive(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLiveGeoWarning(
            'Enable browser location permission so your live distance to the circle appears.'
          );
        } else {
          setLiveGeoWarning(
            'Searching for a clear GPS fix. Step outdoors or near a window and tap Refresh Location.'
          );
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 10_000,
      }
    );

    return () => {
      stopLiveWatch();
    };
  }, [
    isOnline,
    hasCoordinates,
    viewPhase,
    geolocationSupported,
    stopLiveWatch,
    updateGpsWithMovement,
  ]);

  const liveDistanceMeters =
    hasCoordinates && liveGps
      ? Math.round(
          calculateDistanceMeters(
            classItem.latitude!,
            classItem.longitude!,
            liveGps.latitude,
            liveGps.longitude
          )
        )
      : null;

  const metersOutsideCircle =
    liveDistanceMeters !== null
      ? Math.max(0, liveDistanceMeters - permittedRadius)
      : null;

  const isInsideCircle =
    liveDistanceMeters !== null && liveDistanceMeters <= permittedRadius;
  const hasAcceptableAccuracy =
    liveGps !== null && liveGps.accuracy <= MAX_STUDENT_GPS_ACCURACY_METERS;

  const isLocatingLive =
    locatingLive ||
    (!isOnline &&
      hasCoordinates &&
      viewPhase === 'preview' &&
      geolocationSupported &&
      !liveGps &&
      !liveGeoWarning);

  const activeGeoWarning =
    liveGeoWarning ||
    (!geolocationSupported && !isOnline
      ? 'Location services are unavailable in this browser.'
      : null);

  const isBusy = submitting || viewPhase === 'auto_checking';

  const handleClose = () => {
    if (isBusy) return;
    stopLiveWatch();
    onClose();
  };

  // Preview Refresh Location: takes a fresh strict GPS burst and shows whether user moved closer or farther
  const handleRefreshPreviewLocation = async () => {
    if (locatingLive) return;
    setLocatingLive(true);
    setLiveGeoWarning(null);
    setRedirectNotice(null);
    try {
      const sample = await captureStrictStudentGps(2800);
      updateGpsWithMovement(sample);
    } catch (err) {
      setLiveGeoWarning(getReadableAuthError(err));
    } finally {
      setLocatingLive(false);
    }
  };

  const handleOnlineCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setOnlineErrorMsg(null);
    setSuccessMsg(null);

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

    setSubmitting(true);
    setPhaseLabel('Verifying attendance code...');
    try {
      await submitOnlineAttendance({
        classId: classItem.id,
        code: normalized,
      });
      const confirmation =
        'Your attendance has been recorded as Present for this online session.';
      setSuccessMsg(confirmation);
      setViewPhase('success');
      showToast({
        tone: 'success',
        title: 'Online attendance recorded',
        description: `${classItem.title} marked Present.`,
      });
    } catch (error) {
      setOnlineErrorMsg(getReadableAuthError(error));
    } finally {
      setSubmitting(false);
      setPhaseLabel('');
    }
  };

  const modalTitle = isOnline
    ? 'Mark Online Attendance'
    : viewPhase === 'success'
      ? 'Attendance Recorded'
      : viewPhase === 'auto_checking'
        ? 'Checking Location'
        : 'Preview Classroom Location';

  return (
    <Modal
      open
      onClose={handleClose}
      title={modalTitle}
      description={`${classItem.title} · ${formatLagosDateDisplay(classItem.scheduledDate)} · ${classItem.attendanceOpensAt || classItem.startTime}–${classItem.attendanceClosesAt || classItem.endTime} WAT`}
      size={
        isOnline || viewPhase === 'success' || viewPhase === 'auto_checking'
          ? 'sm'
          : 'md'
      }
      footer={
        viewPhase === 'success' ? (
          <Button variant="primary" onClick={handleClose}>
            Done
          </Button>
        ) : !isOnline && viewPhase === 'preview' ? (
          <Button variant="outline" onClick={handleClose}>
            Cancel Preview
          </Button>
        ) : (
          <Button variant="outline" onClick={handleClose} disabled={isBusy}>
            Close
          </Button>
        )
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
          <span className="font-medium text-[#475569]">
            {isOnline
              ? 'Online Session Verification'
              : viewPhase === 'auto_checking'
                ? 'Verifying You Are Inside Circle'
                : 'Location Preview Only (Never Marks Attendance)'}
          </span>
          <StatusBadge
            label={
              !isOnline && viewPhase === 'preview'
                ? 'Preview Mode'
                : windowInfo.state === 'open'
                  ? 'Attendance Open'
                  : windowInfo.state === 'before_open'
                    ? 'Not Open Yet'
                    : 'Attendance Closed'
            }
            tone={
              !isOnline && viewPhase === 'preview'
                ? 'info'
                : windowInfo.state === 'open'
                  ? 'success'
                  : windowInfo.state === 'before_open'
                    ? 'info'
                    : 'neutral'
            }
          />
        </div>

        {viewPhase === 'success' && successMsg ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-7 text-center text-emerald-950">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#16A34A] text-white shadow-sm animate-webdev-tick">
              <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
            </div>
            <p className="mt-4 font-display text-lg font-bold text-emerald-950">
              Present Recorded
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-emerald-900">
              {successMsg}
            </p>
          </div>
        ) : viewPhase === 'auto_checking' || submitting ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] py-10 px-4 text-center">
            <WebdevMarkLoader size="md" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-[#102A43]">
                {phaseLabel || 'Checking your location...'}
              </p>
              <p className="text-xs text-[#64748B]">
                Measuring strict GPS coordinates against the {permittedRadius} m
                circle.
              </p>
            </div>
          </div>
        ) : isOnline ? (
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
              loading={submitting}
              disabled={windowInfo.state !== 'open'}
            >
              Submit Attendance Code
            </Button>
          </form>
        ) : (
          <div className="space-y-3.5">
            {directedFromMarkAttendance && redirectNotice ? (
              <AlertBanner
                tone={redirectNotice.tone}
                title="Directed to Location Preview"
                message={redirectNotice.message}
              />
            ) : (
              <div className="rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] px-3.5 py-2.5 text-xs leading-relaxed text-[#1E40AF]">
                <span className="font-semibold text-[#102A43]">
                  How Preview Works:
                </span>{' '}
                See the blue circle and the red line showing how many metres outside you are. Walk closer and tap{' '}
                <span className="font-semibold">Refresh Location</span> until it shows you are inside the circle, then tap{' '}
                <span className="font-semibold">Cancel Preview</span> and press{' '}
                <span className="font-semibold">Mark Attendance</span>.
              </div>
            )}

            {activeGeoWarning ? (
              <AlertBanner tone="warning" message={activeGeoWarning} />
            ) : null}

            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 font-bold text-[#102A43]">
                  <MapPin
                    className="h-4 w-4 shrink-0 text-[#2563EB]"
                    aria-hidden="true"
                  />
                  <span>
                    {classItem.location ||
                      classItem.locationOrLink ||
                      'Physical Classroom'}
                  </span>
                </p>
                <span className="font-mono text-[11px] font-semibold text-[#1D4ED8] tabular-nums">
                  {permittedRadius} m circle
                </span>
              </div>
              {classItem.locationAddress ? (
                <p className="text-[#64748B]">{classItem.locationAddress}</p>
              ) : null}
            </div>

            {hasCoordinates ? (
              <div className="overflow-hidden rounded-xl border border-[#CBD5E1]">
                <InteractiveRadiusMap
                  latitude={classItem.latitude!}
                  longitude={classItem.longitude!}
                  radiusMeters={permittedRadius}
                  secondaryPoint={
                    liveGps
                      ? {
                          latitude: liveGps.latitude,
                          longitude: liveGps.longitude,
                          accuracyMeters: liveGps.accuracy,
                          label: 'Your live spot',
                        }
                      : null
                  }
                  showRadiusLine
                  heightClassName="h-52 sm:h-60"
                />
              </div>
            ) : (
              <AlertBanner
                tone="warning"
                message="Classroom coordinates have not been pinned yet. Contact your instructor."
              />
            )}

            {hasCoordinates ? (
              <div
                className={`space-y-2 rounded-xl border px-3.5 py-3 text-xs ${
                  liveDistanceMeters === null
                    ? 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'
                    : isInsideCircle && hasAcceptableAccuracy
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                }`}
              >
                {liveDistanceMeters !== null && liveGps ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold tabular-nums">
                        {isInsideCircle
                          ? `Inside the circle (${liveDistanceMeters} m from center)`
                          : `${metersOutsideCircle} m outside the circle`}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {movementDeltaMeters !== null ? (
                          movementDeltaMeters <= -2 ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 tabular-nums">
                              <ArrowDownRight
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              <span>
                                Nearing ({Math.abs(movementDeltaMeters)} m closer)
                              </span>
                            </span>
                          ) : movementDeltaMeters >= 2 ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800 tabular-nums">
                              <ArrowUpRight
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              <span>
                                Going far (+{movementDeltaMeters} m)
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
                              <Minus className="h-3 w-3" aria-hidden="true" />
                              <span>Same spot</span>
                            </span>
                          )
                        ) : null}

                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                            liveGps.accuracy <= IDEAL_GPS_ACCURACY_METERS
                              ? 'bg-emerald-100 text-emerald-900'
                              : liveGps.accuracy <= MAX_STUDENT_GPS_ACCURACY_METERS
                                ? 'bg-blue-100 text-blue-900'
                                : 'bg-red-100 text-red-900'
                          }`}
                        >
                          GPS ±{liveGps.accuracy} m
                        </span>
                      </div>
                    </div>

                    <p className="text-[11px] leading-relaxed tabular-nums">
                      {!hasAcceptableAccuracy
                        ? `Your device reported ±${liveGps.accuracy} m spread (likely Wi-Fi/network instead of real GPS). Step outdoors or turn on phone GPS and tap Refresh Location.`
                        : isInsideCircle
                          ? windowInfo.state === 'open'
                            ? `Distance from center: ${liveDistanceMeters} m / ${permittedRadius} m. Tap "Cancel Preview" below, then tap "Mark Attendance".`
                            : windowInfo.state === 'before_open'
                              ? `You are inside the circle (${liveDistanceMeters} / ${permittedRadius} m). Attendance opens at ${classItem.attendanceOpensAt || classItem.startTime} WAT.`
                              : 'You are inside the circle, though the attendance window for this class has closed.'
                          : `Distance from center pin: ${liveDistanceMeters} m (circle line is at ${permittedRadius} m). Follow the red line on the map and tap Refresh Location as you move closer.`}
                    </p>
                  </>
                ) : (
                  <p className="font-medium">
                    {isLocatingLive
                      ? 'Measuring your live GPS distance to the circle...'
                      : 'Tap Refresh Location to measure how many metres outside the circle you are.'}
                  </p>
                )}
              </div>
            ) : null}

            <Button
              type="button"
              fullWidth
              variant="primary"
              loading={locatingLive}
              onClick={() => void handleRefreshPreviewLocation()}
              disabled={!hasCoordinates || isLocatingLive}
            >
              {!locatingLive ? (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              ) : null}
              <span>Refresh Location</span>
            </Button>
          </div>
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
  initialMode = 'auto',
}: StudentCheckInModalProps) {
  if (!open || !classItem) return null;

  return (
    <StudentCheckInContent
      key={`${classItem.id}:${initialMode}`}
      classItem={classItem}
      trustedNowMs={trustedNowMs}
      initialMode={initialMode}
      onClose={onClose}
    />
  );
}
