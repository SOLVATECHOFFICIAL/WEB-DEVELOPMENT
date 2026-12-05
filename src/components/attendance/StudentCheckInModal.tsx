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

interface StudentCheckInModalProps {
  open: boolean;
  onClose: () => void;
  classItem: ClassRecord | null;
  trustedNowMs: number;
}

interface GpsSample {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
}

function captureFreshHighAccuracyGps(timeoutMs = 10000): Promise<GpsSample> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(
        new Error(
          'Location services are not supported by this browser. Try using a GPS-enabled mobile browser.'
        )
      );
      return;
    }

    let best: GpsSample | null = null;
    let watchId: number | null = null;
    let finished = false;

    const cleanup = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
    };

    const finishWithBest = () => {
      if (finished) return;
      finished = true;
      cleanup();
      if (best) {
        resolve(best);
      } else {
        reject(
          new Error(
            'Unable to obtain a fresh GPS reading. Move near a window or outdoors and retry.'
          )
        );
      }
    };

    const sampleTimer = window.setTimeout(finishWithBest, 2400);
    const hardTimeout = window.setTimeout(() => {
      window.clearTimeout(sampleTimer);
      finishWithBest();
    }, timeoutMs);

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const sample: GpsSample = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: Date.now(),
        };
        if (!best || sample.accuracy < best.accuracy) {
          best = sample;
        }
        if (sample.accuracy <= 20) {
          window.clearTimeout(sampleTimer);
          window.clearTimeout(hardTimeout);
          finishWithBest();
        }
      },
      (geoErr) => {
        if (best) {
          window.clearTimeout(sampleTimer);
          window.clearTimeout(hardTimeout);
          finishWithBest();
          return;
        }
        finished = true;
        window.clearTimeout(sampleTimer);
        window.clearTimeout(hardTimeout);
        cleanup();
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          reject(
            new Error(
              'Location permission was denied. Allow location access in your browser settings and retry.'
            )
          );
        } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
          reject(
            new Error(
              'Your device location is currently unavailable. Move to an open spot and retry.'
            )
          );
        } else {
          reject(
            new Error(
              'Location check timed out. Move near a window or outdoors and retry.'
            )
          );
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: timeoutMs,
      }
    );
  });
}

export function StudentCheckInModal({
  open,
  onClose,
  classItem,
  trustedNowMs,
}: StudentCheckInModalProps) {
  const { showToast } = useToast();

  const [submitting, setSubmitting] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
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

  const isOnline = Boolean(
    classItem &&
      (classItem.attendanceType === 'online' ||
        classItem.deliveryMode === 'virtual')
  );
  const hasCoordinates = Boolean(
    classItem &&
      typeof classItem.latitude === 'number' &&
      typeof classItem.longitude === 'number'
  );
  const geolocationSupported =
    typeof navigator !== 'undefined' && 'geolocation' in navigator;

  // Continuously watch live GPS distance line while modal is open for physical classes
  useEffect(() => {
    if (
      !open ||
      !classItem ||
      isOnline ||
      !hasCoordinates ||
      successMsg ||
      !geolocationSupported
    ) {
      stopLiveWatch();
      return;
    }

    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setLocatingLive(false);
        setLiveGeoWarning(null);
        setLiveGps({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: Date.now(),
        });
      },
      (err) => {
        setLocatingLive(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLiveGeoWarning(
            'Enable browser location permission so your live distance to the circle appears.'
          );
        } else {
          setLiveGeoWarning(
            'Searching for a clear GPS signal. Move near a window or outdoors if needed.'
          );
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 10000,
      }
    );

    return () => {
      stopLiveWatch();
    };
  }, [
    open,
    classItem,
    isOnline,
    hasCoordinates,
    successMsg,
    geolocationSupported,
    stopLiveWatch,
  ]);

  if (!classItem) return null;

  const isLocatingLive =
    locatingLive ||
    (open &&
      !isOnline &&
      hasCoordinates &&
      !successMsg &&
      geolocationSupported &&
      !liveGps &&
      !liveGeoWarning);
  const activeGeoWarning =
    liveGeoWarning ||
    (!geolocationSupported && !isOnline
      ? 'Location services are unavailable in this browser.'
      : null);

  const windowInfo = getAttendanceWindowState(classItem, trustedNowMs);
  const permittedRadius =
    classItem.attendanceRadiusMeters || DEFAULT_ATTENDANCE_RADIUS_METERS;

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

  const resetAndClose = () => {
    if (submitting) return;
    stopLiveWatch();
    setErrorMsg(null);
    setSuccessMsg(null);
    setPhaseLabel('');
    setLiveGps(null);
    setLiveGeoWarning(null);
    setCodeInput('');
    onClose();
  };

  const handleRefreshLiveGps = async () => {
    setLocatingLive(true);
    setLiveGeoWarning(null);
    setErrorMsg(null);
    try {
      const sample = await captureFreshHighAccuracyGps(8000);
      setLiveGps(sample);
    } catch (err) {
      setLiveGeoWarning(getReadableAuthError(err));
    } finally {
      setLocatingLive(false);
    }
  };

  const handlePhysicalMarkAttendance = async () => {
    if (submitting) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (windowInfo.state !== 'open') {
      setErrorMsg(
        windowInfo.state === 'before_open'
          ? `Attendance opens at ${classItem.attendanceOpensAt || classItem.startTime}.`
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
        liveGps && gpsAge <= 5000 && liveGps.accuracy <= 25
          ? liveGps
          : await captureFreshHighAccuracyGps();

      setLiveGps(gps);

      if (gps.accuracy > MAX_STUDENT_GPS_ACCURACY_METERS) {
        setErrorMsg(
          `Your current GPS spread is ±${Math.round(gps.accuracy)} m, which is too wide to verify accurately. Move outdoors or near an open area and retry.`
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
          ? `Attendance opens at ${classItem.attendanceOpensAt || classItem.startTime}.`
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

  return (
    <Modal
      open={open}
      onClose={resetAndClose}
      title={isOnline ? 'Mark Online Attendance' : 'Mark Physical Attendance'}
      description={`${classItem.title} · ${formatLagosDateDisplay(classItem.scheduledDate)} · ${classItem.attendanceOpensAt || classItem.startTime}–${classItem.attendanceClosesAt || classItem.endTime}`}
      size={isOnline ? 'sm' : 'md'}
      footer={
        successMsg ? (
          <Button variant="primary" onClick={resetAndClose}>
            Done
          </Button>
        ) : (
          <Button variant="outline" onClick={resetAndClose} disabled={submitting}>
            Close
          </Button>
        )
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
          <span className="font-medium text-[#475569]">
            {isOnline ? 'Online Session Verification' : 'In-Person Classroom Check-In'}
          </span>
          <StatusBadge
            label={
              windowInfo.state === 'open'
                ? 'Attendance Open'
                : windowInfo.state === 'before_open'
                  ? 'Not Open Yet'
                  : 'Attendance Closed'
            }
            tone={
              windowInfo.state === 'open'
                ? 'success'
                : windowInfo.state === 'before_open'
                  ? 'info'
                  : 'neutral'
            }
          />
        </div>

        {successMsg ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]"
                aria-hidden="true"
              />
              <div>
                <p className="font-bold">Present Recorded</p>
                <p className="mt-1 leading-relaxed">{successMsg}</p>
              </div>
            </div>
          </div>
        ) : submitting ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] py-8 px-4 text-center">
            <WebdevMarkLoader size="md" />
            <p className="text-xs font-semibold text-[#102A43]">{phaseLabel}</p>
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
              disabled={windowInfo.state !== 'open'}
            >
              Submit Attendance Code
            </Button>
          </form>
        ) : (
          <div className="space-y-3.5">
            {errorMsg ? <AlertBanner tone="error" message={errorMsg} /> : null}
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
                  heightClassName="h-48 sm:h-56"
                />
              </div>
            ) : null}

            {hasCoordinates ? (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  liveDistanceMeters === null
                    ? 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'
                    : isInsideCircle
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                }`}
              >
                <div className="min-w-0">
                  {liveDistanceMeters !== null ? (
                    <p className="font-semibold tabular-nums">
                      {isInsideCircle
                        ? `Inside check-in zone (${liveDistanceMeters} m from center · GPS ±${Math.round(liveGps!.accuracy)} m)`
                        : `${liveDistanceMeters} m away — move ${liveDistanceMeters - permittedRadius} m closer into the blue circle`}
                    </p>
                  ) : (
                    <p className="font-medium">
                      {isLocatingLive
                        ? 'Measuring your live GPS distance...'
                        : 'Tap Refresh GPS to check your live distance to the circle.'}
                    </p>
                  )}
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleRefreshLiveGps()}
                  disabled={isLocatingLive}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isLocatingLive ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Refresh GPS</span>
                </Button>
              </div>
            ) : null}

            <Button
              type="button"
              fullWidth
              onClick={() => void handlePhysicalMarkAttendance()}
              disabled={windowInfo.state !== 'open' || !hasCoordinates}
            >
              {errorMsg ? (
                <>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Retry Location &amp; Mark Attendance</span>
                </>
              ) : (
                <>
                  <Navigation className="h-4 w-4" aria-hidden="true" />
                  <span>Mark Attendance Now</span>
                </>
              )}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
