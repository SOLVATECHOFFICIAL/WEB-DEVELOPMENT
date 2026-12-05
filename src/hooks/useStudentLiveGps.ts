import { useCallback, useEffect, useState } from 'react';
import {
  MAX_GPS_READING_AGE_MS,
  MAX_STUDENT_GPS_ACCURACY_METERS,
  aggregateGpsSamples,
  calculateDistanceMeters,
  type AggregatedGpsSample,
  type GpsReadingSample,
} from '../../shared/attendance';
import { DEFAULT_ATTENDANCE_RADIUS_METERS } from '../../shared/classSchedule';
import type { ClassRecord } from '../types/programme';
import { getReadableAuthError } from '../utils/firebaseErrors';

export interface ClassZoneStatus {
  hasGps: boolean;
  isAccurate: boolean;
  isInside: boolean;
  distanceMeters: number | null;
  metersOutside: number | null;
  permittedRadius: number;
  accuracyMeters: number | null;
}

interface SharedGpsSnapshot {
  liveGps: AggregatedGpsSample | null;
  previousGps: AggregatedGpsSample | null;
  refreshing: boolean;
  gpsError: string | null;
}

let sharedState: SharedGpsSnapshot = {
  liveGps: null,
  previousGps: null,
  refreshing: false,
  gpsError: null,
};

let activeCapturePromise: Promise<AggregatedGpsSample | null> | null = null;
let autoPermissionChecked = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

function setSharedState(updater: (prev: SharedGpsSnapshot) => SharedGpsSnapshot) {
  sharedState = updater(sharedState);
  notifyListeners();
}

export function formatGeolocationError(err: unknown): Error {
  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'number'
  ) {
    const code = (err as { code: number }).code;
    if (code === 1) {
      return new Error(
        'Location permission denied. Allow precise location in your browser settings.'
      );
    }
    if (code === 2) {
      return new Error(
        'GPS unavailable. Turn on device Location Services and try again.'
      );
    }
    if (code === 3) {
      return new Error(
        'GPS timed out. Move near a window or outdoors and tap Refresh.'
      );
    }
  }
  return err instanceof Error
    ? err
    : new Error('Unable to read GPS location right now.');
}

/**
 * Captures a fresh burst of high-accuracy GPS samples (no coarse IP/cell fallback)
 * and computes an inverse-variance weighted fix.
 */
export function captureStrictStudentGps(
  durationMs = 6500
): Promise<AggregatedGpsSample> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(
        new Error(
          'Location services are unavailable in this browser. Open on a GPS-enabled phone.'
        )
      );
      return;
    }

    const startedAt = Date.now();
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
                'No GPS fix received yet. Turn on Location / GPS and tap Refresh.'
              )
        );
        return;
      }
      resolve(aggregated);
    };

    const recordPosition = (pos: GeolocationPosition) => {
      if (settled) return;
      const accuracy =
        typeof pos.coords.accuracy === 'number' &&
        Number.isFinite(pos.coords.accuracy) &&
        pos.coords.accuracy > 0
          ? pos.coords.accuracy
          : 250;

      samples.push({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy,
        timestamp: Date.now(),
      });

      const elapsed = Date.now() - startedAt;
      const verySharp = samples.filter((s) => s.accuracy <= 20).length;
      const solid = samples.filter((s) => s.accuracy <= 35).length;
      const usable = samples.filter(
        (s) => s.accuracy <= MAX_STUDENT_GPS_ACCURACY_METERS
      ).length;

      if (
        verySharp >= 2 ||
        (verySharp >= 1 && elapsed >= 900) ||
        solid >= 3 ||
        (usable >= 1 && elapsed >= 3000)
      ) {
        finish();
      }
    };

    const timer = window.setTimeout(finish, durationMs);

    navigator.geolocation.getCurrentPosition(
      recordPosition,
      (err) => {
        lastError = err;
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5_000,
        timeout: Math.max(4_000, durationMs - 500),
      }
    );

    watchId = navigator.geolocation.watchPosition(
      recordPosition,
      (err) => {
        lastError = err;
        if (err.code === err.PERMISSION_DENIED) {
          finish();
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: durationMs + 3_000,
      }
    );
  });
}

export function pushSharedGpsReading(sample: AggregatedGpsSample) {
  setSharedState((prev) => ({
    ...prev,
    previousGps: prev.liveGps ?? prev.previousGps,
    liveGps: sample,
    gpsError: null,
  }));
}

export async function refreshSharedStudentGps(
  durationMs = 6500
): Promise<AggregatedGpsSample | null> {
  if (activeCapturePromise) {
    return activeCapturePromise;
  }

  const refreshStartedAt = Date.now();
  setSharedState((prev) => ({
    ...prev,
    refreshing: true,
    gpsError: null,
  }));

  activeCapturePromise = captureStrictStudentGps(durationMs)
    .then((sample) => {
      pushSharedGpsReading(sample);
      return sample;
    })
    .catch((err) => {
      const currentLive = sharedState.liveGps;
      // If background watchPosition already pushed a newer fix during capture, keep it instead of showing a timeout error.
      if (currentLive && currentLive.timestamp >= refreshStartedAt) {
        return currentLive;
      }
      setSharedState((prev) => ({
        ...prev,
        gpsError: getReadableAuthError(err),
      }));
      return null;
    })
    .finally(() => {
      activeCapturePromise = null;
      setSharedState((prev) => ({
        ...prev,
        refreshing: false,
      }));
    });

  return activeCapturePromise;
}

export async function ensureFreshStudentGps(): Promise<AggregatedGpsSample | null> {
  const existing = sharedState.liveGps;
  if (
    existing &&
    Date.now() - existing.timestamp <= Math.max(8_000, MAX_GPS_READING_AGE_MS - 6_000) &&
    existing.accuracy <= MAX_STUDENT_GPS_ACCURACY_METERS
  ) {
    return existing;
  }
  return refreshSharedStudentGps(2600);
}

export function getClassZoneStatus(
  cls: Pick<ClassRecord, 'latitude' | 'longitude' | 'attendanceRadiusMeters'>,
  gps: AggregatedGpsSample | null
): ClassZoneStatus {
  const permittedRadius =
    cls.attendanceRadiusMeters || DEFAULT_ATTENDANCE_RADIUS_METERS;
  if (
    typeof cls.latitude !== 'number' ||
    typeof cls.longitude !== 'number' ||
    !gps
  ) {
    return {
      hasGps: Boolean(gps),
      isAccurate: false,
      isInside: false,
      distanceMeters: null,
      metersOutside: null,
      permittedRadius,
      accuracyMeters: gps ? gps.accuracy : null,
    };
  }

  const distanceMeters = Math.round(
    calculateDistanceMeters(
      cls.latitude,
      cls.longitude,
      gps.latitude,
      gps.longitude
    )
  );
  const isAccurate = gps.accuracy <= MAX_STUDENT_GPS_ACCURACY_METERS;
  const isInside = isAccurate && distanceMeters <= permittedRadius;
  const metersOutside = Math.max(0, distanceMeters - permittedRadius);

  return {
    hasGps: true,
    isAccurate,
    isInside,
    distanceMeters,
    metersOutside,
    permittedRadius,
    accuracyMeters: gps.accuracy,
  };
}

export function useStudentLiveGps(autoSeedIfGranted = false) {
  const [snapshot, setSnapshot] = useState<SharedGpsSnapshot>(sharedState);

  useEffect(() => {
    const sync = () => setSnapshot(sharedState);
    listeners.add(sync);
    sync();

    if (
      autoSeedIfGranted &&
      !autoPermissionChecked &&
      !sharedState.liveGps &&
      typeof navigator !== 'undefined' &&
      navigator.permissions?.query
    ) {
      autoPermissionChecked = true;
      void navigator.permissions
        .query({ name: 'geolocation' })
        .then((perm) => {
          if (perm.state === 'granted' && !sharedState.liveGps) {
            void refreshSharedStudentGps(2400);
          }
        })
        .catch(() => undefined);
    }

    return () => {
      listeners.delete(sync);
    };
  }, [autoSeedIfGranted]);

  const refresh = useCallback(() => refreshSharedStudentGps(2800), []);

  return {
    ...snapshot,
    refresh,
  };
}
