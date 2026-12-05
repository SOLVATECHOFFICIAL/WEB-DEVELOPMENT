import { ExternalLink, MapPin, Navigation } from 'lucide-react';
import {
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  buildGoogleMapsDirectionsUrl,
  buildOpenStreetMapViewUrl,
} from '../../../shared/classSchedule';
import { InteractiveRadiusMap } from './InteractiveRadiusMap';

interface OpenStreetMapPreviewProps {
  latitude: number;
  longitude: number;
  radiusMeters?: number;
  label?: string;
  address?: string;
  accuracyMeters?: number;
  heightClassName?: string;
  showGoToClassroom?: boolean;
}

export function OpenStreetMapPreview({
  latitude,
  longitude,
  radiusMeters = DEFAULT_ATTENDANCE_RADIUS_METERS,
  label,
  address,
  accuracyMeters,
  heightClassName = 'h-48 sm:h-56',
  showGoToClassroom = false,
}: OpenStreetMapPreviewProps) {
  const osmUrl = buildOpenStreetMapViewUrl(latitude, longitude);
  const googleMapsUrl = buildGoogleMapsDirectionsUrl(latitude, longitude);

  return (
    <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
      <InteractiveRadiusMap
        latitude={latitude}
        longitude={longitude}
        radiusMeters={radiusMeters}
        accuracyMeters={accuracyMeters}
        interactive={false}
        heightClassName={heightClassName}
      />

      <div className="flex flex-col gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-0.5">
          {label ? (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </p>
          ) : null}
          {address ? (
            <p className="text-xs text-[#64748B]">{address}</p>
          ) : null}
          <p className="text-[11px] font-medium text-[#1D4ED8] tabular-nums">
            Check-in zone: {radiusMeters} m circle around center pin
          </p>
          <p className="font-mono text-[11px] text-[#64748B] tabular-nums">
            {latitude.toFixed(6)}, {longitude.toFixed(6)}
            {typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters)
              ? ` · Est. accuracy ±${Math.round(accuracyMeters)} m`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href={osmUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#172033] transition-colors hover:bg-[#F1F5F9]"
          >
            <span>Open Map</span>
            <ExternalLink className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
          </a>

          {showGoToClassroom ? (
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-[#1D4ED8]"
            >
              <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Go to Classroom</span>
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}
