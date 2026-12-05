import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Crosshair,
  LocateFixed,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { DEFAULT_ATTENDANCE_RADIUS_METERS } from '../../../shared/classSchedule';
import { AlertBanner, Button, Modal, StatusBadge, WebdevMarkLoader } from '../ui';
import { InteractiveRadiusMap } from './InteractiveRadiusMap';

export interface ConfirmedClassroomCoordinates {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  confirmedAt: string;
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
  radiusMeters?: number;
  onConfirmLocation: (coords: ConfirmedClassroomCoordinates) => void;
  title?: string;
  description?: string;
}

const SAMPLE_DURATION_MS = 4000;
const HIGH_PRECISION_THRESHOLD_METERS = 25;
const SUFFICIENT_ACCURACY_METERS = 50;
// Fallback map center (Nigeria) when no saved pin or GPS fix exists yet
const FALLBACK_LAT = 9.0765;
const FALLBACK_LNG = 7.3986;

function mapGeolocationError(error: GeolocationPositionError): string {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return 'Location permission was denied. Enable GPS/location access in browser settings or drag the map pin manually.';
    case error.POSITION_UNAVAILABLE:
      return 'Your device could not determine a GPS position right now. Move near a window or tap the map to set your pin.';
    case error.TIMEOUT:
      return 'GPS sampling timed out. Tap "Use My Current GPS" to retry, or drag the pin directly onto your spot.';
    default:
      return 'Unable to read device GPS right now. You can still place the pin directly on the map.';
  }
}

export function PhysicalLocationPicker({
  savedCoordinates,
  radiusMeters = DEFAULT_ATTENDANCE_RADIUS_METERS,
  onConfirmLocation,
  title = 'Classroom GPS Pin & Radius',
  description = 'Set the exact standing spot where students must enter within the permitted radius circle.',
}: PhysicalLocationPickerProps) {
  const hasSavedCoords =
    typeof savedCoordinates?.latitude === 'number' &&
    Number.isFinite(savedCoordinates.latitude) &&
    typeof savedCoordinates?.longitude === 'number' &&
    Number.isFinite(savedCoordinates.longitude);

  const [modalOpen, setModalOpen] = useState(false);
  const [sampling, setSampling] = useState(false);
  const [samplingProgress, setSamplingProgress] = useState(0);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [justConfirmed, setJustConfirmed] = useState(false);

  const [draftLat, setDraftLat] = useState<number>(
    hasSavedCoords ? savedCoordinates!.latitude! : FALLBACK_LAT
  );
  const [draftLng, setDraftLng] = useState<number>(
    hasSavedCoords ? savedCoordinates!.longitude! : FALLBACK_LNG
  );
  const [draftHasPin, setDraftHasPin] = useState<boolean>(hasSavedCoords);
  const [draftAccuracy, setDraftAccuracy] = useState<number | undefined>(
    savedCoordinates?.accuracyMeters
  );
  const [sampleCount, setSampleCount] = useState<number>(0);
  const [manualAdjusted, setManualAdjusted] = useState<boolean>(false);

  const watchIdRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const cleanupWatchers = useCallback(() => {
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
  }, []);

  useEffect(() => {
    return () => {
      cleanupWatchers();
    };
  }, [cleanupWatchers]);

  const startLocationPinning = useCallback(() => {
    setGeoError(null);
    setSampleCount(0);

    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setGeoError(
        'Location services are not available in this browser. Tap or drag the map pin manually to mark your spot.'
      );
      return;
    }

    cleanupWatchers();
    setSampling(true);
    setSamplingProgress(6);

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
      setSamplingProgress(Math.max(6, pct));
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
            : 'No GPS readings received within 4 seconds. Move toward an open area or tap the map pin directly.'
        );
        return;
      }

      // Filter high-precision fixes when available, otherwise pick the sharpest single fix
      const highPrecision = readings.filter(
        (r) => r.accuracy <= HIGH_PRECISION_THRESHOLD_METERS
      );

      let chosenLat: number;
      let chosenLng: number;
      let chosenAccuracy: number;

      if (highPrecision.length >= 2) {
        // Inverse-variance weighted centroid of top accurate GPS fixes
        let weightSum = 0;
        let latSum = 0;
        let lngSum = 0;
        let minAcc = Infinity;
        for (const r of highPrecision) {
          const safeAcc = Math.max(3, r.accuracy);
          const weight = 1 / (safeAcc * safeAcc);
          weightSum += weight;
          latSum += r.latitude * weight;
          lngSum += r.longitude * weight;
          if (r.accuracy < minAcc) minAcc = r.accuracy;
        }
        chosenLat = latSum / weightSum;
        chosenLng = lngSum / weightSum;
        chosenAccuracy = Math.round(minAcc);
      } else {
        const best = readings.reduce((prev, curr) =>
          curr.accuracy < prev.accuracy ? curr : prev
        );
        chosenLat = best.latitude;
        chosenLng = best.longitude;
        chosenAccuracy = Math.round(best.accuracy);
      }

      setDraftLat(chosenLat);
      setDraftLng(chosenLng);
      setDraftHasPin(true);
      setDraftAccuracy(chosenAccuracy);
      setSampleCount(readings.length);
      setManualAdjusted(false);
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const accuracy =
          typeof position.coords.accuracy === 'number' &&
          Number.isFinite(position.coords.accuracy)
            ? position.coords.accuracy
            : 100;
        readings.push({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy,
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
  }, [cleanupWatchers]);

  const openPickerModal = () => {
    setGeoError(null);
    setManualAdjusted(false);
    setSampleCount(0);

    if (hasSavedCoords) {
      setDraftLat(savedCoordinates!.latitude!);
      setDraftLng(savedCoordinates!.longitude!);
      setDraftHasPin(true);
      setDraftAccuracy(savedCoordinates?.accuracyMeters);
      setModalOpen(true);
    } else {
      setDraftLat(FALLBACK_LAT);
      setDraftLng(FALLBACK_LNG);
      setDraftHasPin(false);
      setDraftAccuracy(undefined);
      setModalOpen(true);
      // Immediately start sampling GPS so the pin locks onto where the teacher stands
      window.setTimeout(() => {
        startLocationPinning();
      }, 120);
    }
  };

  const closePickerModal = () => {
    cleanupWatchers();
    setSampling(false);
    setModalOpen(false);
  };

  const handleConfirmPin = () => {
    if (!draftHasPin) return;
    onConfirmLocation({
      latitude: draftLat,
      longitude: draftLng,
      accuracyMeters:
        manualAdjusted || typeof draftAccuracy !== 'number'
          ? 5
          : Math.round(draftAccuracy),
      confirmedAt: new Date().toISOString(),
    });
    setJustConfirmed(true);
    closePickerModal();
  };

  const accuracyInsufficient =
    !manualAdjusted &&
    typeof draftAccuracy === 'number' &&
    draftAccuracy > SUFFICIENT_ACCURACY_METERS;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#102A43]">{title}</p>
            <StatusBadge
              label={hasSavedCoords ? 'Pinned' : 'Not Pinned'}
              tone={hasSavedCoords ? 'success' : 'warning'}
            />
          </div>
          <p className="text-xs leading-relaxed text-[#64748B]">
            {hasSavedCoords
              ? `${savedCoordinates!.latitude!.toFixed(6)}, ${savedCoordinates!.longitude!.toFixed(6)} · ${radiusMeters} m check-in circle`
              : description}
          </p>
        </div>

        <Button
          type="button"
          variant={hasSavedCoords ? 'outline' : 'primary'}
          size="sm"
          onClick={openPickerModal}
          className="shrink-0"
        >
          <Crosshair className="h-4 w-4" aria-hidden="true" />
          <span>{hasSavedCoords ? 'Adjust Pin on Map' : 'Pin Location'}</span>
        </Button>
      </div>

      {justConfirmed ? (
        <AlertBanner
          tone="success"
          message={`Exact center pin & ${radiusMeters} m radius confirmed. Save this form to apply it.`}
        />
      ) : null}

      <Modal
        open={modalOpen}
        onClose={closePickerModal}
        title="Pin Exact Classroom Location"
        description={`Your pin is the exact center point. Students must be inside the ${radiusMeters} m blue circle around it to submit attendance.`}
        size="lg"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
              {draftHasPin
                ? `${draftLat.toFixed(6)}, ${draftLng.toFixed(6)} (${radiusMeters} m radius)`
                : 'Capture GPS or tap the map to place pin'}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={closePickerModal}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={handleConfirmPin}
                disabled={!draftHasPin || sampling}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Confirm Pin Location</span>
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#1E3A8A]">
              <LocateFixed className="h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
              <span>
                {manualAdjusted
                  ? 'Manual pin placed — drag or tap map to adjust exact spot.'
                  : sampleCount > 0
                    ? `GPS locked from ${sampleCount} reading${sampleCount === 1 ? '' : 's'}. Drag pin if needed.`
                    : 'Tap "Use My Current GPS" or click/drag directly on the map.'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {!manualAdjusted && typeof draftAccuracy === 'number' ? (
                <StatusBadge
                  label={`GPS ±${Math.round(draftAccuracy)} m`}
                  tone={accuracyInsufficient ? 'warning' : 'success'}
                />
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={startLocationPinning}
                disabled={sampling}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${sampling ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{sampling ? 'Measuring...' : 'Use My Current GPS'}</span>
              </Button>
            </div>
          </div>

          {sampling ? (
            <div
              className="flex items-center gap-3 rounded-xl border border-[#DBEAFE] bg-white px-4 py-3"
              role="status"
              aria-live="polite"
            >
              <WebdevMarkLoader size="sm" progress={samplingProgress} />
              <div className="text-xs">
                <p className="font-semibold text-[#102A43]">
                  Sampling high-accuracy GPS position...
                </p>
                <p className="text-[#64748B]">
                  Hold steady for ~4 seconds to center the {radiusMeters} m circle accurately.
                </p>
              </div>
            </div>
          ) : null}

          {geoError ? <AlertBanner tone="warning" message={geoError} /> : null}

          {accuracyInsufficient ? (
            <AlertBanner
              tone="warning"
              message={`GPS accuracy is ±${Math.round(draftAccuracy!)} m (above ${SUFFICIENT_ACCURACY_METERS} m). Switch to Satellite view and drag the center pin onto your exact building/room if needed.`}
            />
          ) : null}

          <div className="overflow-hidden rounded-xl border border-[#CBD5E1]">
            <InteractiveRadiusMap
              latitude={draftLat}
              longitude={draftLng}
              radiusMeters={radiusMeters}
              accuracyMeters={manualAdjusted ? undefined : draftAccuracy}
              interactive
              onChangeLocation={(lat, lng) => {
                setDraftLat(lat);
                setDraftLng(lng);
                setDraftHasPin(true);
                setManualAdjusted(true);
              }}
              heightClassName="h-64 sm:h-72"
            />
          </div>

          <p className="text-[11px] leading-relaxed text-[#64748B]">
            Tip: Switch to <strong>Satellite</strong> in the top-right corner of the map to see rooftops and courtyards, then tap or drag the blue pin onto your exact spot.
          </p>
        </div>
      </Modal>
    </div>
  );
}
