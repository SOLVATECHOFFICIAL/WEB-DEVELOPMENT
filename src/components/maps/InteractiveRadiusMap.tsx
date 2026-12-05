import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers } from 'lucide-react';
import { DEFAULT_ATTENDANCE_RADIUS_METERS } from '../../../shared/classSchedule';

interface InteractiveRadiusMapProps {
  latitude: number;
  longitude: number;
  radiusMeters?: number;
  accuracyMeters?: number;
  interactive?: boolean;
  onChangeLocation?: (latitude: number, longitude: number) => void;
  heightClassName?: string;
}

type BaseMapLayer = 'street' | 'satellite';

function createTargetPinIcon(interactive: boolean): L.DivIcon {
  return L.divIcon({
    className: 'webdev-map-target-pin',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    html: `<div style="
      position:relative;
      width:32px;
      height:32px;
      display:flex;
      align-items:center;
      justify-content:center;
      cursor:${interactive ? 'grab' : 'default'};
    ">
      <span style="
        position:absolute;
        inset:2px;
        border-radius:9999px;
        background:rgba(37,99,235,0.22);
        border:2px solid #FFFFFF;
        box-shadow:0 2px 8px rgba(16,42,67,0.35);
      "></span>
      <span style="
        position:relative;
        width:12px;
        height:12px;
        border-radius:9999px;
        background:#2563EB;
        border:2px solid #FFFFFF;
      "></span>
    </div>`,
  });
}

export function InteractiveRadiusMap({
  latitude,
  longitude,
  radiusMeters = DEFAULT_ATTENDANCE_RADIUS_METERS,
  accuracyMeters,
  interactive = false,
  onChangeLocation,
  heightClassName = 'h-56 sm:h-64',
}: InteractiveRadiusMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const streetLayerRef = useRef<L.TileLayer | null>(null);
  const satelliteLayerRef = useRef<L.TileLayer | null>(null);
  const onChangeRef = useRef(onChangeLocation);
  const prevRadiusRef = useRef(radiusMeters);

  const [baseLayer, setBaseLayer] = useState<BaseMapLayer>('street');

  useEffect(() => {
    onChangeRef.current = onChangeLocation;
  }, [onChangeLocation]);

  // Initialize Leaflet map once
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [latitude, longitude],
      zoom: 18,
      maxZoom: 20,
      minZoom: 3,
      zoomControl: true,
      attributionControl: true,
    });

    const streetLayer = L.tileLayer(
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        attribution: '&copy; OpenStreetMap',
        maxNativeZoom: 19,
        maxZoom: 20,
      }
    );

    const satelliteLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: '&copy; Esri',
        maxNativeZoom: 19,
        maxZoom: 20,
      }
    );

    streetLayer.addTo(map);
    L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(map);

    const circle = L.circle([latitude, longitude], {
      radius: radiusMeters,
      color: '#2563EB',
      weight: 2.5,
      fillColor: '#2563EB',
      fillOpacity: 0.18,
      interactive: false,
    }).addTo(map);

    const accuracyCircle = L.circle([latitude, longitude], {
      radius:
        typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters)
          ? Math.max(5, accuracyMeters)
          : 0,
      color: '#D97706',
      weight: 1.5,
      dashArray: '4 4',
      fillColor: '#D97706',
      fillOpacity: 0.05,
      interactive: false,
    });
    if (typeof accuracyMeters === 'number' && accuracyMeters > 0) {
      accuracyCircle.addTo(map);
    }

    const marker = L.marker([latitude, longitude], {
      icon: createTargetPinIcon(interactive),
      draggable: interactive,
    }).addTo(map);

    if (interactive) {
      marker.on('drag', () => {
        const pos = marker.getLatLng();
        circle.setLatLng(pos);
      });
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        circle.setLatLng(pos);
        onChangeRef.current?.(pos.lat, pos.lng);
      });
      map.on('click', (event: L.LeafletMouseEvent) => {
        const { lat, lng } = event.latlng;
        marker.setLatLng([lat, lng]);
        circle.setLatLng([lat, lng]);
        onChangeRef.current?.(lat, lng);
      });
    }

    mapRef.current = map;
    markerRef.current = marker;
    circleRef.current = circle;
    accuracyCircleRef.current = accuracyCircle;
    streetLayerRef.current = streetLayer;
    satelliteLayerRef.current = satelliteLayer;

    // Fit cleanly around the permitted attendance zone after initial layout
    const fitTimer = window.setTimeout(() => {
      if (!mapRef.current || !circleRef.current) return;
      mapRef.current.invalidateSize();
      try {
        mapRef.current.fitBounds(circleRef.current.getBounds(), {
          padding: [36, 36],
          maxZoom: 19,
        });
      } catch {
        mapRef.current.setView([latitude, longitude], 18);
      }
    }, 60);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize();
          })
        : null;
    resizeObserver?.observe(container);

    return () => {
      window.clearTimeout(fitTimer);
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
      accuracyCircleRef.current = null;
      streetLayerRef.current = null;
      satelliteLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive]);

  // Keep pin, circle, radius & accuracy synced without recreating map
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    const circle = circleRef.current;
    const accuracyCircle = accuracyCircleRef.current;
    if (!map || !marker || !circle || !accuracyCircle) return;

    const currentLatLng = marker.getLatLng();
    const coordsMovedExternally =
      Math.abs(currentLatLng.lat - latitude) > 1e-7 ||
      Math.abs(currentLatLng.lng - longitude) > 1e-7;
    const radiusChanged = prevRadiusRef.current !== radiusMeters;
    prevRadiusRef.current = radiusMeters;

    marker.setLatLng([latitude, longitude]);
    circle.setLatLng([latitude, longitude]);
    circle.setRadius(radiusMeters);

    if (typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters) && accuracyMeters > 0) {
      accuracyCircle.setLatLng([latitude, longitude]);
      accuracyCircle.setRadius(accuracyMeters);
      if (!map.hasLayer(accuracyCircle)) {
        accuracyCircle.addTo(map);
      }
    } else if (map.hasLayer(accuracyCircle)) {
      map.removeLayer(accuracyCircle);
    }

    if (coordsMovedExternally || radiusChanged) {
      try {
        map.fitBounds(circle.getBounds(), {
          padding: [36, 36],
          maxZoom: 19,
          animate: true,
        });
      } catch {
        map.panTo([latitude, longitude]);
      }
    }
  }, [latitude, longitude, radiusMeters, accuracyMeters]);

  // Switch between Street and Satellite base map
  useEffect(() => {
    const map = mapRef.current;
    const street = streetLayerRef.current;
    const satellite = satelliteLayerRef.current;
    if (!map || !street || !satellite) return;

    if (baseLayer === 'satellite') {
      if (map.hasLayer(street)) map.removeLayer(street);
      if (!map.hasLayer(satellite)) satellite.addTo(map);
    } else {
      if (map.hasLayer(satellite)) map.removeLayer(satellite);
      if (!map.hasLayer(street)) street.addTo(map);
    }
  }, [baseLayer]);

  return (
    <div className={`relative z-0 w-full overflow-hidden bg-slate-100 ${heightClassName}`}>
      <div ref={containerRef} className="h-full w-full" />

      <div className="pointer-events-none absolute right-2.5 top-2.5 z-[400] flex flex-col items-end gap-1.5">
        <button
          type="button"
          onClick={() =>
            setBaseLayer((prev) => (prev === 'street' ? 'satellite' : 'street'))
          }
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white/95 px-2.5 py-1.5 text-[11px] font-semibold text-[#102A43] shadow-sm backdrop-blur-xs transition-colors hover:bg-[#EFF6FF] cursor-pointer"
        >
          <Layers className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
          <span>{baseLayer === 'street' ? 'Satellite' : 'Street Map'}</span>
        </button>

        <span className="rounded-md bg-[#102A43]/85 px-2 py-0.5 text-[10px] font-semibold text-white shadow-xs tabular-nums">
          {radiusMeters} m circle
        </span>
      </div>
    </div>
  );
}
