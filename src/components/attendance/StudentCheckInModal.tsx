import { useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  MapPin,
  Navigation,
  RefreshCw,
} from 'lucide-react';
import {
  MAX_STUDENT_GPS_ACCURACY_METERS,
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

function captureFreshHighAccuracyGps(timeoutMs = 12000): Promise<GpsSample> {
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
            'Unable to obtain a fresh GPS reading. Move to an area with clearer signal and retry.'
          )
        );
      }
    };

    const sampleTimer = window.setTimeout(finishWithBest, 2600);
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
        // If we get an ultra-precise reading <= 20m quickly, complete promptly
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
              'Location permission was denied. Enable location access in your browser settings and try again.'
            )
          );
        } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
          reject(
            new Error(
              'Your device location is currently unavailable. Retry in an area with better GPS reception.'
            )
          );
        } else {
          reject(
            new Error(
              'Location request timed out. Move near a window or outdoors and retry.'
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
  const [lastAccuracyMeters, setLastAccuracyMeters] = useState<number | null>(
    null
  );

  const [codeInput, setCodeInput] = useState('');

  if (!classItem) return null;

  const isOnline =
    classItem.attendanceType === 'online' ||
    classItem.deliveryMode === 'virtual';
  const windowInfo = getAttendanceWindowState(classItem, trustedNowMs);
  const permittedRadius =
    classItem.attendanceRadiusMeters || DEFAULT_ATTENDANCE_RADIUS_METERS;
  const hasCoordinates =
    typeof classItem.latitude === 'number' &&
    typeof classItem.longitude === 'number';

  const resetAndClose = () => {
    if (submitting) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setPhaseLabel('');
    setLastAccuracyMeters(null);
    setCodeInput('');
    onClose();
  };

  const handlePhysicalMarkAttendance = async () => {
    if (submitting) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setLastAccuracyMeters(null);

    if (windowInfo.state !== 'open') {
      setErrorMsg(
        windowInfo.state === 'before_open'
          ? `Attendance opens at ${classItem.attendanceOpensAt || classItem.startTime} WAT.`
          : 'The attendance window for this class is closed.'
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
    setPhaseLabel('Requesting fresh high-accuracy GPS location...');
    try {
      const gps = await captureFreshHighAccuracyGps();
      setLastAccuracyMeters(Math.round(gps.accuracy));

      if (gps.accuracy > MAX_STUDENT_GPS_ACCURACY_METERS) {
        setErrorMsg(
          `Your current GPS accuracy is ±${Math.round(gps.accuracy)}m, which is not precise enough. Move to an area with better GPS reception and try again.`
        );
        return;
      }

      setPhaseLabel('Verifying classroom distance...');
      const res = await submitPhysicalAttendance({
        classId: classItem.id,
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracyMeters: gps.accuracy,
        sampledAtMs: gps.timestamp,
      });

      const confirmation = `Attendance recorded as Present (${res.distanceMeters}m from classroom, limit ${res.permittedRadiusMeters}m).`;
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
          ? `Attendance opens at ${classItem.attendanceOpensAt || classItem.startTime} WAT.`
          : 'The attendance window for this class is closed.'
      );
      return;
    }

    const normalized = normalizeOnlineCode(codeInput);
    if (!isValidOnlineCodeFormat(normalized)) {
      setErrorMsg(
        'Enter the exact 12-character alphanumeric code shared in your WhatsApp group.'
      );
      return;
    }

    setSubmitting(true);
    setPhaseLabel('Verifying 12-character attendance code...');
    try {
      await submitOnlineAttendance({
        classId: classItem.id,
        code: normalized,
      });
      const confirmation =
        'Your attendance has been recorded as Present for this online class.';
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
      description={`${classItem.title} · ${formatLagosDateDisplay(classItem.scheduledDate)} · ${classItem.attendanceOpensAt || classItem.startTime}–${classItem.attendanceClosesAt || classItem.endTime} WAT`}
      size="sm"
      footer={
        successMsg ? (
          <Button variant="primary" onClick={resetAndClose}>
            Done
          </Button>
        ) : (
          <Button
            variant="outline"
            onClick={resetAndClose}
            disabled={submitting}
          >
            Close
          </Button>
        )
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
          <span className="text-[#475569]">
            {isOnline ? 'Online Verification' : 'Physical Classroom'}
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
          <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-xs text-green-900">
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">Present Recorded</p>
                <p className="mt-1 leading-relaxed">{successMsg}</p>
              </div>
            </div>
          </div>
        ) : submitting ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] py-8 px-4 text-center">
            <WebdevMarkLoader size="md" />
            <p className="text-xs font-medium text-[#102A43]">{phaseLabel}</p>
          </div>
        ) : isOnline ? (
          <form onSubmit={handleOnlineCodeSubmit} className="space-y-4">
            {errorMsg ? <AlertBanner tone="error" message={errorMsg} /> : null}

            <div>
              <label
                htmlFor="student-online-attendance-code"
                className="block text-sm font-medium text-[#172033]"
              >
                12-Character Attendance Code
              </label>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Enter the code shared by your instructor on WhatsApp.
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
          <div className="space-y-4">
            {errorMsg ? <AlertBanner tone="error" message={errorMsg} /> : null}

            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-xs space-y-1.5">
              <p className="flex items-center gap-1.5 font-semibold text-[#102A43]">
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
              {classItem.locationAddress ? (
                <p className="text-[#64748B]">{classItem.locationAddress}</p>
              ) : null}
              <p className="text-[#475569] tabular-nums">
                Permitted distance:{' '}
                <span className="font-semibold text-[#102A43]">
                  {permittedRadius} metres
                </span>
                {lastAccuracyMeters !== null
                  ? ` · Last GPS accuracy: ±${lastAccuracyMeters}m`
                  : ''}
              </p>
            </div>

            <Button
              type="button"
              fullWidth
              onClick={() => void handlePhysicalMarkAttendance()}
              disabled={windowInfo.state !== 'open' || !hasCoordinates}
            >
              {errorMsg ? (
                <>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Retry Location Verification</span>
                </>
              ) : (
                <>
                  <Navigation className="h-4 w-4" aria-hidden="true" />
                  <span>Verify Location & Mark Attendance</span>
                </>
              )}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
