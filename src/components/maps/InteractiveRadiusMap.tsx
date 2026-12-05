import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers } from 'lucide-react';
import {
  MAX_STUDENT_GPS_ACCURACY_METERS,
  calculateDistanceMeters,
} from '../../../shared/attendance';
import { DEFAULT_ATTENDANCE_RADIUS_METERS } from '../../../shared/classSchedule';

export interface MapSecondaryPoint {
  latitude: number;
  longitude: number;
  label?: string;
  accuracyMeters?: number;
}

interface InteractiveRadiusMapProps {
  latitude: number;
  longitude: number;
  radiusMeters?: number;
  accuracyMeters?: number;
  secondaryPoint?: MapSecondaryPoint | null;
  showRadiusLine?: boolean;
  interactive?: boolean;
  defaultBaseLayer?: BaseMapLayer;
  circleTone?: 'blue' | 'green';
  onChangeLocation?: (latitude: number, longitude: number) => void;
  heightClassName?: string;
}

type BaseMapLayer = 'street' | 'satellite';

function computeEastRadiusEndpoint(
  lat: number,
  lng: number,
  radiusMeters: number
): [number, number] {
  const cosLat = Math.max(0.05, Math.abs(Math.cos((lat * Math.PI) / 180)));
  const deltaLng = radiusMeters / (111_320 * cosLat);
  return [lat, lng + deltaLng];
}

function createTargetPinIcon(
  interactive: boolean,
  tone: 'blue' | 'green' = 'blue'
): L.DivIcon {
  const main = tone === 'green' ? '#16A34A' : '#2563EB';
  const halo =
    tone === 'green' ? 'rgba(22,163,74,0.22)' : 'rgba(37,99,235,0.22)';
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
        background:${halo};
        border:2px solid #FFFFFF;
        box-shadow:0 2px 8px rgba(16,42,67,0.35);
      "></span>
      <span style="
        position:relative;
        width:12px;
        height:12px;
        border-radius:9999px;
        background:${main};
        border:2px solid #FFFFFF;
      "></span>
    </div>`,
  });
}

function createSecondaryPinIcon(state: 'inside' | 'outside' | 'coarse'): L.DivIcon {
  const color =
    state === 'inside'
      ? '#16A34A'
      : state === 'coarse'
        ? '#D97706'
        : '#DC2626';
  const halo =
    state === 'inside'
      ? 'rgba(22,163,74,0.25)'
      : state === 'coarse'
        ? 'rgba(217,119,6,0.25)'
        : 'rgba(220,38,38,0.25)';
  return L.divIcon({
    className: 'webdev-map-secondary-pin',
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `<div style="
      position:relative;
      width:26px;
      height:26px;
      display:flex;
      align-items:center;
      justify-content:center;
    ">
      <span style="
        position:absolute;
        inset:1px;
        border-radius:9999px;
        background:${halo};
        border:2px solid #FFFFFF;
        box-shadow:0 2px 6px rgba(16,42,67,0.3);
      "></span>
      <span style="
        position:relative;
        width:10px;
        height:10px;
        border-radius:9999px;
        background:${color};
        border:2px solid #FFFFFF;
      "></span>
    </div>`,
  });
}

function createPillLabelIcon(text: string, tone: 'blue' | 'green' | 'red' | 'amber'): L.DivIcon {
  const bg =
    tone === 'green'
      ? '#16A34A'
      : tone === 'red'
        ? '#DC2626'
        : tone === 'amber'
          ? '#D97706'
          : '#102A43';
  return L.divIcon({
    className: 'webdev-map-distance-pill',
    iconSize: [124, 22],
    iconAnchor: [62, 11],
    html: `<div style="
      display:inline-flex;
      align-items:center;
      justify-content:center;
      min-width:60px;
      height:22px;
      padding:0 8px;
      border-radius:6px;
      background:${bg};
      color:#FFFFFF;
      font-family:'JetBrains Mono',monospace;
      font-size:10px;
      font-weight:700;
      letter-spacing:0.01em;
      white-space:nowrap;
      border:1.5px solid #FFFFFF;
      box-shadow:0 2px 6px rgba(16,42,67,0.28);
    ">${text}</div>`,
  });
}

function createEdgeDotIcon(): L.DivIcon {
  return L.divIcon({
    className: 'webdev-map-edge-dot',
    iconSize: [10, 10],
    iconAnchor: [5, 5],
    html: `<div style="
      width:10px;
      height:10px;
      border-radius:9999px;
      background:#2563EB;
      border:2px solid #FFFFFF;
      box-shadow:0 1px 4px rgba(16,42,67,0.3);
    "></div>`,
  });
}

function createEntryEdgeDotIcon(): L.DivIcon {
  return L.divIcon({
    className: 'webdev-map-entry-dot',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
    html: `<div style="
      width:14px;
      height:14px;
      border-radius:9999px;
      background:#DC2626;
      border:2.5px solid #FFFFFF;
      box-shadow:0 1px 5px rgba(16,42,67,0.4);
    "></div>`,
  });
}

export function InteractiveRadiusMap({
  latitude,
  longitude,
  radiusMeters = DEFAULT_ATTENDANCE_RADIUS_METERS,
  accuracyMeters,
  secondaryPoint = null,
  showRadiusLine = true,
  interactive = false,
  defaultBaseLayer = 'street',
  circleTone = 'blue',
  onChangeLocation,
  heightClassName = 'h-56 sm:h-64',
}: InteractiveRadiusMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);

  const radiusSpokeRef = useRef<L.Polyline | null>(null);
  const radiusEdgeDotRef = useRef<L.Marker | null>(null);
  const radiusLabelMarkerRef = useRef<L.Marker | null>(null);

  const secondaryMarkerRef = useRef<L.Marker | null>(null);
  const secondaryAccuracyRef = useRef<L.Circle | null>(null);
  const distanceLineRef = useRef<L.Polyline | null>(null);
  const innerGuideLineRef = useRef<L.Polyline | null>(null);
  const entryEdgeMarkerRef = useRef<L.Marker | null>(null);
  const distanceLabelRef = useRef<L.Marker | null>(null);

  const streetLayerRef = useRef<L.TileLayer | null>(null);
  const satelliteLayerRef = useRef<L.TileLayer | null>(null);
  const onChangeRef = useRef(onChangeLocation);
  const prevRadiusRef = useRef(radiusMeters);
  const secondaryRef = useRef<MapSecondaryPoint | null>(secondaryPoint);
  const showRadiusLineRef = useRef(showRadiusLine);
  const radiusRef = useRef(radiusMeters);

  const [baseLayer, setBaseLayer] = useState<BaseMapLayer>(defaultBaseLayer);

  useEffect(() => {
    onChangeRef.current = onChangeLocation;
  }, [onChangeLocation]);

  useEffect(() => {
    secondaryRef.current = secondaryPoint;
    showRadiusLineRef.current = showRadiusLine;
    radiusRef.current = radiusMeters;
  }, [secondaryPoint, showRadiusLine, radiusMeters]);

  const syncMeasurementOverlays = useCallback(
    (
      map: L.Map,
      centerLat: number,
      centerLng: number,
      currentRadius: number,
      showSpoke: boolean,
      secPoint: MapSecondaryPoint | null
    ) => {
    const spoke = radiusSpokeRef.current;
    const edgeDot = radiusEdgeDotRef.current;
    const spokeLabel = radiusLabelMarkerRef.current;

    if (spoke && edgeDot && spokeLabel) {
      if (showSpoke && currentRadius > 0) {
        const edge = computeEastRadiusEndpoint(centerLat, centerLng, currentRadius);
        const mid: [number, number] = [
          (centerLat + edge[0]) / 2,
          (centerLng + edge[1]) / 2,
        ];
        spoke.setLatLngs([
          [centerLat, centerLng],
          edge,
        ]);
        edgeDot.setLatLng(edge);
        spokeLabel.setLatLng(mid);
        spokeLabel.setIcon(
          createPillLabelIcon(`${currentRadius} m`, circleTone)
        );
        if (!map.hasLayer(spoke)) spoke.addTo(map);
        if (!map.hasLayer(edgeDot)) edgeDot.addTo(map);
        if (!map.hasLayer(spokeLabel)) spokeLabel.addTo(map);
      } else {
        if (map.hasLayer(spoke)) map.removeLayer(spoke);
        if (map.hasLayer(edgeDot)) map.removeLayer(edgeDot);
        if (map.hasLayer(spokeLabel)) map.removeLayer(spokeLabel);
      }
    }

    const secMarker = secondaryMarkerRef.current;
    const secAcc = secondaryAccuracyRef.current;
    const distLine = distanceLineRef.current;
    const innerGuide = innerGuideLineRef.current;
    const entryEdgeDot = entryEdgeMarkerRef.current;
    const distLabel = distanceLabelRef.current;

    if (secMarker && secAcc && distLine && innerGuide && entryEdgeDot && distLabel) {
      if (
        secPoint &&
        Number.isFinite(secPoint.latitude) &&
        Number.isFinite(secPoint.longitude)
      ) {
        const rawDist = calculateDistanceMeters(
          centerLat,
          centerLng,
          secPoint.latitude,
          secPoint.longitude
        );
        const dist = Math.round(rawDist);
        const hasCoarseGps =
          typeof secPoint.accuracyMeters === 'number' &&
          Number.isFinite(secPoint.accuracyMeters) &&
          secPoint.accuracyMeters > MAX_STUDENT_GPS_ACCURACY_METERS;
        const isInside = !hasCoarseGps && dist <= currentRadius;
        const metersOutside = Math.max(0, dist - currentRadius);
        const lineColor = isInside
          ? '#16A34A'
          : hasCoarseGps
            ? '#D97706'
            : '#DC2626';

        secMarker.setLatLng([secPoint.latitude, secPoint.longitude]);
        secMarker.setIcon(
          createSecondaryPinIcon(
            isInside ? 'inside' : hasCoarseGps ? 'coarse' : 'outside'
          )
        );
        if (!map.hasLayer(secMarker)) secMarker.addTo(map);

        if (
          typeof secPoint.accuracyMeters === 'number' &&
          Number.isFinite(secPoint.accuracyMeters) &&
          secPoint.accuracyMeters > 0
        ) {
          secAcc.setLatLng([secPoint.latitude, secPoint.longitude]);
          secAcc.setRadius(secPoint.accuracyMeters);
          secAcc.setStyle({ color: lineColor, fillColor: lineColor });
          if (!map.hasLayer(secAcc)) secAcc.addTo(map);
        } else if (map.hasLayer(secAcc)) {
          map.removeLayer(secAcc);
        }

        if (dist > currentRadius && rawDist > 0) {
          const fractionToCircleEdge = Math.min(1, currentRadius / rawDist);
          const edgeLat =
            centerLat + (secPoint.latitude - centerLat) * fractionToCircleEdge;
          const edgeLng =
            centerLng + (secPoint.longitude - centerLng) * fractionToCircleEdge;

          // Highlight the exact path from the student's spot straight to the circle edge
          distLine.setLatLngs([
            [secPoint.latitude, secPoint.longitude],
            [edgeLat, edgeLng],
          ]);
          distLine.setStyle({ color: lineColor, weight: 3.5 });
          if (!map.hasLayer(distLine)) distLine.addTo(map);

          innerGuide.setLatLngs([
            [edgeLat, edgeLng],
            [centerLat, centerLng],
          ]);
          if (!map.hasLayer(innerGuide)) innerGuide.addTo(map);

          entryEdgeDot.setLatLng([edgeLat, edgeLng]);
          if (!map.hasLayer(entryEdgeDot)) entryEdgeDot.addTo(map);

          const outsideMid: [number, number] = [
            (edgeLat + secPoint.latitude) / 2,
            (edgeLng + secPoint.longitude) / 2,
          ];
          distLabel.setLatLng(outsideMid);
          distLabel.setIcon(
            createPillLabelIcon(
              `${metersOutside} m outside`,
              hasCoarseGps ? 'amber' : 'red'
            )
          );
          if (!map.hasLayer(distLabel)) distLabel.addTo(map);
        } else {
          if (map.hasLayer(innerGuide)) map.removeLayer(innerGuide);
          if (map.hasLayer(entryEdgeDot)) map.removeLayer(entryEdgeDot);

          distLine.setLatLngs([
            [centerLat, centerLng],
            [secPoint.latitude, secPoint.longitude],
          ]);
          distLine.setStyle({ color: lineColor, weight: 3 });
          if (!map.hasLayer(distLine)) distLine.addTo(map);

          const lineMid: [number, number] = [
            (centerLat + secPoint.latitude) / 2,
            (centerLng + secPoint.longitude) / 2,
          ];
          distLabel.setLatLng(lineMid);
          distLabel.setIcon(
            createPillLabelIcon(
              hasCoarseGps
                ? `Weak GPS (±${Math.round(secPoint.accuracyMeters!)} m)`
                : `Inside (${dist} m)`,
              hasCoarseGps ? 'amber' : 'green'
            )
          );
          if (!map.hasLayer(distLabel)) distLabel.addTo(map);
        }
      } else {
        if (map.hasLayer(secMarker)) map.removeLayer(secMarker);
        if (map.hasLayer(secAcc)) map.removeLayer(secAcc);
        if (map.hasLayer(distLine)) map.removeLayer(distLine);
        if (map.hasLayer(innerGuide)) map.removeLayer(innerGuide);
        if (map.hasLayer(entryEdgeDot)) map.removeLayer(entryEdgeDot);
        if (map.hasLayer(distLabel)) map.removeLayer(distLabel);
      }
    }
  }, [circleTone]);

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

    if (baseLayer === 'satellite') {
      satelliteLayer.addTo(map);
    } else {
      streetLayer.addTo(map);
    }
    L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(map);

    const zoneColor = circleTone === 'green' ? '#16A34A' : '#2563EB';
    const circle = L.circle([latitude, longitude], {
      radius: radiusMeters,
      color: zoneColor,
      weight: 2.5,
      fillColor: zoneColor,
      fillOpacity: 0.16,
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

    const radiusSpoke = L.polyline([], {
      color: circleTone === 'green' ? '#15803D' : '#1D4ED8',
      weight: 2,
      dashArray: '5 4',
      interactive: false,
    });
    const radiusEdgeDot = L.marker([latitude, longitude], {
      icon: createEdgeDotIcon(),
      interactive: false,
    });
    const radiusLabelMarker = L.marker([latitude, longitude], {
      icon: createPillLabelIcon(`${radiusMeters} m`, circleTone),
      interactive: false,
    });

    const secondaryMarker = L.marker([latitude, longitude], {
      icon: createSecondaryPinIcon('inside'),
      interactive: false,
    });
    const secondaryAccuracy = L.circle([latitude, longitude], {
      radius: 10,
      color: '#16A34A',
      weight: 1.2,
      dashArray: '3 3',
      fillOpacity: 0.06,
      interactive: false,
    });
    const distanceLine = L.polyline([], {
      color: '#16A34A',
      weight: 3,
      interactive: false,
    });
    const innerGuideLine = L.polyline([], {
      color: '#94A3B8',
      weight: 1.8,
      dashArray: '4 4',
      interactive: false,
    });
    const entryEdgeMarker = L.marker([latitude, longitude], {
      icon: createEntryEdgeDotIcon(),
      interactive: false,
    });
    const distanceLabel = L.marker([latitude, longitude], {
      icon: createPillLabelIcon('0 m outside', 'green'),
      interactive: false,
    });

    const marker = L.marker([latitude, longitude], {
      icon: createTargetPinIcon(interactive, circleTone),
      draggable: interactive,
    }).addTo(map);

    mapRef.current = map;
    markerRef.current = marker;
    circleRef.current = circle;
    accuracyCircleRef.current = accuracyCircle;
    radiusSpokeRef.current = radiusSpoke;
    radiusEdgeDotRef.current = radiusEdgeDot;
    radiusLabelMarkerRef.current = radiusLabelMarker;
    secondaryMarkerRef.current = secondaryMarker;
    secondaryAccuracyRef.current = secondaryAccuracy;
    distanceLineRef.current = distanceLine;
    innerGuideLineRef.current = innerGuideLine;
    entryEdgeMarkerRef.current = entryEdgeMarker;
    distanceLabelRef.current = distanceLabel;
    streetLayerRef.current = streetLayer;
    satelliteLayerRef.current = satelliteLayer;

    syncMeasurementOverlays(
      map,
      latitude,
      longitude,
      radiusMeters,
      showRadiusLine,
      secondaryPoint
    );

    if (interactive) {
      marker.on('drag', () => {
        const pos = marker.getLatLng();
        circle.setLatLng(pos);
        syncMeasurementOverlays(
          map,
          pos.lat,
          pos.lng,
          radiusRef.current,
          showRadiusLineRef.current,
          secondaryRef.current
        );
      });
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        circle.setLatLng(pos);
        syncMeasurementOverlays(
          map,
          pos.lat,
          pos.lng,
          radiusRef.current,
          showRadiusLineRef.current,
          secondaryRef.current
        );
        onChangeRef.current?.(pos.lat, pos.lng);
      });
      map.on('click', (event: L.LeafletMouseEvent) => {
        const { lat, lng } = event.latlng;
        marker.setLatLng([lat, lng]);
        circle.setLatLng([lat, lng]);
        syncMeasurementOverlays(
          map,
          lat,
          lng,
          radiusRef.current,
          showRadiusLineRef.current,
          secondaryRef.current
        );
        onChangeRef.current?.(lat, lng);
      });
    }

    const fitTimer = window.setTimeout(() => {
      if (!mapRef.current || !circleRef.current) return;
      mapRef.current.invalidateSize();
      try {
        const bounds = circleRef.current.getBounds();
        if (secondaryRef.current) {
          bounds.extend([
            secondaryRef.current.latitude,
            secondaryRef.current.longitude,
          ]);
        }
        mapRef.current.fitBounds(bounds, {
          padding: [40, 40],
          maxZoom: 19,
        });
      } catch {
        mapRef.current.setView([latitude, longitude], 18);
      }
    }, 80);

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
      radiusSpokeRef.current = null;
      radiusEdgeDotRef.current = null;
      radiusLabelMarkerRef.current = null;
      secondaryMarkerRef.current = null;
      secondaryAccuracyRef.current = null;
      distanceLineRef.current = null;
      innerGuideLineRef.current = null;
      entryEdgeMarkerRef.current = null;
      distanceLabelRef.current = null;
      streetLayerRef.current = null;
      satelliteLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive]);

  // Keep pin, circle, radius spoke & distance line synced cleanly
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

    syncMeasurementOverlays(
      map,
      latitude,
      longitude,
      radiusMeters,
      showRadiusLine,
      secondaryPoint
    );

    if (coordsMovedExternally || radiusChanged || secondaryPoint) {
      try {
        const bounds = circle.getBounds();
        if (secondaryPoint) {
          bounds.extend([secondaryPoint.latitude, secondaryPoint.longitude]);
        }
        map.fitBounds(bounds, {
          padding: [40, 40],
          maxZoom: 19,
          animate: true,
        });
      } catch {
        map.panTo([latitude, longitude]);
      }
    }
  }, [
    latitude,
    longitude,
    radiusMeters,
    accuracyMeters,
    secondaryPoint,
    showRadiusLine,
    syncMeasurementOverlays,
  ]);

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

  const measuredDistanceMeters =
    secondaryPoint &&
    Number.isFinite(secondaryPoint.latitude) &&
    Number.isFinite(secondaryPoint.longitude)
      ? Math.round(
          calculateDistanceMeters(
            latitude,
            longitude,
            secondaryPoint.latitude,
            secondaryPoint.longitude
          )
        )
      : null;

  return (
    <div className={`relative z-0 w-full overflow-hidden bg-slate-100 ${heightClassName}`}>
      <div ref={containerRef} className="h-full w-full" />

      <div className="pointer-events-none absolute right-2.5 top-2.5 z-[400] flex flex-col items-end gap-1.5">
        <button
          type="button"
          onClick={() =>
            setBaseLayer((prev) => (prev === 'street' ? 'satellite' : 'street'))
          }
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white/95 px-2.5 py-1.5 text-[11px] font-semibold text-[#102A43] shadow-sm backdrop-blur-xs transition-all duration-150 hover:bg-[#EFF6FF] cursor-pointer"
        >
          <Layers className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
          <span>{baseLayer === 'street' ? 'Satellite' : 'Street Map'}</span>
        </button>

        {measuredDistanceMeters !== null ? (() => {
          const hasCoarseGps =
            typeof secondaryPoint?.accuracyMeters === 'number' &&
            Number.isFinite(secondaryPoint.accuracyMeters) &&
            secondaryPoint.accuracyMeters > MAX_STUDENT_GPS_ACCURACY_METERS;
          const badgeTone = hasCoarseGps
            ? 'bg-[#D97706]'
            : measuredDistanceMeters <= radiusMeters
              ? 'bg-[#16A34A]'
              : 'bg-[#DC2626]';
          const badgeLabel = hasCoarseGps
            ? `Weak GPS ±${Math.round(secondaryPoint!.accuracyMeters!)} m (~${measuredDistanceMeters} / ${radiusMeters} m)`
            : measuredDistanceMeters <= radiusMeters
              ? `Inside circle (${measuredDistanceMeters} / ${radiusMeters} m)`
              : `${measuredDistanceMeters - radiusMeters} m outside (${measuredDistanceMeters} / ${radiusMeters} m)`;

          return (
            <span
              className={`rounded-md px-2 py-0.5 text-[10px] font-bold text-white shadow-xs tabular-nums ${badgeTone}`}
            >
              {badgeLabel}
            </span>
          );
        })() : null}
      </div>
    </div>
  );
}
