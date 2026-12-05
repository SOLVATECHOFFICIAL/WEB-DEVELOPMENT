import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Crosshair,
  LocateFixed,
  MapPin,
  RefreshCw,
  Search,
} from 'lucide-react';
import { DEFAULT_ATTENDANCE_RADIUS_METERS } from '../../../shared/classSchedule';
import { AlertBanner, Button, Modal, StatusBadge, WebdevMarkLoader } from '../ui';
import {
  InteractiveRadiusMap,
  type MapSecondaryPoint,
} from './InteractiveRadiusMap';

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

interface PlaceSearchResult {
  placeId: string;
  displayName: string;
  latitude: number;
  longitude: number;
}

const SAMPLE_DURATION_MS = 4000;
const HIGH_PRECISION_THRESHOLD_METERS = 25;
const SUFFICIENT_ACCURACY_METERS = 50;
const FALLBACK_LAT = 9.0765;
const FALLBACK_LNG = 7.3986;

function parseCoordinatesOrMapsUrl(
  rawInput: string
): { latitude: number; longitude: number } | null {
  const input = rawInput.trim();
  if (!input) return null;

  // Match @lat,lng (Google Maps share URL), q=lat,lng, query=lat,lng, or !3dlat!4dlng
  const urlPatterns = [
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|query|ll|center)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/i,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  ];
  for (const pattern of urlPatterns) {
    const match = input.match(pattern);
    if (match) {
      const lat = Number(match[1]);
      const lng = Number(match[2]);
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        return { latitude: lat, longitude: lng };
      }
    }
  }

  // Direct "lat, lng" or "lat lng"
  const pairMatch = input.match(
    /^(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)$/
  );
  if (pairMatch) {
    const lat = Number(pairMatch[1]);
    const lng = Number(pairMatch[2]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      return { latitude: lat, longitude: lng };
    }
  }

  return null;
}

function mapGeolocationError(error: GeolocationPositionError): string {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return 'Location permission was blocked. Allow location access in your browser settings, search for your venue above, or drag the map pin manually.';
    case error.POSITION_UNAVAILABLE:
      return 'Your device could not determine a GPS fix here. Search your venue or move near a window and retry.';
    case error.TIMEOUT:
      return 'GPS measurement timed out. Tap "Measure My GPS" again, search your venue, or place the pin manually.';
    default:
      return 'Unable to measure device GPS right now. You can search a venue or tap the map directly.';
  }
}

export function PhysicalLocationPicker({
  savedCoordinates,
  radiusMeters = DEFAULT_ATTENDANCE_RADIUS_METERS,
  onConfirmLocation,
  title = 'Classroom Location Pin & Radius',
  description = 'Set the exact center spot where students must enter within the permitted radius circle.',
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
  const [measuredGpsPoint, setMeasuredGpsPoint] =
    useState<MapSecondaryPoint | null>(null);
  const [sampleCount, setSampleCount] = useState<number>(0);
  const [manualAdjusted, setManualAdjusted] = useState<boolean>(false);

  // Venue search or pasted coordinates / Maps link
  const [searchInput, setSearchInput] = useState('');
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);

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
    setSearchMessage(null);
    setSampleCount(0);

    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setGeoError(
        'Location services are not available in this browser. Search your venue or tap the map manually.'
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
            : 'No GPS readings received within 4 seconds. Move near a window, search your venue above, or tap the map directly.'
        );
        return;
      }

      const highPrecision = readings.filter(
        (r) => r.accuracy <= HIGH_PRECISION_THRESHOLD_METERS
      );

      let chosenLat: number;
      let chosenLng: number;
      let chosenAccuracy: number;

      if (highPrecision.length >= 2) {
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
      setMeasuredGpsPoint({
        latitude: chosenLat,
        longitude: chosenLng,
        accuracyMeters: chosenAccuracy,
        label: 'Your GPS position',
      });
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

  const handlePlaceOrCoordinateLookup = async () => {
    const query = searchInput.trim();
    if (!query) return;
    setSearchMessage(null);
    setSearchResults([]);

    // Fast path: direct coordinates or Google Maps share URL
    const parsedCoords = parseCoordinatesOrMapsUrl(query);
    if (parsedCoords) {
      setDraftLat(parsedCoords.latitude);
      setDraftLng(parsedCoords.longitude);
      setDraftHasPin(true);
      setManualAdjusted(true);
      setSearchMessage(
        `Jumped to ${parsedCoords.latitude.toFixed(6)}, ${parsedCoords.longitude.toFixed(6)}. Fine-tune in Satellite view if needed.`
      );
      return;
    }

    setSearchingPlace(true);
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(
          query
        )}`
      );
      if (!response.ok) {
        throw new Error('Address lookup service is temporarily unavailable.');
      }
      const rows = (await response.json()) as Array<{
        place_id?: number;
        display_name?: string;
        lat?: string;
        lon?: string;
      }>;

      const normalized: PlaceSearchResult[] = rows
        .map((row, idx) => ({
          placeId: String(row.place_id ?? idx),
          displayName: row.display_name || 'Selected location',
          latitude: Number(row.lat),
          longitude: Number(row.lon),
        }))
        .filter(
          (item) =>
            Number.isFinite(item.latitude) && Number.isFinite(item.longitude)
        );

      if (normalized.length === 0) {
        setSearchMessage(
          'No matching campus or address found. Try pasting exact coordinates (e.g. 6.5179, 3.3892) or a Google Maps link.'
        );
      } else if (normalized.length === 1) {
        setDraftLat(normalized[0].latitude);
        setDraftLng(normalized[0].longitude);
        setDraftHasPin(true);
        setManualAdjusted(true);
        setSearchMessage(`Centered on ${normalized[0].displayName}`);
      } else {
        setSearchResults(normalized);
      }
    } catch {
      setSearchMessage(
        'Could not search right now. Paste exact coordinates or drag the map pin onto your building.'
      );
    } finally {
      setSearchingPlace(false);
    }
  };

  const openPickerModal = () => {
    setGeoError(null);
    setSearchMessage(null);
    setSearchResults([]);
    setManualAdjusted(false);
    setSampleCount(0);
    setMeasuredGpsPoint(null);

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

  // Only show secondary measured point line when the teacher manually moved the pin away from their GPS spot
  const showOffsetLine =
    manualAdjusted &&
    measuredGpsPoint !== null &&
    (Math.abs(measuredGpsPoint.latitude - draftLat) > 1e-6 ||
      Math.abs(measuredGpsPoint.longitude - draftLng) > 1e-6);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
            <p className="text-sm font-bold text-[#102A43]">{title}</p>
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
          message={`Center point and ${radiusMeters} m attendance circle confirmed. Save to apply.`}
        />
      ) : null}

      <Modal
        open={modalOpen}
        onClose={closePickerModal}
        title="Pin Exact Classroom Location"
        description={`Students must enter inside the ${radiusMeters} m blue circle around your pin to mark attendance.`}
        size="lg"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-medium text-[#64748B] tabular-nums">
              {draftHasPin
                ? `${draftLat.toFixed(6)}, ${draftLng.toFixed(6)} (${radiusMeters} m radius)`
                : 'Measure GPS, search a venue, or tap the map'}
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={closePickerModal}>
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
          {/* Search campus/address OR paste Google Maps link / coordinates */}
          <div className="space-y-1.5">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handlePlaceOrCoordinateLookup();
                    }
                  }}
                  placeholder="Search campus/building or paste Google Maps link or coordinates..."
                  className="block w-full min-h-[40px] rounded-lg border border-[#E2E8F0] bg-white pl-9 pr-3 py-2 text-xs text-[#172033] placeholder:text-[#64748B]/80 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handlePlaceOrCoordinateLookup()}
                loading={searchingPlace}
                className="shrink-0"
              >
                Find on Map
              </Button>
            </div>

            {searchResults.length > 0 ? (
              <div className="max-h-32 overflow-y-auto rounded-lg border border-[#CBD5E1] bg-white divide-y divide-[#E2E8F0]">
                {searchResults.map((place) => (
                  <button
                    key={place.placeId}
                    type="button"
                    onClick={() => {
                      setDraftLat(place.latitude);
                      setDraftLng(place.longitude);
                      setDraftHasPin(true);
                      setManualAdjusted(true);
                      setSearchResults([]);
                      setSearchMessage(`Centered on ${place.displayName}`);
                    }}
                    className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs text-[#172033] hover:bg-[#EFF6FF] cursor-pointer"
                  >
                    <MapPin
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]"
                      aria-hidden="true"
                    />
                    <span className="line-clamp-2">{place.displayName}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {searchMessage ? (
              <p className="text-[11px] font-medium text-[#1D4ED8]">{searchMessage}</p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] px-3.5 py-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#1E3A8A]">
              <LocateFixed className="h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
              <span>
                {manualAdjusted
                  ? 'Pin placed — drag or tap map to adjust exact spot.'
                  : sampleCount > 0
                    ? `Measured from ${sampleCount} GPS reading${sampleCount === 1 ? '' : 's'}.`
                    : 'Tap "Measure My GPS" or click/drag the pin directly.'}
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
                <span>{sampling ? 'Measuring...' : 'Measure My GPS'}</span>
              </Button>
            </div>
          </div>

          {sampling ? (
            <div
              className="flex items-center gap-3 rounded-xl border border-[#DBEAFE] bg-white px-4 py-2.5"
              role="status"
              aria-live="polite"
            >
              <WebdevMarkLoader size="sm" progress={samplingProgress} />
              <div className="text-xs">
                <p className="font-semibold text-[#102A43]">
                  Measuring real GPS coordinates...
                </p>
                <p className="text-[#64748B]">
                  Hold steady to center your {radiusMeters} m circle cleanly.
                </p>
              </div>
            </div>
          ) : null}

          {geoError ? <AlertBanner tone="warning" message={geoError} /> : null}

          {accuracyInsufficient ? (
            <AlertBanner
              tone="warning"
              message={`GPS spread is ±${Math.round(draftAccuracy!)} m. Switch to Satellite and drag the blue pin directly onto your room or courtyard spot.`}
            />
          ) : null}

          <div className="overflow-hidden rounded-xl border border-[#CBD5E1]">
            <InteractiveRadiusMap
              latitude={draftLat}
              longitude={draftLng}
              radiusMeters={radiusMeters}
              accuracyMeters={manualAdjusted ? undefined : draftAccuracy}
              secondaryPoint={showOffsetLine ? measuredGpsPoint : null}
              showRadiusLine
              interactive
              onChangeLocation={(lat, lng) => {
                setDraftLat(lat);
                setDraftLng(lng);
                setDraftHasPin(true);
                setManualAdjusted(true);
              }}
              heightClassName="h-52 sm:h-60"
            />
          </div>

          <p className="text-[11px] leading-relaxed text-[#64748B]">
            Switch to <strong>Satellite</strong> in the top-right corner of the map to clearly see buildings and walkways, then drag the pin to the exact door or spot.
          </p>
        </div>
      </Modal>
    </div>
  );
}
