import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  MapPin,
  Navigation,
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

interface GpsSample {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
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
        'Location permission was denied. Allow location access in your browser settings and retry.'
      );
    }
    if (code === 2) {
      return new Error(
        'Your device location is currently unavailable. Turn on device location services and retry.'
      );
    }
    if (code === 3) {
      return new Error(
        'Location check timed out. Move near a window or outdoors and retry.'
      );
    }
  }
  return err instanceof Error
    ? err
    : new Error('Unable to read your device location right now. Please retry.');
}

function readSinglePosition(options: PositionOptions): Promise<GpsSample> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: Date.now(),
        });
      },
      (err) => reject(err),
      options
    );
  });
}

function refineViaWatch(
  initialSample: GpsSample,
  durationMs = 1500
): Promise<GpsSample> {
  return new Promise((resolve) => {
    let best = initialSample;
    let watchId: number | null = null;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
      }
      resolve(best);
    };

    const timer = window.setTimeout(finish, durationMs);
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const candidate: GpsSample = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: Date.now(),
        };
        if (candidate.accuracy <= best.accuracy) {
          best = candidate;
        }
        if (candidate.accuracy <= 35) {
          window.clearTimeout(timer);
          finish();
        }
      },
      () => {
        window.clearTimeout(timer);
        finish();
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: durationMs,
      }
    );
  });
}

async function captureBestStudentGps(fallbackSample?: GpsSample | null): Promise<GpsSample> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error(
      'Location services are not supported by this browser. Try using a GPS-enabled mobile browser.'
    );
  }

  try {
    const highAccuracy = await readSinglePosition({
      enableHighAccuracy: true,
      maximumAge: 4000,
      timeout: 5500,
    });
    if (highAccuracy.accuracy <= 65) {
      return highAccuracy;
    }
    return await refineViaWatch(highAccuracy, 1600);
  } catch (highErr) {
    const code =
      typeof highErr === 'object' &&
      highErr !== null &&
      'code' in highErr &&
      typeof (highErr as { code: unknown }).code === 'number'
        ? (highErr as { code: number }).code
        : null;

    if (code === 1) {
      throw formatGeolocationError(highErr);
    }

    try {
      return await readSinglePosition({
        enableHighAccuracy: false,
        maximumAge: 10_000,
        timeout: 4500,
      });
    } catch (coarseErr) {
      if (
        fallbackSample &&
        Date.now() - fallbackSample.timestamp <= 20_000
      ) {
        return fallbackSample;
      }
      throw formatGeolocationError(coarseErr);
    }
  }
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
  const isStrictPreview = !isOnline && initialMode === 'preview';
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
  const [submitting, setSubmitting] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState(
    shouldAutoCheckOnOpen ? 'Checking your live GPS location...' : ''
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outsideWarning, setOutsideWarning] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [liveGps, setLiveGps] = useState<GpsSample | null>(null);
  const [locatingLive, setLocatingLive] = useState(false);
  const [liveGeoWarning, setLiveGeoWarning] = useState<string | null>(null);

  const [codeInput, setCodeInput] = useState('');
  const watchRef = useRef<number | null>(null);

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

  // Step 1 (Auto Check-In mode): roll spinner -> read GPS -> if in range, record immediately and tick!
  // If outside range or GPS fails, switch cleanly to the live circle map.
  useEffect(() => {
    if (!shouldAutoCheckOnOpen || isStrictPreview) {
      return;
    }

    let cancelled = false;

    const runAutoCheckIn = async () => {
      try {
        const gps = await captureBestStudentGps();
        if (cancelled) return;
        setLiveGps(gps);

        if (gps.accuracy > MAX_STUDENT_GPS_ACCURACY_METERS) {
          setErrorMsg(
            `Your device location accuracy (±${Math.round(gps.accuracy)} m) is too coarse to verify check-in. Move to a clearer spot and retry.`
          );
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
          setOutsideWarning(
            `You are ${roundedDistance} m from the classroom pin — move ${roundedDistance - permittedRadius} m closer into the blue circle.`
          );
          setViewPhase('preview');
          return;
        }

        setPhaseLabel('Inside check-in zone — marking Present...');
        const res = await submitPhysicalAttendance({
          classId: classItem.id,
          latitude: gps.latitude,
          longitude: gps.longitude,
          accuracyMeters: gps.accuracy,
          sampledAtMs: gps.timestamp,
        });
        if (cancelled) return;

        const confirmation = `Present recorded (${res.distanceMeters} m from center pin, within ${res.permittedRadiusMeters} m zone).`;
        setSuccessMsg(confirmation);
        setViewPhase('success');
        showToast({
          tone: 'success',
          title: 'Attendance recorded',
          description: confirmation,
        });
      } catch (err) {
        if (cancelled) return;
        setErrorMsg(getReadableAuthError(err));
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
    isStrictPreview,
    classItem.id,
    classItem.latitude,
    classItem.longitude,
    permittedRadius,
    showToast,
  ]);

  // Step 2 (Live Map): stream live GPS position continuously so student can walk into the circle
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
        const nextSample: GpsSample = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: Date.now(),
        };
        setLiveGps(nextSample);
        const dist = Math.round(
          calculateDistanceMeters(
            classItem.latitude!,
            classItem.longitude!,
            nextSample.latitude,
            nextSample.longitude
          )
        );
        if (dist <= permittedRadius) {
          setOutsideWarning(null);
        }
      },
      (err) => {
        setLocatingLive(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLiveGeoWarning(
            'Enable browser location permission so your live distance to the circle appears.'
          );
        } else {
          setLiveGeoWarning(
            'Searching for a clear GPS signal. Tap Refresh GPS or move near a window.'
          );
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 10000,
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
    classItem.latitude,
    classItem.longitude,
    permittedRadius,
    stopLiveWatch,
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
  const isInsideCircle =
    liveDistanceMeters !== null && liveDistanceMeters <= permittedRadius;

  const isLocatingLive =
    locatingLive ||
    (!isOnline &&
      hasCoordinates &&
      viewPhase === 'preview' &&
      geolocationSupported &&
      !liveGps &&
      !liveGeoWarning);

  const activeGeoWarning =
    !errorMsg &&
    (liveGeoWarning ||
      (!geolocationSupported && !isOnline
        ? 'Location services are unavailable in this browser.'
        : null));

  const isBusy = submitting || viewPhase === 'auto_checking';

  const handleClose = () => {
    if (isBusy) return;
    stopLiveWatch();
    onClose();
  };

  const handleRefreshLiveGps = async () => {
    if (locatingLive) return;
    setLocatingLive(true);
    setLiveGeoWarning(null);
    setErrorMsg(null);
    try {
      const sample = await captureBestStudentGps(liveGps);
      setLiveGps(sample);
      const dist = Math.round(
        calculateDistanceMeters(
          classItem.latitude!,
          classItem.longitude!,
          sample.latitude,
          sample.longitude
        )
      );
      if (dist <= permittedRadius) {
        setOutsideWarning(null);
      } else if (!isStrictPreview) {
        setOutsideWarning(
          `You are ${dist} m from the classroom pin — move ${dist - permittedRadius} m closer into the blue circle.`
        );
      }
    } catch (err) {
      setLiveGeoWarning(getReadableAuthError(err));
    } finally {
      setLocatingLive(false);
    }
  };

  const handlePhysicalMarkAttendance = async () => {
    // Preview mode must NEVER mark attendance.
    if (isStrictPreview || isBusy) return;
    setErrorMsg(null);
    setOutsideWarning(null);
    setSuccessMsg(null);

    if (windowInfo.state !== 'open') {
      setErrorMsg(
        windowInfo.state === 'before_open'
          ? `Attendance opens at ${classItem.attendanceOpensAt || classItem.startTime} WAT.`
          : 'The attendance window for this class has closed.'
      );
      return;
    }

    if (!hasCoordinates) {
      setErrorMsg(
        'Classroom coordinates have not been confirmed yet. Contact your instructor.'
      );
      return;
    }

    setSubmitting(true);
    setPhaseLabel('Confirming live GPS distance...');
    try {
      const gpsAge = liveGps ? Date.now() - liveGps.timestamp : Infinity;
      const gps =
        liveGps &&
        gpsAge <= 12_000 &&
        liveGps.accuracy <= MAX_STUDENT_GPS_ACCURACY_METERS
          ? liveGps
          : await captureBestStudentGps(liveGps);

      setLiveGps(gps);

      if (gps.accuracy > MAX_STUDENT_GPS_ACCURACY_METERS) {
        setErrorMsg(
          `Your current location spread is ±${Math.round(gps.accuracy)} m, which is too wide to verify accurately. Move outdoors or enable GPS and retry.`
        );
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
        setOutsideWarning(
          `You are ${roundedDistance} m away from the classroom pin — move ${roundedDistance - permittedRadius} m closer into the blue circle.`
        );
        return;
      }

      setPhaseLabel('Recording your attendance...');
      const res = await submitPhysicalAttendance({
        classId: classItem.id,
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracyMeters: gps.accuracy,
        sampledAtMs: gps.timestamp,
      });

      const confirmation = `Present recorded (${res.distanceMeters} m from center pin, within ${res.permittedRadiusMeters} m zone).`;
      setSuccessMsg(confirmation);
      setViewPhase('success');
      showToast({
        tone: 'success',
        title: 'Attendance recorded',
        description: confirmation,
      });
    } catch (error) {
      setErrorMsg(getReadableAuthError(error));
    } finally {
      setSubmitting(false);
      setPhaseLabel('');
    }
  };

  const handleOnlineCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (windowInfo.state !== 'open') {
      setErrorMsg(
        windowInfo.state === 'before_open'
          ? `Attendance opens at ${classItem.attendanceOpensAt || classItem.startTime} WAT.`
          : 'The attendance window for this class has closed.'
      );
      return;
    }

    const normalized = normalizeOnlineCode(codeInput);
    if (!isValidOnlineCodeFormat(normalized)) {
      setErrorMsg(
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
      setErrorMsg(getReadableAuthError(error));
    } finally {
      setSubmitting(false);
      setPhaseLabel('');
    }
  };

  const modalTitle = isOnline
    ? 'Mark Online Attendance'
    : isStrictPreview
      ? 'Preview Classroom Location'
      : 'Mark Physical Attendance';

  return (
    <Modal
      open
      onClose={handleClose}
      title={modalTitle}
      description={`${classItem.title} · ${formatLagosDateDisplay(classItem.scheduledDate)} · ${classItem.attendanceOpensAt || classItem.startTime}–${classItem.attendanceClosesAt || classItem.endTime} WAT`}
      size={isOnline || viewPhase === 'success' || viewPhase === 'auto_checking' ? 'sm' : 'md'}
      footer={
        viewPhase === 'success' ? (
          <Button variant="primary" onClick={handleClose}>
            Done
          </Button>
        ) : isStrictPreview ? (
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
              : isStrictPreview
                ? 'Location Preview Only (Does Not Mark Attendance)'
                : 'In-Person Classroom Check-In'}
          </span>
          <StatusBadge
            label={
              isStrictPreview
                ? 'Preview Mode'
                : windowInfo.state === 'open'
                  ? 'Attendance Open'
                  : windowInfo.state === 'before_open'
                    ? 'Not Open Yet'
                    : 'Attendance Closed'
            }
            tone={
              isStrictPreview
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
                Verifying your live GPS distance against the {permittedRadius} m
                classroom zone.
              </p>
            </div>
          </div>
        ) : isOnline ? (
          <form onSubmit={handleOnlineCodeSubmit} className="space-y-4">
            {errorMsg ? <AlertBanner tone="error" message={errorMsg} /> : null}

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
                    if (errorMsg) setErrorMsg(null);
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
            {isStrictPreview ? (
              <div className="rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] px-3.5 py-2.5 text-xs leading-relaxed text-[#1E40AF]">
                <span className="font-semibold text-[#102A43]">How Preview Works:</span>{' '}
                Walk closer to the blue circle and tap <span className="font-semibold">Refresh GPS</span> to check your distance. When it shows you are inside the circle, tap <span className="font-semibold">Cancel Preview</span> and then press <span className="font-semibold">Mark Attendance</span> on the class card.
              </div>
            ) : null}

            {!isStrictPreview && errorMsg ? (
              <AlertBanner tone="error" message={errorMsg} />
            ) : null}
            {!isStrictPreview && !errorMsg && outsideWarning ? (
              <AlertBanner tone="warning" message={outsideWarning} />
            ) : null}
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
            ) : null}

            {hasCoordinates ? (
              <div
                className={`flex flex-col gap-3 rounded-xl border px-3.5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
                  liveDistanceMeters === null
                    ? 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'
                    : isInsideCircle
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  {liveDistanceMeters !== null ? (
                    <>
                      <p className="font-semibold tabular-nums">
                        {isInsideCircle
                          ? `You are inside the circle (${liveDistanceMeters} m from center · GPS ±${Math.round(liveGps!.accuracy)} m)`
                          : `${liveDistanceMeters} m away — move ${liveDistanceMeters - permittedRadius} m closer into the blue circle`}
                      </p>
                      {isStrictPreview && isInsideCircle ? (
                        <p className="text-[11px] font-medium text-emerald-900">
                          {windowInfo.state === 'open'
                            ? 'Tap "Cancel Preview" below, then tap "Mark Attendance" to record your stand.'
                            : windowInfo.state === 'before_open'
                              ? `You are in range. Attendance opens at ${classItem.attendanceOpensAt || classItem.startTime} WAT — cancel preview and tap "Mark Attendance" once open.`
                              : 'You are in range, though the attendance window for this session has closed.'}
                        </p>
                      ) : isStrictPreview ? (
                        <p className="text-[11px] text-amber-900">
                          Move closer to the circle and tap Refresh GPS to update your distance.
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="font-medium">
                      {isLocatingLive
                        ? 'Measuring your live GPS distance...'
                        : 'Tap Refresh GPS to check your live distance to the circle.'}
                    </p>
                  )}
                </div>

                {!isStrictPreview ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={locatingLive}
                    onClick={() => void handleRefreshLiveGps()}
                    disabled={isLocatingLive}
                  >
                    {!locatingLive ? (
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : null}
                    <span>Refresh GPS</span>
                  </Button>
                ) : null}
              </div>
            ) : null}

            {isStrictPreview ? (
              <Button
                type="button"
                fullWidth
                variant="primary"
                loading={locatingLive}
                onClick={() => void handleRefreshLiveGps()}
                disabled={!hasCoordinates || isLocatingLive}
              >
                {!locatingLive ? (
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                ) : null}
                <span>Refresh GPS</span>
              </Button>
            ) : windowInfo.state === 'open' ? (
              <Button
                type="button"
                fullWidth
                variant={isInsideCircle ? 'success' : 'primary'}
                loading={submitting}
                onClick={() => void handlePhysicalMarkAttendance()}
                disabled={!hasCoordinates || isLocatingLive}
              >
                {isInsideCircle ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Inside Zone — Mark Attendance Now</span>
                  </>
                ) : errorMsg || outsideWarning ? (
                  <>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    <span>Retry Location &amp; Mark Attendance</span>
                  </>
                ) : (
                  <>
                    <Navigation className="h-4 w-4" aria-hidden="true" />
                    <span>Check Location &amp; Mark Attendance</span>
                  </>
                )}
              </Button>
            ) : (
              <div className="rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] px-3.5 py-2.5 text-center text-xs font-medium text-[#1E40AF]">
                {windowInfo.state === 'before_open'
                  ? `Attendance opens at ${classItem.attendanceOpensAt || classItem.startTime} WAT.`
                  : 'The attendance window for this class has closed.'}
              </div>
            )}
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
