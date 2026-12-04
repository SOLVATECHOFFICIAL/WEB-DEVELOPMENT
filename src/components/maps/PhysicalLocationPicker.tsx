import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  LocateFixed,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { AlertBanner, Button, StatusBadge, WebdevMarkLoader } from '../ui';
import { OpenStreetMapPreview } from './OpenStreetMapPreview';

export interface ConfirmedClassroomCoordinates {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  confirmedAt: string;
}

interface CandidateReading {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  sampleCount: number;
}

interface PhysicalLocationPickerProps {
  savedCoordinates: {
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
    confirmedAt?: string;
    name?: string;
    address?: string;
  } | null;
  onConfirmLocation: (coords: ConfirmedClassroomCoordinates) => void;
  title?: string;
  description?: string;
}

const SAMPLE_DURATION_MS = 3000;
const SUFFICIENT_ACCURACY_METERS = 65;

function mapGeolocationError(error: GeolocationPositionError): string {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return 'Location permission was denied. Enable location access in your browser settings and try again.';
    case error.POSITION_UNAVAILABLE:
      return 'Your device could not determine a GPS position right now. Move near a window or open area and retry.';
    case error.TIMEOUT:
      return 'Location reading timed out before a reliable fix was received. Tap Retry to try again.';
    default:
      return 'Unable to access device location right now.';
  }
}

export function PhysicalLocationPicker({
  savedCoordinates,
  onConfirmLocation,
  title = 'Classroom Map Coordinates',
  description = 'Tap "Pin My Location" inside or right outside the classroom to capture GPS coordinates.',
}: PhysicalLocationPickerProps) {
  const [sampling, setSampling] = useState(false);
  const [samplingProgress, setSamplingProgress] = useState(0);
  const [candidate, setCandidate] = useState<CandidateReading | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [justConfirmed, setJustConfirmed] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const cleanupWatchers = () => {
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupWatchers();
    };
  }, []);

  const startLocationPinning = () => {
    setGeoError(null);
    setJustConfirmed(false);
    setCandidate(null);

    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setGeoError(
        'Location services are not supported by this browser. Try opening this page on a mobile device or modern browser.'
      );
      return;
    }

    cleanupWatchers();
    setSampling(true);
    setSamplingProgress(5);

    const readings: Array<{
      latitude: number;
      longitude: number;
      accuracy: number;
    }> = [];
    let lastGeoError: GeolocationPositionError | null = null;
    const startedAt = performance.now();

    const updateProgress = (now: number) => {
      const elapsed = now - startedAt;
      const pct = Math.min(98, Math.round((elapsed / SAMPLE_DURATION_MS) * 100));
      setSamplingProgress(Math.max(5, pct));
      if (elapsed < SAMPLE_DURATION_MS) {
        rafRef.current = window.requestAnimationFrame(updateProgress);
      }
    };
    rafRef.current = window.requestAnimationFrame(updateProgress);

    const finalizeSampling = () => {
      cleanupWatchers();
      setSampling(false);
      setSamplingProgress(100);

      if (readings.length === 0) {
        setGeoError(
          lastGeoError
            ? mapGeolocationError(lastGeoError)
            : 'No GPS readings were received within 3 seconds. Move toward an open area and try again.'
        );
        return;
      }

      // Select the reading with the lowest accuracy radius (most accurate)
      const best = readings.reduce((prev, curr) =>
        curr.accuracy < prev.accuracy ? curr : prev
      );

      setCandidate({
        latitude: best.latitude,
        longitude: best.longitude,
        accuracyMeters: Math.round(best.accuracy),
        sampleCount: readings.length,
      });
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        readings.push({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy:
            typeof position.coords.accuracy === 'number' &&
            Number.isFinite(position.coords.accuracy)
              ? position.coords.accuracy
              : 100,
        });
      },
      (err) => {
        lastGeoError = err;
        if (err.code === err.PERMISSION_DENIED) {
          finalizeSampling();
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 8000,
      }
    );

    timerRef.current = window.setTimeout(finalizeSampling, SAMPLE_DURATION_MS);
  };

  const handleConfirmCandidate = () => {
    if (!candidate) return;
    onConfirmLocation({
      latitude: candidate.latitude,
      longitude: candidate.longitude,
      accuracyMeters: candidate.accuracyMeters,
      confirmedAt: new Date().toISOString(),
    });
    setCandidate(null);
    setJustConfirmed(true);
  };

  const hasSavedCoords =
    typeof savedCoordinates?.latitude === 'number' &&
    typeof savedCoordinates?.longitude === 'number';

  const accuracyInsufficient =
    candidate !== null && candidate.accuracyMeters > SUFFICIENT_ACCURACY_METERS;

  return (
    <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-[#102A43]">{title}</p>
          <p className="text-xs leading-relaxed text-[#64748B]">
            {description}
          </p>
        </div>

        <Button
          type="button"
          variant={hasSavedCoords ? 'outline' : 'primary'}
          size="sm"
          onClick={startLocationPinning}
          disabled={sampling}
          className="shrink-0"
        >
          <LocateFixed className="h-4 w-4" aria-hidden="true" />
          <span>{sampling ? 'Pinning...' : 'Pin My Location'}</span>
        </Button>
      </div>

      {sampling ? (
        <div
          className="flex flex-col items-center justify-center rounded-xl border border-[#DBEAFE] bg-white px-4 py-5 text-center"
          role="status"
          aria-live="polite"
        >
          <WebdevMarkLoader size="md" progress={samplingProgress} />
          <p className="mt-2.5 text-xs font-semibold text-[#102A43]">
            Measuring high-accuracy classroom GPS location...
          </p>
          <p className="mt-0.5 text-[11px] text-[#64748B]">
            Sampling readings for ~3 seconds to pick the most accurate fix.
          </p>
        </div>
      ) : null}

      {geoError ? (
        <div className="space-y-2">
          <AlertBanner tone="error" message={geoError} />
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={startLocationPinning}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry Pinning</span>
            </Button>
          </div>
        </div>
      ) : null}

      {candidate ? (
        <div className="space-y-3 rounded-xl border border-[#2563EB]/30 bg-white p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[#102A43]">
                New Location Sample Ready
              </span>
            </div>
            <StatusBadge
              label={`Est. Accuracy ±${candidate.accuracyMeters} m`}
              tone={accuracyInsufficient ? 'warning' : 'success'}
            />
          </div>

          {accuracyInsufficient ? (
            <AlertBanner
              tone="warning"
              message={`GPS accuracy is currently ±${candidate.accuracyMeters} m (over ${SUFFICIENT_ACCURACY_METERS} m). For reliable classroom check-ins, retry outdoors or closer to a window, or confirm only if this matches the map pin below.`}
            />
          ) : (
            <p className="text-xs text-[#64748B]">
              Best of {candidate.sampleCount} reading{candidate.sampleCount === 1 ? '' : 's'} selected. Preview the pin on OpenStreetMap before confirming. Your previous saved location remains unchanged until you confirm.
            </p>
          )}

          <OpenStreetMapPreview
            latitude={candidate.latitude}
            longitude={candidate.longitude}
            label="Candidate Classroom Pin"
            accuracyMeters={candidate.accuracyMeters}
            heightClassName="h-44 sm:h-52"
          />

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCandidate(null)}
            >
              Discard
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={startLocationPinning}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={handleConfirmCandidate}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Confirm Location</span>
            </Button>
          </div>
        </div>
      ) : null}

      {justConfirmed ? (
        <AlertBanner
          tone="success"
          message="Classroom coordinates confirmed. Save this form to store them for attendance checks and future physical classes."
        />
      ) : null}

      {hasSavedCoords ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#172033]">
              {candidate ? 'Current Saved Classroom Location (Unchanged Until Confirmed)' : 'Confirmed Classroom Location'}
            </span>
            <StatusBadge label="Saved Pin" tone="info" withIcon={false} />
          </div>
          <OpenStreetMapPreview
            latitude={savedCoordinates!.latitude!}
            longitude={savedCoordinates!.longitude!}
            label={savedCoordinates?.name || 'Saved Classroom Venue'}
            address={savedCoordinates?.address}
            accuracyMeters={savedCoordinates?.accuracyMeters}
            heightClassName="h-40 sm:h-48"
          />
        </div>
      ) : !candidate && !sampling ? (
        <p className="text-xs text-[#64748B]">
          No classroom coordinates pinned yet. GPS readings can vary indoors—confirm the pin on the map before saving.
        </p>
      ) : null}
    </div>
  );
}
