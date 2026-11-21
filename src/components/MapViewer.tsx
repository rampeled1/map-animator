import React, { useEffect, useLayoutEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import maplibregl from 'maplibre-gl';
import { Route, MapSign, CameraBlock, StepId, OverlayConfig, TransportType, CameraModePreset, AspectRatioOption, DestinationPreview, CanonicalRoute } from '../types';
import { buildMapStyle } from '../utils/mapStyleBuilder';
import { simplifyPolyline } from '../utils/routeSmoothing';
import {
  buildStopLabelDescriptors,
  computeClampedLabelOffsetX,
  STOP_PIN_BASE_SCALE,
} from '../utils/stopLabels';
import {
  clampOverlayOpacity,
  clampOverlayScale,
  resolveTitleFontSpec,
  resolveTitleColor,
  computeTitleLayout,
  computeInfoCardLayout,
  getHudThemeColors,
  buildInfoCardTelemetryText,
  getSignStyleMeta,
  computeSignCardLayout,
  computeNormalAlwaysSignLayout,
  computeMapCreditLayout,
} from '../utils/overlayVisuals';
import type { MapCreditConfig } from '../constants/mapCredit';
import { calculateTrackStats } from '../utils/gpxParser';
import { ThreeMapLayer } from '../utils/threeMapLayer';
import { ModelKind3D } from '../utils/vehicle3DManager';
import {
  getSmoothSnakePath,
  computeFlyAlongGlidePose,
  type SnakePathSample,
  type FlyAlongTimelineContext,
} from '../utils/snakePathInterpolation';
import { resolveStaticRouteProgress } from '../utils/routeValidation';
import { isPlaneTransportMode, shouldHidePlaneSvgRoute } from '../utils/planeRouteMode';
import {
  computeRouteBounds,
  computeWholeTourFitPadding,
  buildWholeTourFramingKey,
  computeSafeWholeTourZoom,
  clampWholeTourZoomOffset,
  clampFlyAlongZoom,
} from '../utils/cameraPresetMapper';
import { WaypointOptionsModal } from './WaypointOptionsModal';

function mapTransportTo3DModel(transport?: TransportType): ModelKind3D {
  if (!transport) return 'tank';
  if (['tank', 'trooper', 'battleship', 'carrier', 'submarine'].includes(transport)) return 'tank';
  if (['armytruck', 'semitruck', 'pickup', 'minibus', 'bus'].includes(transport)) return 'armored';
  if (['fighter', 'bomber', 'plane', 'sportsplane', 'floatplane', 'sailplane'].includes(transport))
    return 'fighter';
  if (['drone', 'helicopter', 'paramotor', 'balloon', 'paraglider'].includes(transport))
    return 'drone';
  return 'car';
}

export { computeRouteDashArray } from '../utils/routeProjection';

import {
  computeOptionARouteProjection,
  computeRouteDashArray,
  getCameraClipW,
  enforceSafeScreenTetherOnMap,
  type OptionARouteProjection,
} from '../utils/routeProjection';
import {
  ScenePhotoSchedule,
  evaluatePhotoPresentationAtTime,
  computePhotoLayout,
  formatPhotoDistanceKm,
  resolvePhotoRouteDistanceKm,
  getAlwaysVisibleSigns,
} from '../utils/photoTimeline';

export {
  computeOptionARouteProjection,
  getCameraClipW,
  type OptionARouteProjection,
};

export interface PlaybackFrameParams {
  progress: number;
  currentTime?: number;
  dtSec: number;
  rafTime: number;
  isPlaying: boolean;
  isQuickPreview: boolean;
  isSeek?: boolean;
  timelineState?: FlyAlongTimelineContext | null;
}

export interface MapViewerHandle {
  updatePlaybackFrame: (params: PlaybackFrameParams) => void;
  getProjectedPoint?: (lng: number, lat: number) => { x: number; y: number } | null;
  waitForExportReady?: (timeoutMs?: number) => Promise<void>;
}

export interface MapViewerProps {
  themeId: string;
  mapLabels?: boolean;
  labelLang?: string;
  regions?: boolean;
  terrain?: boolean;
  aspect?: '16:9' | '9:16' | '1:1' | '4:5' | '4:3' | '21:9';
  aspectRatio?: AspectRatioOption;
  size?: 480 | 720 | 1080 | 1440 | 2160;
  routes: Route[];
  currentStep?: StepId;
  activeRouteId?: string;
  signs?: MapSign[];
  photoSchedule?: ScenePhotoSchedule | null;
  totalRouteDistanceKm?: number;
  cameraBlock?: CameraBlock;
  cameraBlocks?: CameraBlock[];
  currentTime?: number;
  duration?: number;
  routeProgress?: number;
  timelineState?: FlyAlongTimelineContext | null;
  overlays?: OverlayConfig;
  cameraMode?: 'follow' | 'still' | 'orbit' | 'tripod';
  cameraPreset?: CameraModePreset;
  followOrient?: 'north' | 'heading';
  rotateOffset?: number;
  followZoom?: number;
  wholeTourZoomOffset?: number;
  tilt?: number;
  lookAhead?: number;
  distanceKm?: number;
  heightKm?: number;
  orbitDirection?: 'clockwise' | 'anticlockwise';
  includeMapCredit?: boolean;
  mapCredit?: Partial<MapCreditConfig>;
  isPlaying?: boolean;
  fitRouteRequested?: Route | null;
  destinationPreview?: DestinationPreview | null;
  isQuickPreviewActive?: boolean;
  isQuickPreviewPlaying?: boolean;
  quickPreviewProgress?: number;
  quickPreviewRemainingDistance?: string;
  canonicalRoute?: CanonicalRoute;
  onUpdateCanonicalRoute?: (route: CanonicalRoute) => void;
  onUpdateOverlays?: (overlays: OverlayConfig) => void;
  onUpdateRoute?: (route: Route) => void;
  onAddPoint?: (point: { lng: number; lat: number }) => void;
  onAddSign?: (sign: MapSign) => void;
  onUpdateSign?: (sign: MapSign) => void;
  selectedSignId?: string | null;
  onSelectSign?: (id: string) => void;
  onMapCameraChange?: (cam: {
    changeType?: 'zoom' | 'pitch' | 'rotate';
    zoom: number;
    pitch: number;
    bearing: number;
    center: [number, number];
  }) => void;
  onStartInteraction?: () => void;
  onMoveInteraction?: () => void;
  onEndInteraction?: () => void;
  onCancelInteraction?: () => void;
  isExport?: boolean;
  exportPixelRatio?: number;
  onExportReady?: () => void;
  activeFreeDrawSegment?: { fromStopId: string; toStopId: string; tool: 'click' | 'freehand' } | null;
  onFreeDrawAddPoint?: (fromStopId: string, toStopId: string, point: { lng: number; lat: number }) => void;
  onFreeDrawReplacePoints?: (fromStopId: string, toStopId: string, points: { lng: number; lat: number }[]) => void;
  onFreeDrawUpdatePoint?: (fromStopId: string, toStopId: string, pointId: string, lng: number, lat: number) => void;
  onFreeDrawInsertPoint?: (fromStopId: string, toStopId: string, afterIndex: number, point: { lng: number; lat: number }) => void;
  onFreeDrawDeletePoint?: (fromStopId: string, toStopId: string, pointId: string) => void;
}

interface SearchPlace {
  id: string;
  name: string;
  context: string;
  kind: 'country' | 'region' | 'city' | 'town' | 'peak' | 'water' | 'park' | 'street' | 'place';
  center: [number, number];
  bounds?: [number, number, number, number];
}

const PLACE_ZOOM: Record<SearchPlace['kind'], number> = {
  country: 5,
  region: 7,
  city: 11,
  town: 13,
  peak: 12,
  water: 10,
  park: 11,
  street: 15,
  place: 14,
};

const PLACE_ICONS: Record<SearchPlace['kind'], string> = {
  country: 'M4 21V4h11l1 2h4v9h-7l-1-2H6v8z',
  region: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z',
  city: 'M3 21V9l6-4v4l6-4v16zM17 21V11h4v10z',
  town: 'M4 21v-9l8-6 8 6v9h-6v-6h-4v6z',
  peak: 'M2 20l7-12 4 6 3-4 6 10z',
  water:
    'M2 15c3 0 3-2 5-2s2 2 5 2 3-2 5-2 2 2 5 2v3c-3 0-3-2-5-2s-2 2-5 2-3-2-5-2-2 2-5 2z',
  park: 'M12 2l6 9h-4l5 7H5l5-7H6zM11 18h2v4h-2z',
  street: 'M9 2h2v20H9zM13 2h2v20h-2zM4 2h2v20H4zM18 2h2v20h-2z',
  place:
    'M12 2a7 7 0 0 1 7 7c0 5-7 13-7 13S5 14 5 9a7 7 0 0 1 7-7zm0 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
};

function classifyPlaceKind(props: any): SearchPlace['kind'] {
  const val = props.osm_value ?? '';
  if (props.type === 'country' || val === 'country') return 'country';
  if (
    props.type === 'state' ||
    val === 'state' ||
    val === 'region' ||
    val === 'province' ||
    props.type === 'county'
  )
    return 'region';
  if (val === 'city') return 'city';
  if (['town', 'village', 'hamlet', 'suburb', 'neighbourhood', 'locality'].includes(val))
    return 'town';
  if (['peak', 'volcano', 'mountain_range', 'ridge', 'hill', 'saddle'].includes(val))
    return 'peak';
  if (
    props.osm_key === 'waterway' ||
    ['water', 'lake', 'bay', 'strait', 'sea', 'river', 'coastline'].includes(val)
  )
    return 'water';
  if (
    props.osm_key === 'leisure' ||
    props.osm_key === 'boundary' ||
    val === 'national_park' ||
    val === 'nature_reserve'
  )
    return 'park';
  if (props.osm_key === 'highway' || props.type === 'street') return 'street';
  return 'place';
}

async function searchPhotonPlaces(
  query: string,
  center: [number, number] | null,
  signal: AbortSignal
): Promise<SearchPlace[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  // 1. Try OpenStreetMap Nominatim first (high reliability, recognizes airport IATA codes like GYD, JFK, LHR)
  try {
    const nomUrl = new URL('https://nominatim.openstreetmap.org/search');
    nomUrl.searchParams.set('q', trimmed);
    nomUrl.searchParams.set('format', 'json');
    nomUrl.searchParams.set('addressdetails', '1');
    nomUrl.searchParams.set('limit', '7');
    nomUrl.searchParams.set('accept-language', 'en');

    const res = await fetch(nomUrl.toString(), {
      signal,
      headers: { 'User-Agent': 'MapAnimator/1.0' },
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const results: SearchPlace[] = [];
        const seen = new Set<string>();

        for (const item of data) {
          const lat = parseFloat(item.lat);
          const lng = parseFloat(item.lon);
          if (isNaN(lat) || isNaN(lng)) continue;

          const addr = item.address || {};
          const name = item.name || item.display_name.split(',')[0].trim();
          const contextParts = [
            addr.city || addr.town || addr.village || addr.municipality || addr.county,
            addr.state,
            addr.country,
          ].filter((v, i, a) => v && v !== name && a.indexOf(v) === i);
          const context = contextParts.join(', ');
          const key = `${name}|${context}`;
          if (seen.has(key)) continue;
          seen.add(key);

          const bbox = item.boundingbox;
          const bounds: [number, number, number, number] | undefined =
            Array.isArray(bbox) && bbox.length === 4
              ? [parseFloat(bbox[2]), parseFloat(bbox[0]), parseFloat(bbox[3]), parseFloat(bbox[1])]
              : undefined;

          results.push({
            id: `osm-${item.osm_type || 'p'}-${item.osm_id || name}`,
            name,
            context,
            kind: item.type === 'aerodrome' || item.class === 'aeroway' ? 'place' : classifyPlaceKind(item),
            center: [lng, lat],
            bounds,
          });
        }
        if (results.length > 0) return results.slice(0, 7);
      }
    }
  } catch {
    // Continue to Photon
  }

  // 2. Secondary fallback: Photon Komoot API
  try {
    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', trimmed);
    url.searchParams.set('limit', '7');
    url.searchParams.set('lang', 'en');
    if (center) {
      url.searchParams.set('lon', center[0].toFixed(3));
      url.searchParams.set('lat', center[1].toFixed(3));
    }
    const res = await fetch(url, { signal });
    if (res.ok) {
      const data = await res.json();
      const seen = new Set<string>();
      const results: SearchPlace[] = [];
      for (const feat of data.features ?? []) {
        const p = feat.properties ?? {};
        const name =
          p.name ?? (p.street ? [p.street, p.housenumber].filter(Boolean).join(' ') : undefined);
        if (!name) continue;
        const context = [p.city, p.state, p.country]
          .filter((v, i, arr) => v && v !== name && arr.indexOf(v) === i)
          .join(', ');
        const key = `${name}|${context}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const ext = p.extent;
        results.push({
          id: `${p.osm_type ?? ''}${p.osm_id ?? name}`,
          name,
          context,
          kind: classifyPlaceKind(p),
          center: feat.geometry.coordinates,
          bounds: ext ? [ext[0], ext[3], ext[2], ext[1]] : undefined,
        });
      }
      return results;
    }
  } catch {
    // Handled below
  }

  return [];
}

function getAspectRatioDims(aspect: string, size: number): [number, number] {
  const [aw, ah] = aspect.split(':').map(Number);
  if (aw >= ah) {
    return [Math.round((size * aw) / ah), size];
  }
  return [size, Math.round((size * ah) / aw)];
}

function computeFrameRect(viewW: number, viewH: number, aspectW: number, aspectH: number) {
  const availW = Math.max(viewW - 40, 0);
  const availH = Math.max(viewH - 40, 0);
  const ratio = aspectW / aspectH;
  let w = availW;
  let h = w / ratio;
  if (h > availH) {
    h = availH;
    w = h * ratio;
  }
  return {
    x: (viewW - w) / 2,
    y: (viewH - h) / 2,
    width: w,
    height: h,
  };
}

function renderVehicleShape(type: string | undefined, color: string, scale: number) {
  const s = Math.max(0.6, scale);
  switch (type) {
    case 'raft':
      // Raft with paddlers (Oct 27 changelog)
      return (
        <g transform={`scale(${s})`}>
          <rect x="-14" y="-8" width="28" height="16" rx="8" fill={color} stroke="#ffffff" strokeWidth="1.5" />
          <line x1="-12" y1="0" x2="12" y2="0" stroke="#ffffff" strokeWidth="1" strokeDasharray="2 2" />
          <circle cx="-8" cy="-5" r="2" fill="#ffffff" />
          <circle cx="0" cy="-5" r="2" fill="#ffffff" />
          <circle cx="8" cy="-5" r="2" fill="#ffffff" />
          <circle cx="-8" cy="5" r="2" fill="#ffffff" />
          <circle cx="0" cy="5" r="2" fill="#ffffff" />
          <circle cx="8" cy="5" r="2" fill="#ffffff" />
          <circle cx="-11" cy="0" r="2" fill="#ffd600" />
        </g>
      );
    case 'surf':
      // Surfer on board with wave spray (Oct 22 changelog)
      return (
        <g transform={`scale(${s})`}>
          <path d="M-14 -3 Q-18 -8 -22 -6 M-14 3 Q-18 8 -22 6" stroke="#90caf9" strokeWidth="1.5" fill="none" />
          <ellipse cx="0" cy="0" rx="14" ry="4.5" fill={color} stroke="#ffffff" strokeWidth="1.5" />
          <circle cx="2" cy="0" r="2.8" fill="#ffffff" />
          <line x1="-2" y1="-3" x2="6" y2="3" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
        </g>
      );
    case 'tank':
      // Battle tank (Oct 21 changelog)
      return (
        <g transform={`scale(${s})`}>
          <rect x="-11" y="-8" width="22" height="16" rx="2" fill="#374151" stroke="#ffffff" strokeWidth="1.2" />
          <rect x="-8" y="-5.5" width="16" height="11" rx="2" fill={color} />
          <line x1="0" y1="0" x2="16" y2="0" stroke="#111827" strokeWidth="3" strokeLinecap="round" />
          <circle cx="0" cy="0" r="4" fill="#1f2937" stroke="#ffffff" strokeWidth="1" />
        </g>
      );
    case 'fighter':
      // Fighter jet (Oct 21 changelog)
      return (
        <g transform={`scale(${s})`}>
          <path d="M16 0 L-4 -12 L-2 -3 L-12 -6 L-10 0 L-12 6 L-2 3 L-4 12 Z" fill={color} stroke="#ffffff" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="-12,0 -16,-2 -15,0 -16,2" fill="#f59e0b" />
        </g>
      );
    case 'bomber':
      // WWII bomber (Oct 21 changelog)
      return (
        <g transform={`scale(${s})`}>
          <path d="M14 0 L-2 -18 L-4 -4 L-14 -8 L-12 0 L-14 8 L-4 4 L-2 18 Z" fill={color} stroke="#ffffff" strokeWidth="1.5" />
          <circle cx="2" cy="-8" r="2" fill="#1f2937" />
          <circle cx="2" cy="8" r="2" fill="#1f2937" />
        </g>
      );
    case 'chairlift':
    case 'cablecar':
    case 'funicular':
      // Chairlift / Cable car (Oct 17 & 19 changelog)
      return (
        <g transform={`scale(${s})`}>
          <line x1="-12" y1="0" x2="12" y2="0" stroke="#9ca3af" strokeWidth="1.5" />
          <rect x="-6" y="-6" width="12" height="12" rx="2.5" fill={color} stroke="#ffffff" strokeWidth="1.2" />
          <circle cx="-2" cy="-1" r="1.5" fill="#ffffff" />
          <circle cx="2" cy="-1" r="1.5" fill="#ffffff" />
        </g>
      );
    case 'bicycle':
    case 'mountainbike':
      return (
        <g transform={`scale(${s})`}>
          <line x1="-9" y1="0" x2="9" y2="0" stroke="#111827" strokeWidth="2" />
          <line x1="6" y1="-5" x2="6" y2="5" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" />
          <ellipse cx="0" cy="0" rx="3.5" ry="2.5" fill={color} stroke="#ffffff" strokeWidth="1" />
        </g>
      );
    case 'walking':
    case 'hiker':
    case 'winterhike':
    case 'running':
      return (
        <g transform={`scale(${s})`}>
          <circle cx="4" cy="0" r="3.2" fill="#ffffff" stroke="#111827" strokeWidth="1" />
          <rect x="-6" y="-4" width="8" height="8" rx="2" fill={color} stroke="#ffffff" strokeWidth="1.2" />
          {type === 'winterhike' && (
            <path d="M-8 -6 L-8 6 M4 -6 L4 6" stroke="#60a5fa" strokeWidth="1.5" strokeLinecap="round" />
          )}
        </g>
      );
    case 'boat':
    case 'sailboat':
    case 'catamaran':
    case 'battleship':
    case 'carrier':
    case 'submarine':
      return (
        <g transform={`scale(${s})`}>
          <path d="M14 0 C10 -6, -8 -6, -12 -4 L-12 4 C-8 6, 10 6, 14 0 Z" fill={color} stroke="#ffffff" strokeWidth="1.5" />
          <circle cx="0" cy="0" r="2.5" fill="#ffffff" />
        </g>
      );
    case 'plane':
    case 'sportsplane':
    case 'floatplane':
    case 'sailplane':
      return (
        <g transform={`scale(${s})`}>
          <path d="M15 0 L-2 -15 L-4 -4 L-12 -6 L-11 0 L-12 6 L-4 4 L-2 15 Z" fill={color} stroke="#ffffff" strokeWidth="1.4" />
        </g>
      );
    default:
      return (
        <g transform={`scale(${s})`}>
          <path
            d="M 12 0 L -8 -7 L -4 0 L -8 7 Z"
            fill={color}
            stroke="#ffffff"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </g>
      );
  }
}

export const MapViewer = forwardRef<MapViewerHandle, MapViewerProps>(({
  themeId,
  mapLabels = true,
  labelLang,
  regions = false,
  terrain: _deprecatedTerrain = false,
  aspect = '16:9',
  aspectRatio,
  size = 1080,
  routes,
  signs,
  photoSchedule,
  totalRouteDistanceKm: _totalRouteDistanceKm,
  currentStep = 'route',
  currentTime,
  duration,
  routeProgress,
  timelineState,
  overlays,
  cameraMode,
  cameraPreset,
  followOrient = 'north',
  rotateOffset = 0,
  followZoom = 8,
  wholeTourZoomOffset = 0,
  tilt = 0,
  lookAhead = 0.15,
  distanceKm = 2.3,
  heightKm = 2.9,
  orbitDirection = 'clockwise',
  cameraBlocks = [],
  includeMapCredit = true,
  mapCredit,
  isPlaying,
  fitRouteRequested,
  destinationPreview,
  isQuickPreviewActive,
  isQuickPreviewPlaying,
  quickPreviewProgress,
  quickPreviewRemainingDistance,
  canonicalRoute,
  onUpdateCanonicalRoute,
  onUpdateOverlays,
  onUpdateRoute,
  onAddPoint,
  onAddSign,
  onUpdateSign,
  selectedSignId = null,
  onSelectSign,
  onMapCameraChange,
  onStartInteraction,
  onMoveInteraction,
  onEndInteraction,
  onCancelInteraction,
  isExport = false,
  exportPixelRatio,
  onExportReady,
  activeFreeDrawSegment = null,
  onFreeDrawAddPoint,
  onFreeDrawReplacePoints,
  onFreeDrawUpdatePoint,
  onFreeDrawInsertPoint,
  onFreeDrawDeletePoint,
}, ref) => {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const threeMapLayerRef = useRef<ThreeMapLayer | null>(null);
  const onExportReadyRef = useRef(onExportReady);
  onExportReadyRef.current = onExportReady;
  const isExportRef = useRef(isExport);
  isExportRef.current = isExport;
  const onMapCameraChangeRef = useRef(onMapCameraChange);
  onMapCameraChangeRef.current = onMapCameraChange;
  const routesRef = useRef(routes);
  routesRef.current = routes;
  const timelineStateRef = useRef<FlyAlongTimelineContext | null | undefined>(timelineState);
  timelineStateRef.current = timelineState;
  const progressRef = useRef(0);
  const onAddPointRef = useRef(onAddPoint);
  onAddPointRef.current = onAddPoint;
  const onUpdateRouteRef = useRef(onUpdateRoute);
  onUpdateRouteRef.current = onUpdateRoute;
  const onAddSignRef = useRef(onAddSign);
  onAddSignRef.current = onAddSign;
  const onUpdateSignRef = useRef(onUpdateSign);
  onUpdateSignRef.current = onUpdateSign;
  const signsRef = useRef(signs);
  signsRef.current = signs;
  const canonicalRouteRef = useRef(canonicalRoute);
  canonicalRouteRef.current = canonicalRoute;
  const onUpdateCanonicalRouteRef = useRef(onUpdateCanonicalRoute);
  onUpdateCanonicalRouteRef.current = onUpdateCanonicalRoute;
  const onUpdateOverlaysRef = useRef(onUpdateOverlays);
  onUpdateOverlaysRef.current = onUpdateOverlays;
  const overlaysRef = useRef(overlays);
  overlaysRef.current = overlays;
  const lastWholeTourKeyRef = useRef<string>('');
  const prevCameraPresetRef = useRef<CameraModePreset | undefined>(cameraPreset);
  const prevFollowZoomRef = useRef<number | undefined>(followZoom);
  const prevWholeTourZoomOffsetRef = useRef<number | undefined>(wholeTourZoomOffset);
  const wholeTourFramingRef = useRef<{
    viewW: number;
    viewH: number;
    aspect: string;
    frame: { x: number; y: number; width: number; height: number };
  }>({
    viewW: 0,
    viewH: 0,
    aspect: '16:9',
    frame: { x: 0, y: 0, width: 0, height: 0 },
  });

  const wholeTourZoomOffsetRef = useRef(wholeTourZoomOffset);
  wholeTourZoomOffsetRef.current = wholeTourZoomOffset;

  const applyWholeTourFraming = (
    map: maplibregl.Map,
    pts: Route['points'],
    effectivePitch: number | undefined,
    animate: boolean
  ) => {
    const { viewW, viewH, aspect: framingAspect, frame: framingRect } = wholeTourFramingRef.current;
    if (viewW <= 0 || viewH <= 0 || framingRect.width <= 0 || framingRect.height <= 0) return;

    const safeOffset = clampWholeTourZoomOffset(wholeTourZoomOffsetRef.current);
    const tourKey = buildWholeTourFramingKey(pts, framingAspect, framingRect, safeOffset);
    if (!tourKey || lastWholeTourKeyRef.current === tourKey) return;

    const bounds = computeRouteBounds(pts);
    if (!bounds) return;

    lastWholeTourKeyRef.current = tourKey;
    const padding = computeWholeTourFitPadding(viewW, viewH, framingRect);
    const targetPitch = effectivePitch !== undefined ? effectivePitch : 10;
    isProgrammaticCameraChangeRef.current = true;
    try {
      if (safeOffset < 0) {
        const fitCam = map.cameraForBounds(
          [
            [bounds.minLng, bounds.minLat],
            [bounds.maxLng, bounds.maxLat],
          ],
          { padding, pitch: targetPitch, bearing: 0 }
        );
        if (fitCam && typeof fitCam.zoom === 'number' && fitCam.center) {
          const targetZoom = computeSafeWholeTourZoom(fitCam.zoom, safeOffset);
          map.easeTo({
            center: fitCam.center,
            zoom: targetZoom,
            pitch: targetPitch,
            bearing: 0,
            duration: animate ? 250 : 0,
          });
          return;
        }
      }
      map.fitBounds(
        [
          [bounds.minLng, bounds.minLat],
          [bounds.maxLng, bounds.maxLat],
        ],
        {
          padding,
          pitch: targetPitch,
          bearing: 0,
          duration: animate ? 800 : 0,
        }
      );
    } finally {
      isProgrammaticCameraChangeRef.current = false;
    }
  };
  const followBearingRef = useRef<number | null>(null);
  const followCenterRef = useRef<[number, number] | null>(null);
  const lastFollowProgressRef = useRef<number>(0);
  const isProgrammaticCameraChangeRef = useRef<boolean>(false);
  const isPlaybackActive = Boolean(
    isPlaying ||
    (isQuickPreviewActive && (isQuickPreviewPlaying !== undefined ? isQuickPreviewPlaying : true))
  );
  const isPlaybackActiveRef = useRef<boolean>(isPlaybackActive);
  isPlaybackActiveRef.current = isPlaybackActive;
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const onCancelInteractionRef = useRef(onCancelInteraction);
  onCancelInteractionRef.current = onCancelInteraction;
  const currentStepRef = useRef<StepId>(currentStep);
  currentStepRef.current = currentStep;

  // Direct SVG element refs for synchronous, zero-phase-lag 60 Hz playback updates
  const svgPathWhiteRef = useRef<SVGPathElement | null>(null);
  const svgPathColorRef = useRef<SVGPathElement | null>(null);
  const svgStartDotRef = useRef<SVGCircleElement | null>(null);
  const svgTipGroupRef = useRef<SVGGElement | null>(null);

  // Direct SVG element refs for 60 Hz active photo overlay & Always-visible markers
  const svgAlwaysSignsGroupRef = useRef<SVGGElement | null>(null);
  const svgActivePhotoGroupRef = useRef<SVGGElement | null>(null);
  const svgPhotoShadowRef = useRef<SVGEllipseElement | null>(null);
  const svgPhotoLeaderRef = useRef<SVGPathElement | null>(null);
  const svgPhotoAnchorDotRef = useRef<SVGCircleElement | null>(null);
  const svgPhotoCardGroupRef = useRef<SVGGElement | null>(null);
  const svgPhotoCardBgRef = useRef<SVGRectElement | null>(null);
  const svgPhotoClipRectRef = useRef<SVGRectElement | null>(null);
  const svgPhotoImageRef = useRef<SVGImageElement | null>(null);
  const svgPhotoDistGroupRef = useRef<SVGGElement | null>(null);
  const svgPhotoDistBgRef = useRef<SVGRectElement | null>(null);
  const svgPhotoDistTextRef = useRef<SVGTextElement | null>(null);
  const svgPhotoLabelGroupRef = useRef<SVGGElement | null>(null);
  const svgPhotoLabelBgRef = useRef<SVGRectElement | null>(null);
  const svgPhotoLabelTextRef = useRef<SVGTextElement | null>(null);
  const svgSignIconGroupRef = useRef<SVGGElement | null>(null);
  const svgSignIconBgRef = useRef<SVGRectElement | null>(null);
  const svgSignIconTextRef = useRef<SVGTextElement | null>(null);

  const photoScheduleRef = useRef<ScenePhotoSchedule | null | undefined>(photoSchedule);
  photoScheduleRef.current = photoSchedule;
  const latestLocalTimeRef = useRef<number>(currentTime ?? 0);
  if (!isPlaybackActive) {
    latestLocalTimeRef.current =
      isQuickPreviewActive && quickPreviewProgress !== undefined && duration
        ? quickPreviewProgress * duration
        : currentTime ?? 0;
  }
  const photoAspectCacheRef = useRef<Map<string, number>>(new Map());
  const frameRef = useRef<{ x: number; y: number; width: number; height: number }>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  });
  const scaleRef = useRef<number>(1);

  // Cached per-frame snake path and SVG projection to avoid duplicate computation during 30 Hz React commits
  const lastPlaybackProjectionRef = useRef<{
    routeId: string;
    progress: number;
    snakeSample: SnakePathSample;
    proj: OptionARouteProjection;
    shouldHideSvgLine: boolean;
  } | null>(null);

  const cameraBlocksRef = useRef(cameraBlocks);
  cameraBlocksRef.current = cameraBlocks;
  const cameraPresetRef = useRef(cameraPreset);
  cameraPresetRef.current = cameraPreset;
  const cameraModeRef = useRef(cameraMode);
  cameraModeRef.current = cameraMode;
  const tiltRef = useRef(tilt);
  tiltRef.current = tilt;
  const followZoomRef = useRef(followZoom);
  followZoomRef.current = followZoom;
  const rotateOffsetRef = useRef(rotateOffset);
  rotateOffsetRef.current = rotateOffset;
  const followOrientRef = useRef(followOrient);
  followOrientRef.current = followOrient;
  const distanceKmRef = useRef(distanceKm);
  distanceKmRef.current = distanceKm;
  const heightKmRef = useRef(heightKm);
  heightKmRef.current = heightKm;
  const orbitDirectionRef = useRef(orbitDirection);
  orbitDirectionRef.current = orbitDirection;

  const stopMarkerRefs = useRef<Map<string, SVGGElement>>(new Map());
  const stopLabelGroupRefs = useRef<Map<string, SVGGElement>>(new Map());

  const applyImperativeStopMarkers = (map: maplibregl.Map) => {
    if (isExportRef.current) return;
    const descriptors = buildStopLabelDescriptors(canonicalRouteRef.current?.stops || []);
    const frame = frameRef.current;
    const scale = scaleRef.current || 1;
    const pinScale = scale * STOP_PIN_BASE_SCALE;
    const labelScale = clampOverlayScale(overlaysRef.current?.stopLabelScale, 0.6, 1.6, 1.0);
    const labelOpacity = clampOverlayOpacity(overlaysRef.current?.stopLabelOpacity, 1.0);

    for (const desc of descriptors) {
      const markerEl = stopMarkerRefs.current.get(desc.id);
      if (!markerEl) continue;
      if (getCameraClipW(map, desc.lng, desc.lat, 0) <= 0.05) {
        markerEl.style.display = 'none';
        continue;
      }
      const p = map.project([desc.lng, desc.lat]);
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
        markerEl.style.display = 'none';
        continue;
      }
      markerEl.style.display = '';
      markerEl.setAttribute(
        'transform',
        `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)}) scale(${pinScale})`
      );

      const labelEl = stopLabelGroupRefs.current.get(desc.id);
      if (labelEl && desc.lines.length > 0) {
        const scaledW = desc.pillWidth * labelScale * pinScale;
        const dx = computeClampedLabelOffsetX(p.x, scaledW, frame, 8 * scale) / pinScale;
        const pillY = desc.pillOffsetY - (labelScale - 1) * desc.pillHeight * 0.5;
        labelEl.setAttribute(
          'transform',
          `translate(${dx.toFixed(1)}, ${pillY.toFixed(1)}) scale(${labelScale})`
        );
        labelEl.setAttribute('opacity', String(labelOpacity));
      }
    }
  };

  const applyImperativePhotoFrame = (map: maplibregl.Map, localTimeSec: number) => {
    const group = svgActivePhotoGroupRef.current;
    const alwaysGroup = svgAlwaysSignsGroupRef.current;

    const inStaticSignsMode =
      currentStepRef.current === 'signs' &&
      !isPlaybackActiveRef.current;

    if (isExportRef.current || inStaticSignsMode) {
      if (group) group.style.display = 'none';
      if (alwaysGroup) alwaysGroup.style.display = 'none';
      return;
    }

    const presentation = evaluatePhotoPresentationAtTime(
      photoScheduleRef.current,
      localTimeSec,
      cameraPresetRef.current
    );
    const highlightedSignId = presentation ? presentation.item.sign.id : null;

    if (alwaysGroup) {
      const alwaysSigns = getAlwaysVisibleSigns(signsRef.current);
      if (alwaysSigns.length === 0 || frameRef.current.width <= 0 || frameRef.current.height <= 0) {
        alwaysGroup.style.display = 'none';
      } else {
        alwaysGroup.style.display = '';
        const children = alwaysGroup.children;
        for (let i = 0; i < children.length; i++) {
          const child = children[i] as SVGGElement;
          const signId = child.getAttribute('data-always-sign-id');
          if (!signId || signId === highlightedSignId) {
            child.style.display = 'none';
            continue;
          }
          const lng = Number(child.getAttribute('data-lng'));
          const lat = Number(child.getAttribute('data-lat'));
          if (!Number.isFinite(lng) || !Number.isFinite(lat) || getCameraClipW(map, lng, lat, 0) <= 0.05) {
            child.style.display = 'none';
            continue;
          }
          const projected = map.project([lng, lat]);
          if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y)) {
            child.style.display = 'none';
            continue;
          }
          child.style.display = '';
          child.setAttribute('transform', `translate(${projected.x.toFixed(1)}, ${projected.y.toFixed(1)})`);
        }
      }
    }

    if (!group) return;

    if (
      !presentation ||
      frameRef.current.width <= 0 ||
      frameRef.current.height <= 0
    ) {
      group.style.display = 'none';
      return;
    }

    const sign = presentation.item.sign;
    const clipW = getCameraClipW(map, sign.lng, sign.lat, 0);
    let anchorPos: { x: number; y: number } | null = null;
    if (clipW > 0.05) {
      const projected = map.project([sign.lng, sign.lat]);
      if (Number.isFinite(projected.x) && Number.isFinite(projected.y)) {
        anchorPos = { x: projected.x, y: projected.y };
      }
    }

    const isPhotoSign = sign.style === 'photo' && Boolean(sign.photoUrl);
    const signMeta = isPhotoSign ? null : getSignStyleMeta(sign.style);
    const distLabel = formatPhotoDistanceKm(presentation.item.routeDistanceKm);
    const sc = scaleRef.current || 1;
    const signCardScale = sc * (1 + 0.45 * presentation.enlargeProgress);
    const showLabels = overlaysRef.current?.showPhotoLabels !== false;
    const trimmedLabel = sign.text?.trim() || '';
    const signLayout = isPhotoSign
      ? null
      : computeSignCardLayout(signCardScale, distLabel, sign.text, showLabels);
    const targetSignLayout =
      cameraPresetRef.current === 'whole_tour' && !isPhotoSign
        ? computeSignCardLayout(sc * 1.45, distLabel, sign.text, showLabels)
        : null;

    const layout = computePhotoLayout({
      presentation,
      frame: frameRef.current,
      scale: scaleRef.current,
      hasCompass: Boolean(overlaysRef.current?.showCompass),
      cameraPreset: cameraPresetRef.current,
      imageAspectRatio: photoAspectCacheRef.current.get(sign.id) ?? 1,
      anchorPos,
      ...(targetSignLayout
        ? {
            targetSizeOverride: {
              width: targetSignLayout.width,
              height: targetSignLayout.height,
              startOffsetY: 65 * sc,
            },
          }
        : {}),
    });

    group.style.display = '';
    group.setAttribute('opacity', layout.opacity.toFixed(3));

    const pad = Math.max(3, 4 * scaleRef.current);
    const imgW = Math.max(4, layout.width - pad * 2);
    const imgH = Math.max(4, layout.height - pad * 2);

    const activeCardW = signLayout ? signLayout.width : layout.width;
    const activeCardH = signLayout ? signLayout.height : layout.height;
    const activeCornerR = signLayout ? signLayout.cornerRadius : layout.cornerRadius;

    if (svgPhotoCardGroupRef.current) {
      svgPhotoCardGroupRef.current.setAttribute(
        'transform',
        `translate(${layout.centerX.toFixed(1)}, ${layout.centerY.toFixed(1)})`
      );
    }
    if (svgPhotoCardBgRef.current) {
      svgPhotoCardBgRef.current.setAttribute('x', (-activeCardW / 2).toFixed(1));
      svgPhotoCardBgRef.current.setAttribute('y', (-activeCardH / 2).toFixed(1));
      svgPhotoCardBgRef.current.setAttribute('width', activeCardW.toFixed(1));
      svgPhotoCardBgRef.current.setAttribute('height', activeCardH.toFixed(1));
      svgPhotoCardBgRef.current.setAttribute('rx', activeCornerR.toFixed(1));
      svgPhotoCardBgRef.current.setAttribute(
        'fill',
        isPhotoSign ? '#ffffff' : 'rgba(15, 23, 42, 0.94)'
      );
      svgPhotoCardBgRef.current.setAttribute(
        'stroke',
        isPhotoSign ? '#1b1f24' : (signMeta?.accent || '#14b8a6')
      );
    }
    if (svgPhotoClipRectRef.current) {
      svgPhotoClipRectRef.current.setAttribute('x', (-imgW / 2).toFixed(1));
      svgPhotoClipRectRef.current.setAttribute('y', (-imgH / 2).toFixed(1));
      svgPhotoClipRectRef.current.setAttribute('width', imgW.toFixed(1));
      svgPhotoClipRectRef.current.setAttribute('height', imgH.toFixed(1));
      svgPhotoClipRectRef.current.setAttribute(
        'rx',
        Math.max(3, layout.cornerRadius - 2).toFixed(1)
      );
    }
    if (svgPhotoImageRef.current) {
      if (isPhotoSign) {
        svgPhotoImageRef.current.style.display = '';
        if (svgPhotoImageRef.current.getAttribute('href') !== (sign.photoUrl || '')) {
          svgPhotoImageRef.current.setAttribute('href', sign.photoUrl || '');
        }
        svgPhotoImageRef.current.setAttribute('x', (-imgW / 2).toFixed(1));
        svgPhotoImageRef.current.setAttribute('y', (-imgH / 2).toFixed(1));
        svgPhotoImageRef.current.setAttribute('width', imgW.toFixed(1));
        svgPhotoImageRef.current.setAttribute('height', imgH.toFixed(1));
      } else {
        svgPhotoImageRef.current.style.display = 'none';
      }
    }
    if (svgSignIconGroupRef.current && svgSignIconBgRef.current && svgSignIconTextRef.current) {
      if (!isPhotoSign && signMeta && signLayout) {
        const ix = -activeCardW / 2 + signLayout.padX;
        const iy = -signLayout.iconSize / 2;
        svgSignIconGroupRef.current.style.display = '';
        svgSignIconGroupRef.current.setAttribute('transform', `translate(${ix.toFixed(1)}, ${iy.toFixed(1)})`);
        svgSignIconBgRef.current.setAttribute('width', signLayout.iconSize.toFixed(1));
        svgSignIconBgRef.current.setAttribute('height', signLayout.iconSize.toFixed(1));
        svgSignIconBgRef.current.setAttribute('rx', (7 * sc).toFixed(1));
        svgSignIconBgRef.current.setAttribute('fill', signMeta.badgeBg);
        svgSignIconTextRef.current.setAttribute('x', (signLayout.iconSize / 2).toFixed(1));
        svgSignIconTextRef.current.setAttribute('y', (signLayout.iconSize / 2 + 1).toFixed(1));
        svgSignIconTextRef.current.setAttribute('font-size', Math.round(16 * sc).toFixed(0));
        svgSignIconTextRef.current.textContent = signMeta.icon;
      } else {
        svgSignIconGroupRef.current.style.display = 'none';
      }
    }

    // Distance badge
    if (svgPhotoDistGroupRef.current && svgPhotoDistBgRef.current && svgPhotoDistTextRef.current) {
      const badgeFontSize = Math.max(9, 11 * sc);
      const bw = distLabel.length * badgeFontSize * 0.62 + 12 * sc;
      const bh = badgeFontSize + 8 * sc;
      const bx = signLayout
        ? -activeCardW / 2 + signLayout.padX + signLayout.iconSize + 10 * sc
        : -layout.width / 2 + pad + 6 * sc;
      const by = signLayout
        ? (showLabels && trimmedLabel ? activeCardH / 2 - signLayout.padY - bh + 3 * sc : -bh / 2)
        : -layout.height / 2 + pad + 6 * sc;
      svgPhotoDistGroupRef.current.style.display = '';
      svgPhotoDistGroupRef.current.setAttribute('transform', `translate(${bx.toFixed(1)}, ${by.toFixed(1)})`);
      svgPhotoDistBgRef.current.setAttribute('width', bw.toFixed(1));
      svgPhotoDistBgRef.current.setAttribute('height', bh.toFixed(1));
      svgPhotoDistBgRef.current.setAttribute('rx', (5 * sc).toFixed(1));
      svgPhotoDistTextRef.current.setAttribute('x', (bw / 2).toFixed(1));
      svgPhotoDistTextRef.current.setAttribute('y', (bh / 2).toFixed(1));
      svgPhotoDistTextRef.current.setAttribute('font-size', badgeFontSize.toFixed(1));
      svgPhotoDistTextRef.current.textContent = distLabel;
    }

    // Photo / Sign label (controlled by global Show Photo Labels)
    if (svgPhotoLabelGroupRef.current && svgPhotoLabelBgRef.current && svgPhotoLabelTextRef.current) {
      if (showLabels && trimmedLabel.length > 0) {
        const labelFontSize = signLayout ? signLayout.fontSize : Math.max(10, 12 * sc);
        const maxW = signLayout
          ? Math.max(30, activeCardW - signLayout.padX * 2 - signLayout.iconSize - 10 * sc)
          : Math.max(40, layout.width - pad * 2 - 12 * sc);
        const lw = Math.min(maxW, trimmedLabel.length * labelFontSize * 0.58 + 14 * sc);
        const lh = labelFontSize + 8 * sc;
        const lx = signLayout
          ? -activeCardW / 2 + signLayout.padX + signLayout.iconSize + 10 * sc
          : -lw / 2;
        const ly = signLayout
          ? -activeCardH / 2 + signLayout.padY - 2 * sc
          : layout.height / 2 - pad - lh - 6 * sc;
        svgPhotoLabelGroupRef.current.style.display = '';
        svgPhotoLabelGroupRef.current.setAttribute('transform', `translate(${lx.toFixed(1)}, ${ly.toFixed(1)})`);
        svgPhotoLabelBgRef.current.setAttribute('width', lw.toFixed(1));
        svgPhotoLabelBgRef.current.setAttribute('height', lh.toFixed(1));
        svgPhotoLabelBgRef.current.setAttribute('rx', (6 * sc).toFixed(1));
        svgPhotoLabelTextRef.current.setAttribute('x', (lw / 2).toFixed(1));
        svgPhotoLabelTextRef.current.setAttribute('y', (lh / 2).toFixed(1));
        svgPhotoLabelTextRef.current.setAttribute('font-size', labelFontSize.toFixed(1));
        svgPhotoLabelTextRef.current.textContent = trimmedLabel;
      } else {
        svgPhotoLabelGroupRef.current.style.display = 'none';
      }
    }

    const showLeader =
      layout.anchorX !== null &&
      layout.anchorY !== null &&
      layout.leaderOpacity > 0.01;
    if (svgPhotoLeaderRef.current) {
      if (showLeader) {
        const ax = layout.anchorX!;
        const ay = layout.anchorY!;
        const cx1 = ax;
        const cy1 = ay - 20 * scaleRef.current;
        const cx2 = layout.centerX;
        const cy2 = lerpCoord(ay - 30 * scaleRef.current, layout.centerY, 0.5);
        svgPhotoLeaderRef.current.setAttribute(
          'd',
          `M ${ax.toFixed(1)} ${ay.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${layout.centerX.toFixed(1)} ${layout.centerY.toFixed(1)}`
        );
        svgPhotoLeaderRef.current.setAttribute('opacity', layout.leaderOpacity.toFixed(3));
        svgPhotoLeaderRef.current.style.display = '';
      } else {
        svgPhotoLeaderRef.current.style.display = 'none';
      }
    }
    if (svgPhotoAnchorDotRef.current) {
      if (showLeader) {
        svgPhotoAnchorDotRef.current.setAttribute('cx', layout.anchorX!.toFixed(1));
        svgPhotoAnchorDotRef.current.setAttribute('cy', layout.anchorY!.toFixed(1));
        svgPhotoAnchorDotRef.current.setAttribute('opacity', layout.leaderOpacity.toFixed(3));
        svgPhotoAnchorDotRef.current.style.display = '';
      } else {
        svgPhotoAnchorDotRef.current.style.display = 'none';
      }
    }
    if (svgPhotoShadowRef.current) {
      if (showLeader) {
        svgPhotoShadowRef.current.setAttribute('cx', layout.anchorX!.toFixed(1));
        svgPhotoShadowRef.current.setAttribute('cy', layout.anchorY!.toFixed(1));
        svgPhotoShadowRef.current.setAttribute('rx', (4 * scaleRef.current).toFixed(1));
        svgPhotoShadowRef.current.setAttribute('ry', (2 * scaleRef.current).toFixed(1));
        svgPhotoShadowRef.current.setAttribute('opacity', layout.leaderOpacity.toFixed(3));
        svgPhotoShadowRef.current.style.display = '';
      } else {
        svgPhotoShadowRef.current.style.display = 'none';
      }
    }
  };

  function lerpCoord(a: number, b: number, t: number): number {
    return a + (b - a) * t;
  }

  // Single Authoritative Playback Clock imperative handle
  useImperativeHandle(ref, () => ({
    getProjectedPoint: (lng: number, lat: number) => {
      const map = mapRef.current;
      if (!map) return null;
      if (getCameraClipW(map, lng, lat, 0) <= 0.05) return null;
      const p = map.project([lng, lat]);
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
      return { x: p.x, y: p.y };
    },
    waitForExportReady: (timeoutMs: number = 15000) => {
      return new Promise<void>((resolve, reject) => {
        const map = mapRef.current;
        if (!map) {
          reject(new Error('Export map instance is not initialized.'));
          return;
        }
        let settled = false;
        let timerId: ReturnType<typeof setTimeout> | null = null;

        const cleanup = () => {
          if (timerId !== null) {
            clearTimeout(timerId);
            timerId = null;
          }
          map.off('idle', checkReady);
          map.off('render', checkReady);
          map.off('sourcedata', checkReady);
          map.off('data', checkReady);
        };

        const finishReady = () => {
          if (settled) return;
          settled = true;
          cleanup();
          requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve());
          });
        };

        const checkReady = () => {
          if (settled) return;
          if (map.isStyleLoaded() && map.areTilesLoaded() && map.loaded()) {
            finishReady();
          }
        };

        timerId = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          if (map.isStyleLoaded() && map.areTilesLoaded()) {
            resolve();
          } else {
            reject(new Error('Timed out waiting for map tiles and terrain to finish loading.'));
          }
        }, timeoutMs);

        map.on('idle', checkReady);
        map.on('render', checkReady);
        map.on('sourcedata', checkReady);
        map.on('data', checkReady);
        map.triggerRepaint();
        checkReady();
      });
    },
    updatePlaybackFrame: (params: PlaybackFrameParams) => {
      const map = mapRef.current;
      if (!map || !routesRef.current[0]?.points?.length) return;

      const progress = Math.max(0, Math.min(1, params.progress));
      progressRef.current = progress;

      const isPlaybackActive = Boolean(params.isPlaying || params.isQuickPreview);

      // 1. Coordinated ThreeMapLayer update
      if (threeMapLayerRef.current) {
        threeMapLayerRef.current.setProgress(progress);
        threeMapLayerRef.current.setContinuousRepaint(isPlaybackActive);
      }

      // Step check: if route step and not in quick preview, do not take over user's view
      if (currentStepRef.current === 'route' && !params.isQuickPreview) return;
      if (!isPlaybackActive && currentStepRef.current === 'signs') return;

      // Resolve camera settings
      const sortedBlocks = (cameraBlocksRef.current || []).slice().sort((a, b) => a.tRatio - b.tRatio);
      const activeBlock = sortedBlocks.filter((cb) => cb.tRatio <= progress).pop();
      const isFlyAlongPreset =
        cameraPresetRef.current === 'fly_along' ||
        (!cameraPresetRef.current &&
          (!activeBlock || (activeBlock.kind === 'follow' && activeBlock.followOrient === 'heading')));
      const effectiveMode =
        cameraPresetRef.current === 'whole_tour'
          ? 'still'
          : activeBlock
          ? activeBlock.kind
          : cameraPresetRef.current === 'fly_along'
          ? 'follow'
          : cameraModeRef.current || 'follow';
      const effectivePitch =
        cameraPresetRef.current === 'whole_tour'
          ? activeBlock?.pitch ?? (tiltRef.current !== 0 ? tiltRef.current : 10)
          : activeBlock
          ? activeBlock.pitch
          : tiltRef.current !== 0
          ? tiltRef.current
          : isFlyAlongPreset
          ? 50
          : 0;
      const rawEffectiveZoom =
        cameraPresetRef.current === 'whole_tour'
          ? activeBlock?.zoom ?? followZoomRef.current
          : activeBlock
          ? activeBlock.zoom
          : followZoomRef.current;
      const effectiveZoom = isFlyAlongPreset
        ? clampFlyAlongZoom(rawEffectiveZoom)
        : (rawEffectiveZoom !== undefined ? rawEffectiveZoom : 8);
      const effectiveRotate = activeBlock?.rotateOffset ?? rotateOffsetRef.current;
      const effectiveFollowOrient =
        activeBlock?.followOrient ?? (isFlyAlongPreset ? 'heading' : followOrientRef.current);
      const effectiveDistKm = activeBlock?.distanceKm ?? distanceKmRef.current ?? 2.3;
      const effectiveHeightKm = activeBlock?.heightKm ?? heightKmRef.current ?? 2.9;
      const effectiveOrbitDir =
        activeBlock?.orbitDirection ?? orbitDirectionRef.current ?? 'clockwise';

      const pts = routesRef.current[0].points;
      const snakeSample = getSmoothSnakePath(pts, progress);
      if (!snakeSample) return;

      if (cameraPresetRef.current !== 'whole_tour') {
        lastWholeTourKeyRef.current = '';
      }

      if (effectiveMode === 'still') {
        followBearingRef.current = null;
        followCenterRef.current = null;
        map.triggerRepaint();

        if (cameraPresetRef.current === 'whole_tour' && pts.length > 0) {
          applyWholeTourFraming(map, pts, effectivePitch, !isExportRef.current);
        } else if (activeBlock) {
          isProgrammaticCameraChangeRef.current = true;
          try {
            map.easeTo({
              center: activeBlock.center,
              zoom: activeBlock.zoom,
              pitch: activeBlock.pitch,
              bearing: activeBlock.bearing,
              duration: isPlaybackActive ? 120 : 0,
            });
          } finally {
            isProgrammaticCameraChangeRef.current = false;
          }
        }
      } else {
        const kinematics = threeMapLayerRef.current?.getKinematics(progress);
        const vehicleLngLat: [number, number] = kinematics
          ? [kinematics.worldPoint[0], kinematics.worldPoint[1]]
          : [snakeSample.tipPoint.lng, snakeSample.tipPoint.lat];

        if (effectiveMode === 'follow') {
          const sampled3D = kinematics
            ? threeMapLayerRef.current?.getSampledPathPoints()
            : undefined;
          const use3DRail = Boolean(sampled3D && sampled3D.length >= 2);
          const activePts = use3DRail ? sampled3D! : pts;
          const activeSegments = use3DRail ? undefined : canonicalRouteRef.current?.segments;
          const markerMercatorZ = kinematics ? kinematics.worldPoint[2] : 0;

          const glidePose = computeFlyAlongGlidePose({
            points: activePts,
            segments: activeSegments,
            timeline: params.timelineState ?? timelineStateRef.current,
            progress,
            markerLngLat: vehicleLngLat,
            markerMercatorZ,
            zoom: effectiveZoom,
            pitch: effectivePitch,
            followOrient: effectiveFollowOrient,
            rotateOffset: effectiveRotate,
            frame: frameRef.current,
          });

          followBearingRef.current = glidePose.bearing;
          followCenterRef.current = glidePose.center;
          lastFollowProgressRef.current = progress;

          isProgrammaticCameraChangeRef.current = true;
          try {
            const tethered = enforceSafeScreenTetherOnMap({
              map,
              center: glidePose.center,
              zoom: effectiveZoom,
              pitch: effectivePitch,
              bearing: glidePose.bearing,
              markerLngLat: vehicleLngLat,
              mercatorZ: markerMercatorZ,
              frame: frameRef.current,
            });
            followCenterRef.current = tethered.center;
          } finally {
            isProgrammaticCameraChangeRef.current = false;
          }
        } else if (effectiveMode === 'tripod') {
          const standOrigin: [number, number] = activeBlock
            ? activeBlock.center
            : [pts[0].lng, pts[0].lat];
          const dLng = vehicleLngLat[0] - standOrigin[0];
          const dLat = vehicleLngLat[1] - standOrigin[1];
          const swivelBearing = (Math.atan2(dLng, dLat) * 180) / Math.PI;
          const radPitch = Math.atan2(effectiveDistKm, effectiveHeightKm);
          const computedPitch = Math.min(80, Math.max(10, Math.round((radPitch * 180) / Math.PI)));

          isProgrammaticCameraChangeRef.current = true;
          try {
            map.jumpTo({
              center: [
                standOrigin[0] + dLng * 0.35,
                standOrigin[1] + dLat * 0.35,
              ],
              zoom: effectiveZoom,
              pitch: computedPitch,
              bearing: swivelBearing,
            });
          } finally {
            isProgrammaticCameraChangeRef.current = false;
          }
        } else if (effectiveMode === 'orbit') {
          let blockProgress = progress;
          if (activeBlock) {
            const activeIdx = sortedBlocks.indexOf(activeBlock);
            const nextBlock = sortedBlocks[activeIdx + 1];
            const startT = activeBlock.tRatio;
            const endT = nextBlock ? nextBlock.tRatio : 1;
            blockProgress = endT > startT ? (progress - startT) / (endT - startT) : 0;
          }
          const dirMult = effectiveOrbitDir === 'anticlockwise' ? -1 : 1;
          const orbitBearing = ((blockProgress * 360 * dirMult) % 360) + (activeBlock?.bearing || 0);

          isProgrammaticCameraChangeRef.current = true;
          try {
            map.jumpTo({
              center: vehicleLngLat,
              zoom: effectiveZoom,
              pitch: effectivePitch,
              bearing: orbitBearing,
            });
          } finally {
            isProgrammaticCameraChangeRef.current = false;
          }
        }
      }

      // Synchronize SVG Route Projection with the newly applied camera transform (reusing snakeSample)
      const activeRoute = routesRef.current[0];
      const isPlaneRoute = isPlaneTransportMode(activeRoute?.transportType);
      const hasFlightElevation = snakeSample.drawnPoints.some((p) => (p.ele || 0) > 0);
      const shouldHideSvgLine = isPlaneRoute
        ? shouldHidePlaneSvgRoute(activeRoute?.hideLine)
        : Boolean(activeRoute?.hideLine || (hasFlightElevation && isPlaybackActive));

      if (!shouldHideSvgLine) {
        const proj = computeOptionARouteProjection(
          map,
          snakeSample.drawnPoints,
          snakeSample.headingDeg
        );
        lastPlaybackProjectionRef.current = {
          routeId: activeRoute.id,
          progress,
          snakeSample,
          proj,
          shouldHideSvgLine: false,
        };
        if (svgPathWhiteRef.current) svgPathWhiteRef.current.setAttribute('d', proj.d);
        if (svgPathColorRef.current) svgPathColorRef.current.setAttribute('d', proj.d);
        if (svgStartDotRef.current) {
          if (proj.startDotPos) {
            svgStartDotRef.current.setAttribute('cx', proj.startDotPos[0].toFixed(1));
            svgStartDotRef.current.setAttribute('cy', proj.startDotPos[1].toFixed(1));
            svgStartDotRef.current.style.display = '';
          } else {
            svgStartDotRef.current.style.display = 'none';
          }
        }
        if (svgTipGroupRef.current) {
          if (proj.tipPos) {
            svgTipGroupRef.current.setAttribute(
              'transform',
              `translate(${proj.tipPos[0].toFixed(1)}, ${proj.tipPos[1].toFixed(1)}) rotate(${proj.headAngle.toFixed(1)})`
            );
            svgTipGroupRef.current.style.display = '';
          } else {
            svgTipGroupRef.current.style.display = 'none';
          }
        }
      } else {
        lastPlaybackProjectionRef.current = {
          routeId: activeRoute.id,
          progress,
          snakeSample,
          proj: { d: '', startDotPos: null, tipPos: null, headAngle: 0 },
          shouldHideSvgLine: true,
        };
        if (svgPathWhiteRef.current) svgPathWhiteRef.current.setAttribute('d', '');
        if (svgPathColorRef.current) svgPathColorRef.current.setAttribute('d', '');
        if (svgStartDotRef.current) svgStartDotRef.current.style.display = 'none';
        if (svgTipGroupRef.current) svgTipGroupRef.current.style.display = 'none';
      }

      applyImperativeStopMarkers(map);

      if (params.currentTime !== undefined) {
        latestLocalTimeRef.current = params.currentTime;
        applyImperativePhotoFrame(map, params.currentTime);
      }
    },
  }));

  const [viewSize, setViewSize] = useState({ w: 0, h: 0 });
  const [, setRenderTick] = useState(0);
  const [draggingPoint, setDraggingPoint] = useState<{ routeId: string; index: number } | null>(null);
  const [draggingShapingPoint, setDraggingShapingPoint] = useState<{
    fromStopId: string;
    toStopId: string;
    pointId: string;
  } | null>(null);
  const [freehandPreviewPts, setFreehandPreviewPts] = useState<{ lng: number; lat: number }[]>([]);
  const freehandStrokeRef = useRef<{
    active: boolean;
    fromStopId: string;
    toStopId: string;
    points: { lng: number; lat: number }[];
    lastScreenX: number;
    lastScreenY: number;
  } | null>(null);
  const activeFreeDrawSegmentRef = useRef(activeFreeDrawSegment);
  activeFreeDrawSegmentRef.current = activeFreeDrawSegment;
  const onFreeDrawAddPointRef = useRef(onFreeDrawAddPoint);
  onFreeDrawAddPointRef.current = onFreeDrawAddPoint;
  const onFreeDrawReplacePointsRef = useRef(onFreeDrawReplacePoints);
  onFreeDrawReplacePointsRef.current = onFreeDrawReplacePoints;
  const onFreeDrawUpdatePointRef = useRef(onFreeDrawUpdatePoint);
  onFreeDrawUpdatePointRef.current = onFreeDrawUpdatePoint;
  const [draggingStopId, setDraggingStopId] = useState<string | null>(null);
  const [draggingTitle, setDraggingTitle] = useState(false);
  const [draggingSignId, setDraggingSignId] = useState<string | null>(null);
  const [editingWaypoint, setEditingWaypoint] = useState<{ routeId: string; index: number } | null>(null);
  const didDragRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const hasPointerCaptureRef = useRef<boolean>(false);
  const fallbackCleanupRef = useRef<(() => void) | null>(null);

  // Component unmount / cleanup safety: remove fallback listeners and cancel dangling interactions
  useEffect(() => {
    return () => {
      if (fallbackCleanupRef.current) {
        fallbackCleanupRef.current();
        fallbackCleanupRef.current = null;
      }
      if (activePointerIdRef.current !== null) {
        activePointerIdRef.current = null;
        hasPointerCaptureRef.current = false;
        onCancelInteractionRef.current?.();
      }
    };
  }, []);

  // Fit bounds when explicitly requested (Show route in Route step menu)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitRouteRequested || fitRouteRequested.points.length === 0) return;
    let minLng = Infinity,
      minLat = Infinity,
      maxLng = -Infinity,
      maxLat = -Infinity;
    for (const p of fitRouteRequested.points) {
      if (p.lng < minLng) minLng = p.lng;
      if (p.lat < minLat) minLat = p.lat;
      if (p.lng > maxLng) maxLng = p.lng;
      if (p.lat > maxLat) maxLat = p.lat;
    }
    map.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding: 80, maxZoom: 15, duration: 800 }
    );
  }, [fitRouteRequested]);

  // Click handler for route waypoints to open accessible WaypointOptionsModal
  const handlePointClick = (routeId: string, ptIndex: number) => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    const route = routes.find((r) => r.id === routeId);
    if (!route) return;
    setEditingWaypoint({ routeId, index: ptIndex });
  };

  const handlePointDoubleClick = (routeId: string, ptIndex: number) => {
    const route = routes.find((r) => r.id === routeId);
    if (!route) return;
    const pt = route.points[ptIndex];
    const updatedPts = [...route.points];
    updatedPts[ptIndex] = { ...pt, sharpCorner: !pt.sharpCorner };
    onUpdateRouteRef.current?.({ ...route, points: updatedPts });
  };

  // Photon Place Search state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchPlace[]>([]);
  const [activeResultIdx, setActiveResultIdx] = useState(0);
  const [searchStatus, setSearchStatus] = useState<'idle' | 'busy' | 'none' | 'error'>('idle');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = workspaceRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setViewSize({
        w: entry.contentRect.width,
        h: entry.contentRect.height,
      });
      requestAnimationFrame(() => {
        mapRef.current?.resize();
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Initialize MapLibre instance
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      maxPitch: 80,
      style: {
        version: 8,
        sources: {},
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0b0c0e' } }],
      },
      center: [15, 50],
      zoom: 3.5,
      bearing: 0,
      pitch: 0,
      interactive: !isExportRef.current,
      pixelRatio: isExportRef.current ? (exportPixelRatio ?? 1) : undefined,
      attributionControl: isExportRef.current && !includeMapCredit ? false : { compact: true },
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });

    if (!isExportRef.current) {
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    }

    map.on('load', () => {
      map.resize();
    });
    requestAnimationFrame(() => {
      map.resize();
    });

    let rafId = 0;
    const triggerSync = () => {
      // Prevent redundant React re-renders during active playback (playback is already driven by currentTime or quick preview)
      if (isPlaybackActiveRef.current) return;
      applyImperativePhotoFrame(map, latestLocalTimeRef.current);
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          setRenderTick((n) => n + 1);
        });
      }
    };
    map.on('move', triggerSync);
    map.on('resize', triggerSync);

    map.on('click', (e) => {
      if (didDragRef.current) {
        didDragRef.current = false;
        return;
      }
      if (currentStepRef.current === 'route') {
        const activeDraw = activeFreeDrawSegmentRef.current;
        if (activeDraw && activeDraw.tool === 'click' && onFreeDrawAddPointRef.current) {
          onFreeDrawAddPointRef.current(activeDraw.fromStopId, activeDraw.toStopId, {
            lng: e.lngLat.lng,
            lat: e.lngLat.lat,
          });
          return;
        }
        const hasCanonicalStops =
          canonicalRouteRef.current?.stops && canonicalRouteRef.current.stops.length >= 2;
        if (!hasCanonicalStops && onAddPointRef.current) {
          onAddPointRef.current({ lng: e.lngLat.lng, lat: e.lngLat.lat });
        }
      } else if (currentStepRef.current === 'signs' && onAddSignRef.current) {
        onAddSignRef.current({
          id: `sign-${Date.now()}`,
          lng: e.lngLat.lng,
          lat: e.lngLat.lat,
          text: 'Waypoint',
          style: 'pin',
          triggerMode: 'onPassed',
          pauseSec: 1.5,
          size: 1,
        });
      }
    });

    const ensureThreeLayer = () => {
      if (!threeMapLayerRef.current) {
        threeMapLayerRef.current = new ThreeMapLayer({
          modelKind: mapTransportTo3DModel(routesRef.current[0]?.transportType),
          colorHex: routesRef.current[0]?.color || '#ff4d2e',
        });
      }
      if (!map.getLayer(threeMapLayerRef.current.id)) {
        try {
          map.addLayer(threeMapLayerRef.current);
        } catch (e) {
          console.warn('Failed to add ThreeMapLayer:', e);
        }
      }
      if (routesRef.current[0]?.points?.length) {
        threeMapLayerRef.current.setRoute(routesRef.current[0].points, routesRef.current[0].color);
        threeMapLayerRef.current.setProgress(progressRef.current);
      }
    };

    map.on('style.load', ensureThreeLayer);

    let exportReadyNotified = false;
    let exportReadyFallbackTimer: ReturnType<typeof setTimeout> | null = null;
    if (isExportRef.current) {
      const notifyExportReady = () => {
        if (exportReadyNotified) return;
        exportReadyNotified = true;
        if (exportReadyFallbackTimer) {
          clearTimeout(exportReadyFallbackTimer);
          exportReadyFallbackTimer = null;
        }
        onExportReadyRef.current?.();
      };
      map.once('load', notifyExportReady);
      map.once('style.load', notifyExportReady);
      exportReadyFallbackTimer = setTimeout(notifyExportReady, 3000);
    }

    const handleCameraUserChange = (
      e: maplibregl.MapLibreEvent<any>,
      changeType: 'zoom' | 'pitch' | 'rotate'
    ) => {
      // 1. Explicit programmatic update guard
      if (isProgrammaticCameraChangeRef.current) return;
      // 2. Do not interpret programmatic playback tracking as user edits
      if (isPlaybackActiveRef.current) return;
      // 3. Must be a genuine user gesture with a real original DOM event (MouseEvent, TouchEvent, etc.)
      if (!e || !e.originalEvent) return;
      // 4. Only listen for camera adjustments on the Camera step
      if (currentStepRef.current !== 'camera') return;
      if (!onMapCameraChangeRef.current) return;

      onMapCameraChangeRef.current({
        changeType,
        zoom: Math.round(map.getZoom() * 10) / 10,
        pitch: Math.round(map.getPitch()),
        bearing: Math.round(map.getBearing()),
        center: [map.getCenter().lng, map.getCenter().lat],
      });
    };
    map.on('zoomend', (e) => handleCameraUserChange(e, 'zoom'));
    map.on('pitchend', (e) => handleCameraUserChange(e, 'pitch'));
    map.on('rotateend', (e) => handleCameraUserChange(e, 'rotate'));

    mapRef.current = map;

    return () => {
      cancelAnimationFrame(rafId);
      if (exportReadyFallbackTimer) {
        clearTimeout(exportReadyFallbackTimer);
        exportReadyFallbackTimer = null;
      }
      if (threeMapLayerRef.current) {
        try {
          if (map.getLayer(threeMapLayerRef.current.id)) {
            map.removeLayer(threeMapLayerRef.current.id);
          }
        } catch (_) {}
        threeMapLayerRef.current = null;
      }
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Synchronize ThreeMapLayer with route geometry and model configuration
  useEffect(() => {
    if (threeMapLayerRef.current && routes[0]?.points?.length) {
      const activeKind = mapTransportTo3DModel(routes[0].transportType);
      threeMapLayerRef.current.setModelKind(activeKind);
      threeMapLayerRef.current.setRoute(routes[0].points, routes[0].color || '#ff4d2e');
      threeMapLayerRef.current.setProgress(progressRef.current);
      mapRef.current?.triggerRepaint();
    }
  }, [routes]);

  // Quick Preview camera lock (interaction lock while preview is active)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (isQuickPreviewActive) {
      map.dragPan.disable();
      map.scrollZoom.disable();
      map.boxZoom.disable();
      map.dragRotate.disable();
      map.keyboard.disable();
      map.doubleClickZoom.disable();
      map.touchZoomRotate.disable();
    } else {
      map.dragPan.enable();
      map.scrollZoom.enable();
      map.boxZoom.enable();
      map.dragRotate.enable();
      map.keyboard.enable();
      map.doubleClickZoom.enable();
      map.touchZoomRotate.enable();
    }
  }, [isQuickPreviewActive]);

  // Dynamically build and apply the exact map style JSON whenever theme or map options change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;

    buildMapStyle({
      mapStyle: themeId,
      mapLabels,
      terrain: false,
      regions,
      labelLang,
    })
      .then((styleJson) => {
        if (!cancelled && mapRef.current) {
          mapRef.current.setStyle(styleJson, { diff: false });
        }
      })
      .catch((err) => console.error('Failed to build map style:', err));

    return () => {
      cancelled = true;
    };
  }, [themeId, mapLabels, regions, labelLang]);

  // Fit map when a GPX route with many points is imported
  const prevPointsCountRef = useRef(0);
  useEffect(() => {
    const map = mapRef.current;
    const allPts = routes.flatMap((r) => r.points);
    if (map && allPts.length > 5 && prevPointsCountRef.current <= 5) {
      let minLng = Infinity,
        minLat = Infinity,
        maxLng = -Infinity,
        maxLat = -Infinity;
      for (const p of allPts) {
        if (p.lng < minLng) minLng = p.lng;
        if (p.lat < minLat) minLat = p.lat;
        if (p.lng > maxLng) maxLng = p.lng;
        if (p.lat > maxLat) maxLat = p.lat;
      }
      map.fitBounds(
        [
          [minLng, minLat],
          [maxLng, maxLat],
        ],
        { padding: 80, maxZoom: 15, duration: 800 }
      );
    }
    prevPointsCountRef.current = allPts.length;
  }, [routes]);

  // Smoothly pan & fly to destination preview whenever the user enters a destination
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !destinationPreview) return;
    map.flyTo({
      center: [destinationPreview.lng, destinationPreview.lat],
      zoom: Math.max(map.getZoom(), 11),
      duration: 1200,
      essential: true,
    });
  }, [destinationPreview]);

  // Camera tracking during idle, paused, preset changes & scrubbing (follow, still, tripod, orbit, + cameraBlocks)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !routes[0]?.points?.length) return;

    // Correction A: During active continuous playback (Timeline or Quick Route Preview),
    // updatePlaybackFrame() is the single authoritative writer for camera state, vehicle kinematics,
    // and SVG route projection. Disable this passive React effect while active playback is running.
    if (isPlaying || (isQuickPreviewActive && (isQuickPreviewPlaying ?? true))) {
      return;
    }

    const effectiveProgress =
      routeProgress !== undefined && Number.isFinite(routeProgress)
        ? Math.min(1, Math.max(0, routeProgress))
        : isQuickPreviewActive && quickPreviewProgress !== undefined
        ? Math.min(1, Math.max(0, quickPreviewProgress))
        : (duration && duration > 0 && currentTime !== undefined
          ? Math.min(1, Math.max(0, currentTime / duration))
          : 1);
    progressRef.current = effectiveProgress;

    // Single-pass synchronization: update ThreeMapLayer kinematics alongside camera
    if (threeMapLayerRef.current && routes[0]?.points?.length) {
      threeMapLayerRef.current.setProgress(effectiveProgress);
    }

    const didCameraPresetChange = prevCameraPresetRef.current !== cameraPreset;
    prevCameraPresetRef.current = cameraPreset;
    const didZoomChange =
      prevFollowZoomRef.current !== followZoom ||
      prevWholeTourZoomOffsetRef.current !== wholeTourZoomOffset;
    prevFollowZoomRef.current = followZoom;
    prevWholeTourZoomOffsetRef.current = wholeTourZoomOffset;

    // In route step, allow camera tracking when Quick Route Preview is active,
    // when the user just switched the camera preset, or when the user adjusts zoom;
    // exit early only during manual route editing
    if (currentStep === 'route' && !isQuickPreviewActive && !didCameraPresetChange && !didZoomChange) return;
    if (!isPlaybackActive && currentStep === 'signs') return;

    // Check if a timeline cameraBlock overrides the mode at this playhead ratio
    const sortedBlocks = cameraBlocks.slice().sort((a, b) => a.tRatio - b.tRatio);
    const activeBlock = sortedBlocks.filter((cb) => cb.tRatio <= effectiveProgress).pop();
    const isFlyAlongPreset = cameraPreset === 'fly_along' || (!cameraPreset && (!activeBlock || (activeBlock.kind === 'follow' && activeBlock.followOrient === 'heading')));
    const effectiveMode = cameraPreset === 'whole_tour'
      ? 'still'
      : (activeBlock ? activeBlock.kind : (cameraPreset === 'fly_along' ? 'follow' : (cameraMode || 'follow')));
    const effectivePitch = cameraPreset === 'whole_tour'
      ? (activeBlock?.pitch ?? (tilt !== 0 ? tilt : 10))
      : (activeBlock ? activeBlock.pitch : (tilt !== 0 ? tilt : (isFlyAlongPreset ? 50 : 0)));
    const rawEffectiveZoom = cameraPreset === 'whole_tour'
      ? (activeBlock?.zoom ?? followZoom)
      : (activeBlock ? activeBlock.zoom : followZoom);
    const effectiveZoom = isFlyAlongPreset
      ? clampFlyAlongZoom(rawEffectiveZoom)
      : (rawEffectiveZoom !== undefined ? rawEffectiveZoom : 8);
    const effectiveRotate = activeBlock?.rotateOffset ?? rotateOffset;
    const effectiveFollowOrient = activeBlock?.followOrient ?? (isFlyAlongPreset ? 'heading' : followOrient);
    const effectiveDistKm = activeBlock?.distanceKm ?? distanceKm ?? 2.3;
    const effectiveHeightKm = activeBlock?.heightKm ?? heightKm ?? 2.9;
    const effectiveOrbitDir = activeBlock?.orbitDirection ?? orbitDirection ?? 'clockwise';

    const pts = routes[0].points;

    // Reset Whole Tour cache when leaving Whole Tour so returning triggers fitBounds immediately
    if (cameraPreset !== 'whole_tour') {
      lastWholeTourKeyRef.current = '';
    }

    if (effectiveMode === 'still') {
      followBearingRef.current = null;
      followCenterRef.current = null;
      mapRef.current?.triggerRepaint();
      if (cameraPreset === 'whole_tour' && pts.length > 0) {
        applyWholeTourFraming(map, pts, effectivePitch, !isExport);
        return;
      }

      if (activeBlock) {
        isProgrammaticCameraChangeRef.current = true;
        try {
          map.easeTo({
            center: activeBlock.center,
            zoom: activeBlock.zoom,
            pitch: activeBlock.pitch,
            bearing: activeBlock.bearing,
            duration: isPlaybackActive ? 120 : 0,
          });
        } finally {
          isProgrammaticCameraChangeRef.current = false;
        }
      }
      return;
    }

    const snakeSample = getSmoothSnakePath(pts, effectiveProgress);
    if (!snakeSample) return;

    const kinematics = threeMapLayerRef.current?.getKinematics(effectiveProgress);
    const vehicleLngLat: [number, number] = kinematics
      ? [kinematics.worldPoint[0], kinematics.worldPoint[1]]
      : [snakeSample.tipPoint.lng, snakeSample.tipPoint.lat];

    if (effectiveMode === 'follow') {
      const sampled3D = kinematics
        ? threeMapLayerRef.current?.getSampledPathPoints()
        : undefined;
      const use3DRail = Boolean(sampled3D && sampled3D.length >= 2);
      const activePts = use3DRail ? sampled3D! : pts;
      const activeSegments = use3DRail ? undefined : canonicalRouteRef.current?.segments;
      const markerMercatorZ = kinematics ? kinematics.worldPoint[2] : 0;

      const glidePose = computeFlyAlongGlidePose({
        points: activePts,
        segments: activeSegments,
        timeline: timelineState,
        progress: effectiveProgress,
        markerLngLat: vehicleLngLat,
        markerMercatorZ,
        zoom: effectiveZoom,
        pitch: effectivePitch,
        followOrient: effectiveFollowOrient,
        rotateOffset: effectiveRotate,
        frame: frameRef.current,
      });

      followBearingRef.current = glidePose.bearing;
      followCenterRef.current = glidePose.center;
      lastFollowProgressRef.current = effectiveProgress;

      isProgrammaticCameraChangeRef.current = true;
      try {
        const tethered = enforceSafeScreenTetherOnMap({
          map,
          center: glidePose.center,
          zoom: effectiveZoom,
          pitch: effectivePitch,
          bearing: glidePose.bearing,
          markerLngLat: vehicleLngLat,
          mercatorZ: markerMercatorZ,
          frame: frameRef.current,
        });
        followCenterRef.current = tethered.center;
      } finally {
        isProgrammaticCameraChangeRef.current = false;
      }
    } else {
      followBearingRef.current = null;
      followCenterRef.current = null;
    }

    if (effectiveMode === 'tripod') {
      // Tripod stands in one spot and turns to watch the vehicle go by
      const standOrigin: [number, number] = activeBlock
        ? activeBlock.center
        : [pts[0].lng, pts[0].lat];
      const dLng = vehicleLngLat[0] - standOrigin[0];
      const dLat = vehicleLngLat[1] - standOrigin[1];
      const swivelBearing = (Math.atan2(dLng, dLat) * 180) / Math.PI;

      // Pitch angle calculated from height and distance
      const radPitch = Math.atan2(effectiveDistKm, effectiveHeightKm);
      const computedPitch = Math.min(80, Math.max(10, Math.round((radPitch * 180) / Math.PI)));

      isProgrammaticCameraChangeRef.current = true;
      try {
        map.easeTo({
          center: [
            standOrigin[0] + dLng * 0.35,
            standOrigin[1] + dLat * 0.35,
          ],
          zoom: effectiveZoom,
          pitch: computedPitch,
          bearing: swivelBearing,
          duration: isPlaybackActive ? 100 : 0,
        });
      } finally {
        isProgrammaticCameraChangeRef.current = false;
      }
    } else if (effectiveMode === 'orbit') {
      // Circles the vehicle once over the length of this camera block
      let blockProgress = effectiveProgress;
      if (activeBlock) {
        const activeIdx = sortedBlocks.indexOf(activeBlock);
        const nextBlock = sortedBlocks[activeIdx + 1];
        const startT = activeBlock.tRatio;
        const endT = nextBlock ? nextBlock.tRatio : 1;
        blockProgress = endT > startT ? (effectiveProgress - startT) / (endT - startT) : 0;
      }
      const dirMult = effectiveOrbitDir === 'anticlockwise' ? -1 : 1;
      const orbitBearing = ((blockProgress * 360 * dirMult) % 360) + (activeBlock?.bearing || 0);

      isProgrammaticCameraChangeRef.current = true;
      try {
        map.easeTo({
          center: vehicleLngLat,
          zoom: effectiveZoom,
          pitch: effectivePitch,
          bearing: orbitBearing,
          duration: isPlaybackActive ? 100 : 0,
        });
      } finally {
        isProgrammaticCameraChangeRef.current = false;
      }
    }
  }, [
    currentTime,
    duration,
    routeProgress,
    timelineState,
    isQuickPreviewActive,
    isQuickPreviewPlaying,
    quickPreviewProgress,
    cameraMode,
    followOrient,
    followZoom,
    wholeTourZoomOffset,
    tilt,
    lookAhead,
    distanceKm,
    heightKm,
    orbitDirection,
    cameraBlocks,
    isPlaying,
    routes,
    rotateOffset,
    currentStep,
    cameraPreset,
    aspect,
    aspectRatio,
    viewSize.w,
    viewSize.h,
  ]);

  // Trigger map resize when aspect ratio changes
  useEffect(() => {
    const timer = setTimeout(() => {
      if (mapRef.current) {
        mapRef.current.resize();
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [aspect, aspectRatio]);

  // Photon Place Search keyboard shortcut `/` and click outside
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        e.key !== '/' ||
        e.metaKey ||
        e.ctrlKey ||
        target?.closest('input, textarea, select, [contenteditable="true"]')
      )
        return;
      e.preventDefault();
      setSearchOpen(true);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!searchBoxRef.current?.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen || searchQuery.trim().length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setSearchStatus('busy');
      const c = mapRef.current?.getCenter();
      searchPhotonPlaces(searchQuery, c ? [c.lng, c.lat] : null, ctrl.signal)
        .then((res) => {
          setSearchResults(res);
          setActiveResultIdx(0);
          setSearchStatus(res.length ? 'idle' : 'none');
        })
        .catch((err) => {
          if (err.name !== 'AbortError') setSearchStatus('error');
        });
    }, 280);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [searchQuery, searchOpen]);

  const effectiveAspect = aspectRatio || aspect || '16:9';
  const [resW, resH] = getAspectRatioDims(effectiveAspect, size);
  const frame = isExport
    ? { x: 0, y: 0, width: viewSize.w || resW, height: viewSize.h || resH }
    : computeFrameRect(viewSize.w, viewSize.h, resW, resH);
  const scale = Math.min(frame.width, frame.height) / 1080 || 1;
  frameRef.current = frame;
  scaleRef.current = scale;

  // Preload photo aspect ratios cleanly in memory without modifying stored project data
  useEffect(() => {
    if (!signs) return;
    let cancelled = false;
    for (const s of signs) {
      if (s.style === 'photo' && s.photoUrl && !photoAspectCacheRef.current.has(s.id)) {
        const img = new Image();
        img.onload = () => {
          if (cancelled) return;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            photoAspectCacheRef.current.set(s.id, img.naturalWidth / img.naturalHeight);
            if (!isPlaybackActiveRef.current && mapRef.current) {
              applyImperativePhotoFrame(mapRef.current, currentTime ?? 0);
            }
          }
        };
        img.src = s.photoUrl;
      }
    }
    return () => {
      cancelled = true;
    };
  }, [signs]);

  // Sync imperative photo overlay when paused, scrubbed, or switching scenes/steps
  useEffect(() => {
    const map = mapRef.current;
    if (!map || isPlaybackActive) return;
    const tLocal =
      isQuickPreviewActive && quickPreviewProgress !== undefined && duration
        ? quickPreviewProgress * duration
        : currentTime ?? 0;
    applyImperativePhotoFrame(map, tLocal);
  }, [
    currentTime,
    duration,
    isQuickPreviewActive,
    quickPreviewProgress,
    photoSchedule,
    cameraPreset,
    currentStep,
    viewSize.w,
    viewSize.h,
    aspectRatio,
    isPlaybackActive,
    overlays?.showCompass,
    signs,
  ]);
  wholeTourFramingRef.current = {
    viewW: isExport ? viewSize.w || resW : viewSize.w,
    viewH: isExport ? viewSize.h || resH : viewSize.h,
    aspect: effectiveAspect,
    frame,
  };

  const handleSelectPlace = (place: SearchPlace) => {
    setSearchOpen(false);
    setSearchQuery('');
    setSearchResults([]);
    const map = mapRef.current;
    if (!map) return;

    const padding = {
      top: frame.y + 40,
      left: frame.x + 40,
      right: Math.max(40, viewSize.w - frame.x - frame.width + 40),
      bottom: Math.max(40, viewSize.h - frame.y - frame.height + 40),
    };
    const camOpts = {
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      duration: 1400,
    };

    if (place.bounds && place.bounds[0] !== place.bounds[2]) {
      const [w, s, e, n] = place.bounds;
      map.fitBounds(
        [
          [w, s],
          [e, n],
        ],
        { ...camOpts, padding, maxZoom: Math.max(PLACE_ZOOM[place.kind], 13) }
      );
    } else {
      const offset: [number, number] = [
        frame.x + frame.width / 2 - viewSize.w / 2,
        frame.y + frame.height / 2 - viewSize.h / 2,
      ];
      map.flyTo({
        ...camOpts,
        center: place.center,
        zoom: PLACE_ZOOM[place.kind],
        offset,
      });
    }

    const pinEl = document.createElement('div');
    pinEl.className = 'place-pin';
    pinEl.innerHTML = `<svg width="30" height="40" viewBox="0 0 30 40" aria-hidden="true"><ellipse cx="15" cy="38" rx="6" ry="2" fill="rgba(0,0,0,0.3)"/><path d="M15 1C7.3 1 1.5 6.8 1.5 14.2 1.5 24 15 37 15 37S28.5 24 28.5 14.2C28.5 6.8 22.7 1 15 1z" fill="#ffffff" stroke="#1b1f24" stroke-width="2"/><circle cx="15" cy="14" r="5" fill="#1b1f24"/></svg>`;
    const marker = new maplibregl.Marker({ element: pinEl, anchor: 'bottom' })
      .setLngLat(place.center)
      .addTo(map);
    setTimeout(() => pinEl.classList.add('leaving'), 4200);
    setTimeout(() => marker.remove(), 5000);
  };

  const map = mapRef.current;
  const hasQuery = searchQuery.trim().length >= 2;
  const visibleResults = hasQuery ? searchResults : [];
  const visibleStatus = hasQuery ? searchStatus : 'idle';

  const removeFallbackListeners = () => {
    if (fallbackCleanupRef.current) {
      fallbackCleanupRef.current();
      fallbackCleanupRef.current = null;
    }
  };

  const setupFallbackListeners = (targetPointerId: number) => {
    removeFallbackListeners();

    const handleWindowPointerMove = (ev: PointerEvent) => {
      if (ev.pointerId !== targetPointerId) return;
      performPointerMoveRef.current?.(ev.pointerId, ev.clientX, ev.clientY);
    };

    const handleWindowPointerUp = (ev: PointerEvent) => {
      if (ev.pointerId !== targetPointerId) return;
      performPointerUpRef.current?.(ev.pointerId);
    };

    const handleWindowPointerCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== targetPointerId) return;
      performPointerCancelRef.current?.(ev.pointerId);
    };

    window.addEventListener('pointermove', handleWindowPointerMove, true);
    window.addEventListener('pointerup', handleWindowPointerUp, true);
    window.addEventListener('pointercancel', handleWindowPointerCancel, true);

    fallbackCleanupRef.current = () => {
      window.removeEventListener('pointermove', handleWindowPointerMove, true);
      window.removeEventListener('pointerup', handleWindowPointerUp, true);
      window.removeEventListener('pointercancel', handleWindowPointerCancel, true);
    };
  };

  const startDragInteraction = (pointerId: number) => {
    // Centrally protect active pointer: do not overwrite an existing active pointer
    if (activePointerIdRef.current !== null) return;

    activePointerIdRef.current = pointerId;
    didDragRef.current = false;

    let captured = false;
    try {
      if (workspaceRef.current) {
        workspaceRef.current.setPointerCapture(pointerId);
        captured = workspaceRef.current.hasPointerCapture(pointerId);
      }
    } catch {
      captured = false;
    }
    hasPointerCaptureRef.current = captured;

    if (!captured) {
      setupFallbackListeners(pointerId);
    } else {
      removeFallbackListeners();
    }

    onStartInteraction?.();
    map?.dragPan.disable();
  };

  const performPointerMove = (pointerId: number, clientX: number, clientY: number) => {
    if (!map || !workspaceRef.current) return;
    if (
      !draggingPoint &&
      !draggingShapingPoint &&
      !freehandStrokeRef.current?.active &&
      !draggingSignId &&
      !draggingStopId &&
      !draggingTitle
    ) {
      return;
    }

    // Verify pointer identity matches the active drag
    if (activePointerIdRef.current === null || pointerId !== activePointerIdRef.current) {
      return;
    }

    if (!didDragRef.current) {
      didDragRef.current = true;
      onMoveInteraction?.();
    }

    const rect = workspaceRef.current.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const lngLat = map.unproject([x, y]);

    if (freehandStrokeRef.current?.active) {
      const stroke = freehandStrokeRef.current;
      const distPx = Math.hypot(x - stroke.lastScreenX, y - stroke.lastScreenY);
      if (distPx >= 6) {
        stroke.lastScreenX = x;
        stroke.lastScreenY = y;
        stroke.points.push({ lng: lngLat.lng, lat: lngLat.lat });
        setFreehandPreviewPts([...stroke.points]);
      }
    } else if (draggingShapingPoint) {
      onFreeDrawUpdatePointRef.current?.(
        draggingShapingPoint.fromStopId,
        draggingShapingPoint.toStopId,
        draggingShapingPoint.pointId,
        lngLat.lng,
        lngLat.lat
      );
    } else if (draggingPoint) {
      const route = routesRef.current.find((r) => r.id === draggingPoint.routeId);
      if (!route) return;
      const updatedPts = [...route.points];
      updatedPts[draggingPoint.index] = {
        ...updatedPts[draggingPoint.index],
        lng: lngLat.lng,
        lat: lngLat.lat,
      };
      onUpdateRouteRef.current?.({
        ...route,
        points: updatedPts,
      });
    } else if (draggingStopId && canonicalRouteRef.current?.stops) {
      const cr = canonicalRouteRef.current;
      const updatedStops = cr.stops.map((s) => {
        if (s.id === draggingStopId) {
          return {
            ...s,
            lng: lngLat.lng,
            lat: lngLat.lat,
          };
        }
        return s;
      });
      onUpdateCanonicalRouteRef.current?.({
        ...cr,
        status: 'stale',
        stops: updatedStops,
      });
    } else if (draggingTitle && overlaysRef.current) {
      const curFrame = frameRef.current;
      const pctX = curFrame.width > 0 ? ((x - curFrame.x) / curFrame.width) * 100 : 50;
      const pctY = curFrame.height > 0 ? ((y - curFrame.y) / curFrame.height) * 100 : 8;
      onUpdateOverlaysRef.current?.({
        ...overlaysRef.current,
        titleX: Math.round(Math.max(0, Math.min(100, pctX)) * 10) / 10,
        titleY: Math.round(Math.max(0, Math.min(100, pctY)) * 10) / 10,
      });
    } else if (draggingSignId && signsRef.current) {
      const sign = signsRef.current.find((s) => s.id === draggingSignId);
      if (!sign) return;
      onUpdateSignRef.current?.({
        ...sign,
        lng: lngLat.lng,
        lat: lngLat.lat,
      });
    }
  };

  const performPointerUp = (pointerId: number) => {
    // Only process if this pointer matches the active drag
    if (activePointerIdRef.current === null || pointerId !== activePointerIdRef.current) {
      return;
    }

    removeFallbackListeners();

    try {
      if (workspaceRef.current?.hasPointerCapture(pointerId)) {
        workspaceRef.current.releasePointerCapture(pointerId);
      }
    } catch {}

    hasPointerCaptureRef.current = false;
    activePointerIdRef.current = null;

    const wasDragging =
      draggingPoint !== null ||
      draggingShapingPoint !== null ||
      Boolean(freehandStrokeRef.current?.active) ||
      draggingSignId !== null ||
      draggingStopId !== null ||
      draggingTitle;
    const hadMoved = didDragRef.current;
    if (freehandStrokeRef.current?.active) {
      const stroke = freehandStrokeRef.current;
      freehandStrokeRef.current = null;
      setFreehandPreviewPts([]);
      map?.dragPan.enable();
      if (stroke.points.length >= 2 && map) {
        const center = map.getCenter();
        const zoom = map.getZoom();
        const metersPerPixel =
          (156543.03392 * Math.cos((center.lat * Math.PI) / 180)) / Math.pow(2, zoom);
        const toleranceMeters = Math.max(5, Math.min(250, metersPerPixel * 4));
        const simplified = simplifyPolyline(stroke.points, toleranceMeters);
        onFreeDrawReplacePointsRef.current?.(stroke.fromStopId, stroke.toStopId, simplified);
      } else if (stroke.points.length === 1) {
        onFreeDrawAddPointRef.current?.(stroke.fromStopId, stroke.toStopId, stroke.points[0]);
      }
    }
    if (draggingShapingPoint) {
      setDraggingShapingPoint(null);
      map?.dragPan.enable();
    }
    if (draggingPoint) {
      const route = routesRef.current.find((r) => r.id === draggingPoint.routeId);
      if (route && hadMoved) {
        onUpdateRouteRef.current?.({
          ...route,
          stats: calculateTrackStats(route.points),
        });
      }
      setDraggingPoint(null);
      map?.dragPan.enable();
    }
    if (draggingStopId) {
      setDraggingStopId(null);
      map?.dragPan.enable();
    }
    if (draggingTitle) {
      setDraggingTitle(false);
      map?.dragPan.enable();
    }
    if (draggingSignId) {
      setDraggingSignId(null);
      map?.dragPan.enable();
    }
    didDragRef.current = false;
    if (wasDragging) {
      onEndInteraction?.();
    }
  };

  const performPointerCancel = (pointerId: number) => {
    // Only process if this pointer matches the active drag
    if (activePointerIdRef.current === null || pointerId !== activePointerIdRef.current) {
      return;
    }

    removeFallbackListeners();

    try {
      if (workspaceRef.current?.hasPointerCapture(pointerId)) {
        workspaceRef.current.releasePointerCapture(pointerId);
      }
    } catch {}

    hasPointerCaptureRef.current = false;
    activePointerIdRef.current = null;

    const wasDragging =
      draggingPoint !== null ||
      draggingShapingPoint !== null ||
      Boolean(freehandStrokeRef.current?.active) ||
      draggingSignId !== null;
    if (freehandStrokeRef.current?.active) {
      freehandStrokeRef.current = null;
      setFreehandPreviewPts([]);
      map?.dragPan.enable();
    }
    if (draggingShapingPoint) {
      setDraggingShapingPoint(null);
      map?.dragPan.enable();
    }
    if (draggingPoint) {
      setDraggingPoint(null);
      map?.dragPan.enable();
    }
    if (draggingSignId) {
      setDraggingSignId(null);
      map?.dragPan.enable();
    }
    didDragRef.current = false;
    if (wasDragging) {
      onCancelInteraction?.();
    }
  };

  const performPointerMoveRef = useRef(performPointerMove);
  performPointerMoveRef.current = performPointerMove;
  const performPointerUpRef = useRef(performPointerUp);
  performPointerUpRef.current = performPointerUp;
  const performPointerCancelRef = useRef(performPointerCancel);
  performPointerCancelRef.current = performPointerCancel;

  const handleWorkspacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      e.button !== 0 ||
      currentStep !== 'route' ||
      !activeFreeDrawSegment ||
      activeFreeDrawSegment.tool !== 'freehand' ||
      !map ||
      !workspaceRef.current
    ) {
      return;
    }
    if (activePointerIdRef.current !== null) return;
    const rect = workspaceRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const lngLat = map.unproject([x, y]);
    freehandStrokeRef.current = {
      active: true,
      fromStopId: activeFreeDrawSegment.fromStopId,
      toStopId: activeFreeDrawSegment.toStopId,
      points: [{ lng: lngLat.lng, lat: lngLat.lat }],
      lastScreenX: x,
      lastScreenY: y,
    };
    setFreehandPreviewPts([{ lng: lngLat.lng, lat: lngLat.lat }]);
    startDragInteraction(e.pointerId);
  };

  const handleWorkspacePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasPointerCaptureRef.current) return;
    performPointerMove(e.pointerId, e.clientX, e.clientY);
  };

  const handleWorkspacePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasPointerCaptureRef.current) return;
    performPointerUp(e.pointerId);
  };

  const handleWorkspacePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasPointerCaptureRef.current) return;
    performPointerCancel(e.pointerId);
  };

  // Click on route line to insert a point in between (Help Step 1)
  const handleRouteLineClick = (e: React.MouseEvent<SVGPathElement>, route: Route) => {
    if (currentStep !== 'route' || !map || !workspaceRef.current || route.points.length < 2) return;
    e.stopPropagation();
    const rect = workspaceRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    const lngLat = map.unproject([clickX, clickY]);

    // Find closest segment [i, i+1] in screen space
    let bestSegIdx = 0;
    let bestDistSq = Infinity;
    for (let i = 0; i < route.points.length - 1; i++) {
      const a = map.project([route.points[i].lng, route.points[i].lat]);
      const b = map.project([route.points[i + 1].lng, route.points[i + 1].lat]);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((clickX - a.x) * dx + (clickY - a.y) * dy) / lenSq));
      const projX = a.x + t * dx;
      const projY = a.y + t * dy;
      const distSq = (clickX - projX) ** 2 + (clickY - projY) ** 2;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestSegIdx = i;
      }
    }

    const prevEle = route.points[bestSegIdx].ele;
    const nextEle = route.points[bestSegIdx + 1].ele;
    const interpEle =
      prevEle !== undefined && nextEle !== undefined ? Math.round((prevEle + nextEle) / 2) : prevEle;

    const updatedPts = [
      ...route.points.slice(0, bestSegIdx + 1),
      { lng: lngLat.lng, lat: lngLat.lat, ele: interpEle },
      ...route.points.slice(bestSegIdx + 1),
    ];
    onUpdateRouteRef.current?.({
      ...route,
      points: updatedPts,
      stats: calculateTrackStats(updatedPts),
    });
  };

  return (
    <div
      ref={workspaceRef}
      className={`workspace${currentStep === 'route' ? ' is-drawing' : ''}`}
      style={{ width: '100%', height: '100%' }}
      onPointerDown={handleWorkspacePointerDown}
      onPointerMove={handleWorkspacePointerMove}
      onPointerUp={handleWorkspacePointerUp}
      onPointerCancel={handleWorkspacePointerCancel}
      onLostPointerCapture={handleWorkspacePointerCancel}
    >
      <div ref={mapContainerRef} className="map" translate="no" />

      {/* 16:9 · 1920×1080 resolution pill at top center (matching all 4 snapshots) */}
      {!isExport && (
        <div className="absolute top-2.5 left-1/2 -translate-x-1/2 bg-[#16191ecc] text-[#8f96a0] text-[11px] font-mono font-medium px-3 py-1 rounded-full border border-[var(--border)] shadow-md pointer-events-none z-10 backdrop-blur-sm select-none">
          {effectiveAspect} · {resW}×{resH}
        </div>
      )}

      {/* Route SVG Overlay */}
      {viewSize.w > 0 && map && (
        <svg
          className="overlay notranslate"
          width={viewSize.w}
          height={viewSize.h}
          aria-hidden="true"
        >
          {routes.map((route) => {
            if (route.points.length === 0) return null;
            const isPrimaryActiveRoute = route === routes[0];
            const isContinuousPlayback = Boolean(
              isPlaying || (isQuickPreviewActive && (isQuickPreviewPlaying ?? true))
            );
            const cachedPlayback =
              isPrimaryActiveRoute &&
              isContinuousPlayback &&
              lastPlaybackProjectionRef.current &&
              lastPlaybackProjectionRef.current.routeId === route.id
                ? lastPlaybackProjectionRef.current
                : null;

            const rawProgress =
              duration && duration > 0 && currentTime !== undefined
                ? Math.min(1, Math.max(0, currentTime / duration))
                : 1;
            const offsetRatio =
              duration && duration > 0 && route.startOffsetSec
                ? Math.min(0.9, Math.max(0, route.startOffsetSec / duration))
                : 0;
            const progress = cachedPlayback
              ? cachedPlayback.progress
              : routeProgress !== undefined && Number.isFinite(routeProgress)
              ? Math.min(1, Math.max(0, routeProgress))
              : isQuickPreviewActive && quickPreviewProgress !== undefined
              ? Math.min(1, Math.max(0, quickPreviewProgress))
              : rawProgress <= offsetRatio
              ? 0
              : Math.min(1, (rawProgress - offsetRatio) / (1 - offsetRatio));

            const snakeSample = cachedPlayback
              ? cachedPlayback.snakeSample
              : getSmoothSnakePath(route.points, progress);
            if (!snakeSample) return null;

            const routePathProgress = resolveStaticRouteProgress(
              currentStep,
              Boolean(isQuickPreviewActive),
              progress
            );
            const routeSnakeSample = cachedPlayback
              ? cachedPlayback.snakeSample
              : routePathProgress === progress
              ? snakeSample
              : getSmoothSnakePath(route.points, routePathProgress);
            if (!routeSnakeSample) return null;

            const currentPoints = snakeSample.drawnPoints;
            const tipPtIdx = snakeSample.segmentIndex;

            // Resolve active leg transport & color at current tip index
            const sortedLegs = (route.legs || [])
              .slice()
              .sort((a, b) => a.fromPointIndex - b.fromPointIndex);
            const activeLeg = sortedLegs.filter((l) => l.fromPointIndex <= tipPtIdx).pop();
            const activeTransport = activeLeg ? activeLeg.transportType : route.transportType;
            const activeColor = activeLeg?.color || route.color || '#ff4d2e';

            const currentTransportStr = activeTransport || route.transportType || '';
            const isPlaneRoute = isPlaneTransportMode(currentTransportStr);
            const hasFlightElevation = currentPoints.some((p) => (p.ele || 0) > 0);
            const isPlaybackActive = Boolean(
              isPlaying ||
              isQuickPreviewActive ||
              (currentTime !== undefined && currentTime > 0 && currentStep !== 'route')
            );
            const shouldHideSvgLine = isPlaneRoute
              ? shouldHidePlaneSvgRoute(route.hideLine)
              : Boolean(route.hideLine || (hasFlightElevation && isPlaybackActive));

            const baseWidth =
              Number.isFinite(route.width) && (route.width as number) > 0
                ? (route.width as number)
                : 6;
            const strokeW = Math.max(2, baseWidth * scale);
            const dashArray = computeRouteDashArray(route.style, strokeW, route.gap, scale);

            // Perspective-safe near-plane frustum projection (Option A)
            // Reuse cached projection during continuous 60 Hz playback to prevent duplicate projection work
            // and prevent 30 Hz React state commits from overwriting newer imperative DOM attributes.
            const proj = cachedPlayback
              ? cachedPlayback.proj
              : computeOptionARouteProjection(map, currentPoints, snakeSample.headingDeg);
            const routeProj =
              routePathProgress === progress || cachedPlayback
                ? proj
                : computeOptionARouteProjection(
                    map,
                    routeSnakeSample.drawnPoints,
                    routeSnakeSample.headingDeg
                  );
            const d = routeProj.d;
            const startDotPos = routeProj.startDotPos;
            const tipPos = proj.tipPos;
            const headAngle = proj.headAngle;

            return (
              <g key={route.id}>
                {/* Draw Route Line unless hideLine is enabled or Air mode during playback (Requirement A) */}
                {d && !shouldHideSvgLine && (
                  <>
                    <path
                      ref={isPrimaryActiveRoute ? svgPathWhiteRef : undefined}
                      d={d}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={strokeW + 2 * scale}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={dashArray}
                      opacity={0.9}
                    />
                    <path
                      ref={isPrimaryActiveRoute ? svgPathColorRef : undefined}
                      d={d}
                      fill="none"
                      stroke={activeColor}
                      strokeWidth={strokeW}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={dashArray}
                      style={{
                        pointerEvents: currentStep === 'route' ? 'stroke' : 'none',
                        cursor: currentStep === 'route' ? 'copy' : 'default',
                      }}
                      onClick={(e) => handleRouteLineClick(e, route)}
                    />
                  </>
                )}
                {/* Start Dot (rendered only when start coordinate is in front of camera) */}
                {startDotPos && (
                  <circle
                    ref={isPrimaryActiveRoute ? svgStartDotRef : undefined}
                    cx={startDotPos[0]}
                    cy={startDotPos[1]}
                    r={Math.max(4, strokeW * 0.9)}
                    fill="#fff"
                    stroke={route.color || '#ff4d2e'}
                    strokeWidth={Math.max(2, strokeW * 0.45)}
                  />
                )}
                {/* Animated Vehicle / Symbol at Tip with SymbolScale & Multi-Leg transport */}
                {tipPos && !shouldHideSvgLine && (
                  <g
                    ref={isPrimaryActiveRoute ? svgTipGroupRef : undefined}
                    transform={`translate(${tipPos[0]}, ${tipPos[1]}) rotate(${headAngle})`}
                  >
                    {renderVehicleShape(
                      activeTransport,
                      activeColor,
                      (route.symbolScale || 1.0) * scale
                    )}
                  </g>
                )}
              </g>
            );
          })}

          {/* Signs, Photos & Waypoints (Oct 8 & 29 changelog) */}
          {signs &&
            (() => {
              const isStaticSignsEditing =
                currentStep === 'signs' &&
                !isPlaying &&
                !isPlaybackActive;

              const tabSigns = signs.filter((s) => (s.style === 'photo' ? Boolean(s.photoUrl) : true));
              const photoSigns = signs.filter((s) => s.style === 'photo' && s.photoUrl);
              const photoOrderById = new Map<string, number>();
              photoSigns.forEach((s, i) => photoOrderById.set(s.id, i + 1));

              // Group co-located signs/photos so multiple items at the same location fan out cleanly
              const clusterCounts = new Map<string, number>();
              const photoClusterOffsetById = new Map<string, { dx: number; dy: number }>();
              for (const s of tabSigns) {
                const key = `${s.lng.toFixed(4)},${s.lat.toFixed(4)}`;
                const idxInCluster = clusterCounts.get(key) || 0;
                clusterCounts.set(key, idxInCluster + 1);
                photoClusterOffsetById.set(s.id, {
                  dx: idxInCluster * 18 * scale,
                  dy: -idxInCluster * 14 * scale,
                });
              }

              // While editing in the Photos tab (not playing), show all photos & signs as static selectable markers.
              // During playback, both photos and signs animate sequentially via svgActivePhotoGroupRef.
              const visibleSigns = isStaticSignsEditing ? tabSigns : [];

              return visibleSigns.map((sign) => {
                if (getCameraClipW(map, sign.lng, sign.lat, 0) <= 0.05) return null;
                const p = map.project([sign.lng, sign.lat]);
                const signDragProps =
                  currentStep === 'signs'
                    ? {
                        style: { pointerEvents: 'all' as const, cursor: 'grab' },
                        onPointerDown: (e: React.PointerEvent) => {
                          e.stopPropagation();
                          if (activePointerIdRef.current !== null) {
                            return;
                          }
                          setDraggingSignId(sign.id);
                          startDragInteraction(e.pointerId);
                        },
                      }
                    : {};

                // Static draggable photo markers when editing in Photos tab
                if (sign.style === 'photo' && sign.photoUrl) {
                  const isSelected = selectedSignId === sign.id;
                  const photoNum = photoOrderById.get(sign.id) ?? 1;
                  const fan = photoClusterOffsetById.get(sign.id) || { dx: 0, dy: 0 };
                  const cardX = fan.dx;
                  const cardY = -65 * scale + fan.dy;
                  const cardScale = isSelected ? 1.15 : 1;

                  return (
                    <g
                      key={sign.id}
                      data-testid={`photo-map-marker-${sign.id}`}
                      transform={`translate(${p.x}, ${p.y})`}
                      {...signDragProps}
                      onPointerDown={(e) => {
                        onSelectSign?.(sign.id);
                        signDragProps.onPointerDown?.(e);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectSign?.(sign.id);
                      }}
                    >
                      <ellipse cx={0} cy={0} rx={5 * scale} ry={2.5 * scale} fill="rgba(0,0,0,0.4)" />
                      <path
                        d={`M 0 0 L ${cardX} ${cardY}`}
                        stroke={isSelected ? '#14b8a6' : '#ffffff'}
                        strokeWidth={isSelected ? 2.4 : 1.8}
                        strokeDasharray="3 3"
                        fill="none"
                      />
                      <circle
                        cx={0}
                        cy={0}
                        r={isSelected ? 5 : 3.5}
                        fill={isSelected ? '#14b8a6' : '#ffffff'}
                        stroke="#0f172a"
                        strokeWidth="1.5"
                      />
                      <g transform={`translate(${cardX}, ${cardY}) scale(${cardScale})`}>
                        <rect
                          x={-28 * scale}
                          y={-28 * scale}
                          width={56 * scale}
                          height={56 * scale}
                          rx={8 * scale}
                          fill="#ffffff"
                          stroke={isSelected ? '#14b8a6' : '#0f172a'}
                          strokeWidth={isSelected ? 3 : 2}
                        />
                        <image
                          href={sign.photoUrl}
                          x={-25 * scale}
                          y={-25 * scale}
                          width={50 * scale}
                          height={50 * scale}
                          preserveAspectRatio="xMidYMid slice"
                        />
                        {/* Number badge to distinguish photos and co-located stacks */}
                        <g transform={`translate(${22 * scale}, ${-22 * scale})`}>
                          <circle
                            cx={0}
                            cy={0}
                            r={9 * scale}
                            fill={isSelected ? '#14b8a6' : '#0f172a'}
                            stroke="#ffffff"
                            strokeWidth="1.5"
                          />
                          <text
                            x={0}
                            y={3.5 * scale}
                            textAnchor="middle"
                            fill={isSelected ? '#0f172a' : '#ffffff'}
                            fontSize={9.5 * scale}
                            fontWeight="800"
                            fontFamily="sans-serif"
                          >
                            {photoNum}
                          </text>
                        </g>
                      </g>
                    </g>
                  );
                }

                // Preset Signs: Camp, Start, Finish, Hotel, Pin, Text — same leader-card presentation as Photos
                const isSelectedSign = selectedSignId === sign.id;
                const signFan = photoClusterOffsetById.get(sign.id) || { dx: 0, dy: 0 };
                const signCardX = signFan.dx;
                const signCardY = -52 * scale + signFan.dy;
                const signCardScale = isSelectedSign ? 1.15 : 1;
                return (
                  <g
                    key={sign.id}
                    data-testid={`sign-map-marker-${sign.id}`}
                    transform={`translate(${p.x}, ${p.y})`}
                    {...signDragProps}
                    onPointerDown={(e) => {
                      onSelectSign?.(sign.id);
                      signDragProps.onPointerDown?.(e);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectSign?.(sign.id);
                    }}
                  >
                    <ellipse cx={0} cy={0} rx={5 * scale} ry={2.5 * scale} fill="rgba(0,0,0,0.4)" />
                    <path
                      d={`M 0 0 L ${signCardX} ${signCardY}`}
                      stroke={isSelectedSign ? '#14b8a6' : '#ffffff'}
                      strokeWidth={isSelectedSign ? 2.4 : 1.8}
                      strokeDasharray="3 3"
                      fill="none"
                    />
                    <circle
                      cx={0}
                      cy={0}
                      r={isSelectedSign ? 5 : 3.5}
                      fill={isSelectedSign ? '#14b8a6' : '#ffffff'}
                      stroke="#0f172a"
                      strokeWidth="1.5"
                    />
                    <g transform={`translate(${signCardX}, ${signCardY}) scale(${signCardScale})`}>
                      <rect
                        x={-22 * scale}
                        y={-22 * scale}
                        width={44 * scale}
                        height={44 * scale}
                        rx={8 * scale}
                        fill="#ffffff"
                        stroke={isSelectedSign ? '#14b8a6' : '#0f172a'}
                        strokeWidth={isSelectedSign ? 3 : 2}
                      />
                      {sign.style === 'camp' ? (
                        <g transform={`scale(${scale})`}>
                          <circle cx={0} cy={0} r={14} fill="#10b981" />
                          <polygon points="0,-7 -7,5 7,5" fill="#ffffff" />
                        </g>
                      ) : sign.style === 'start' ? (
                        <g transform={`scale(${scale})`}>
                          <circle cx={0} cy={0} r={14} fill="#3b82f6" />
                          <path d="M-5,6 V-6 L4,-2 L-5,2" fill="#ffffff" />
                        </g>
                      ) : sign.style === 'finish' ? (
                        <g transform={`scale(${scale})`}>
                          <circle cx={0} cy={0} r={14} fill="#f59e0b" />
                          <path d="M-5,6 V-6 H3 V0 H-5" fill="#ffffff" />
                        </g>
                      ) : sign.style === 'hotel' ? (
                        <g transform={`scale(${scale})`}>
                          <circle cx={0} cy={0} r={14} fill="#8b5cf6" />
                          <path d="M-6,3 H6 V6 H-6 Z M-5,-2 H-1 V3 H-5 Z" fill="#ffffff" />
                        </g>
                      ) : sign.style === 'text' ? (
                        <g transform={`scale(${scale})`}>
                          <circle cx={0} cy={0} r={14} fill="#0d9488" />
                          <text
                            x={0}
                            y={5}
                            textAnchor="middle"
                            fill="#ffffff"
                            fontSize={14}
                            fontWeight="800"
                            fontFamily="sans-serif"
                          >
                            T
                          </text>
                        </g>
                      ) : (
                        <g transform={`scale(${scale}) translate(0, 10)`}>
                          <path
                            d="M0 -22 C-6.5 -22 -11 -17 -11 -11 C-11 -3 0 0 0 0 C0 0 11 -3 11 -11 C11 -17 6.5 -22 0 -22 Z"
                            fill="#ff4d2e"
                            stroke="#1b1f24"
                            strokeWidth="1.5"
                          />
                          <circle cx={0} cy={-11} r={3.8} fill="#ffffff" />
                        </g>
                      )}
                      {sign.text && (
                        <text
                          x={0}
                          y={-28 * scale}
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize={Math.max(10, 11 * scale)}
                          fontWeight="bold"
                          stroke="#000000"
                          strokeWidth="3"
                          paintOrder="stroke"
                          className="pointer-events-none select-none font-sans"
                        >
                          {sign.text}
                        </text>
                      )}
                    </g>
                  </g>
                );
              });
            })()}
        </svg>
      )}

      {/* Video Frame Overlay, HUD Dashboard, & Anchor Points */}
      {viewSize.w > 0 && (
        <svg className="overlay" width={viewSize.w} height={viewSize.h} aria-hidden="true">
          {!isExport && (
            <>
              <path
                className="dim"
                fillRule="evenodd"
                d={`M0 0H${viewSize.w}V${viewSize.h}H0Z M${frame.x} ${frame.y}V${
                  frame.y + frame.height
                }H${frame.x + frame.width}V${frame.y}Z`}
              />
              <rect
                x={frame.x}
                y={frame.y}
                width={frame.width}
                height={frame.height}
                className="frame-outline"
              />
              <text className="frame-label" x={frame.x} y={frame.y - 8}>
                {effectiveAspect} · {resW}×{resH}
              </text>
            </>
          )}

          {/* Persistent Always-visible Photos & Signs during Whole Route & Fly Along */}
          {!isExport && (
            <g ref={svgAlwaysSignsGroupRef} data-testid="always-signs-overlay" style={{ display: 'none', pointerEvents: 'none' }}>
              {(() => {
                const alwaysSigns = getAlwaysVisibleSigns(signs);
                const clusterCounts = new Map<string, number>();
                return alwaysSigns.map((sign) => {
                  const key = `${sign.lng.toFixed(4)},${sign.lat.toFixed(4)}`;
                  const idxInCluster = clusterCounts.get(key) || 0;
                  clusterCounts.set(key, idxInCluster + 1);
                  const fanDx = idxInCluster * 18 * scale;
                  const fanDy = -idxInCluster * 14 * scale;

                  if (sign.style === 'photo' && sign.photoUrl) {
                    const cardX = fanDx;
                    const cardY = -65 * scale + fanDy;
                    return (
                      <g
                        key={`always-${sign.id}`}
                        data-always-sign-id={sign.id}
                        data-lng={sign.lng}
                        data-lat={sign.lat}
                        style={{ display: 'none' }}
                      >
                        <ellipse cx={0} cy={0} rx={5 * scale} ry={2.5 * scale} fill="rgba(0,0,0,0.4)" />
                        <path
                          d={`M 0 0 L ${cardX} ${cardY}`}
                          stroke="#ffffff"
                          strokeWidth="1.8"
                          strokeDasharray="3 3"
                          fill="none"
                        />
                        <circle cx={0} cy={0} r={3.5} fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />
                        <g transform={`translate(${cardX}, ${cardY})`}>
                          <rect
                            x={-28 * scale}
                            y={-28 * scale}
                            width={56 * scale}
                            height={56 * scale}
                            rx={8 * scale}
                            fill="#ffffff"
                            stroke="#0f172a"
                            strokeWidth="2"
                          />
                          <image
                            href={sign.photoUrl}
                            x={-25 * scale}
                            y={-25 * scale}
                            width={50 * scale}
                            height={50 * scale}
                            preserveAspectRatio="xMidYMid slice"
                          />
                        </g>
                      </g>
                    );
                  }

                  const cardX = fanDx;
                  const signMeta = getSignStyleMeta(sign.style);
                  const scheduledMatch = photoSchedule?.items.find((it) => it.sign.id === sign.id);
                  const distKm =
                    scheduledMatch?.routeDistanceKm ??
                    resolvePhotoRouteDistanceKm(
                      sign,
                      routes?.[0]?.points || [],
                      _totalRouteDistanceKm || 0
                    );
                  const distLabel = formatPhotoDistanceKm(distKm);
                  const nLayout = computeNormalAlwaysSignLayout(
                    scale,
                    distLabel,
                    sign.text,
                    overlays?.showPhotoLabels !== false
                  );
                  const cardY = nLayout.cardOffsetY + fanDy;
                  const half = nLayout.cardSize / 2;
                  return (
                    <g
                      key={`always-${sign.id}`}
                      data-always-sign-id={sign.id}
                      data-lng={sign.lng}
                      data-lat={sign.lat}
                      style={{ display: 'none' }}
                    >
                      <ellipse cx={0} cy={0} rx={5 * scale} ry={2.5 * scale} fill="rgba(0,0,0,0.4)" />
                      <path
                        d={`M 0 0 L ${cardX} ${cardY}`}
                        stroke="#ffffff"
                        strokeWidth="1.8"
                        strokeDasharray="3 3"
                        fill="none"
                      />
                      <circle cx={0} cy={0} r={3.5} fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />
                      <g transform={`translate(${cardX}, ${cardY})`}>
                        <rect
                          x={-half}
                          y={-half}
                          width={nLayout.cardSize}
                          height={nLayout.cardSize}
                          rx={nLayout.cornerRadius}
                          fill="#ffffff"
                          stroke="#0f172a"
                          strokeWidth="2"
                        />
                        <rect
                          x={-half + nLayout.pad}
                          y={-half + nLayout.pad}
                          width={nLayout.innerSize}
                          height={nLayout.innerSize}
                          rx={Math.max(2, nLayout.cornerRadius - 2)}
                          fill={signMeta.badgeBg}
                        />
                        <text
                          x={0}
                          y={1}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={Math.round(22 * scale)}
                        >
                          {signMeta.icon}
                        </text>
                        {distLabel && (
                          <g transform={`translate(0, ${-half - nLayout.distBadge.height / 2 - 4 * scale})`}>
                            <rect
                              x={-nLayout.distBadge.width / 2}
                              y={-nLayout.distBadge.height / 2}
                              width={nLayout.distBadge.width}
                              height={nLayout.distBadge.height}
                              rx={nLayout.distBadge.rx}
                              fill="rgba(15, 23, 42, 0.88)"
                              stroke="rgba(20, 184, 166, 0.7)"
                              strokeWidth="1"
                            />
                            <text
                              x={0}
                              y={0.5}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#ffffff"
                              fontSize={nLayout.distBadge.fontSize}
                              fontWeight="700"
                              fontFamily='"JetBrains Mono", monospace'
                            >
                              {distLabel}
                            </text>
                          </g>
                        )}
                        {nLayout.labelPill && (
                          <g transform={`translate(0, ${half + nLayout.labelPill.height / 2 + 4 * scale})`}>
                            <rect
                              x={-nLayout.labelPill.width / 2}
                              y={-nLayout.labelPill.height / 2}
                              width={nLayout.labelPill.width}
                              height={nLayout.labelPill.height}
                              rx={nLayout.labelPill.rx}
                              fill="rgba(15, 23, 42, 0.88)"
                              stroke="rgba(255, 255, 255, 0.25)"
                              strokeWidth="1"
                            />
                            <text
                              x={0}
                              y={0.5}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#ffffff"
                              fontSize={nLayout.labelPill.fontSize}
                              fontWeight="700"
                              fontFamily='"Inter", sans-serif'
                            >
                              {nLayout.labelPill.text}
                            </text>
                          </g>
                        )}
                      </g>
                    </g>
                  );
                });
              })()}
            </g>
          )}

          {/* Overlays HUD: Trip Title & Subtitle (Draggable Map Object) */}
          {!isExport && (
            <g ref={svgActivePhotoGroupRef} data-testid="active-photo-overlay" style={{ display: 'none', pointerEvents: 'none' }}>
              <defs>
                <clipPath id="active-photo-clip">
                  <rect ref={svgPhotoClipRectRef} x="-25" y="-25" width="50" height="50" rx="6" />
                </clipPath>
              </defs>
              <ellipse ref={svgPhotoShadowRef} cx="0" cy="0" rx="4" ry="2" fill="rgba(0,0,0,0.4)" />
              <path
                ref={svgPhotoLeaderRef}
                d="M 0 0 L 0 0"
                stroke="#ffffff"
                strokeWidth="2"
                strokeDasharray="4 3"
                fill="none"
              />
              <circle ref={svgPhotoAnchorDotRef} cx="0" cy="0" r="3.5" fill="#ffffff" stroke="#1b1f24" strokeWidth="1.2" />
              <g ref={svgPhotoCardGroupRef} transform="translate(0, 0)">
                <rect
                  ref={svgPhotoCardBgRef}
                  x="-28"
                  y="-28"
                  width="56"
                  height="56"
                  rx="8"
                  fill="#ffffff"
                  stroke="#1b1f24"
                  strokeWidth="2"
                />
                <image
                  ref={svgPhotoImageRef}
                  href=""
                  x="-25"
                  y="-25"
                  width="50"
                  height="50"
                  preserveAspectRatio="xMidYMid slice"
                  clipPath="url(#active-photo-clip)"
                />
                <g ref={svgSignIconGroupRef} style={{ display: 'none' }}>
                  <rect ref={svgSignIconBgRef} x="0" y="0" width="28" height="28" rx="7" fill="#134e4a" />
                  <text
                    ref={svgSignIconTextRef}
                    x="14"
                    y="15"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="16"
                  />
                </g>
                <g ref={svgPhotoDistGroupRef} style={{ display: 'none' }}>
                  <rect
                    ref={svgPhotoDistBgRef}
                    x="0"
                    y="0"
                    width="48"
                    height="18"
                    rx="5"
                    fill="rgba(15, 23, 42, 0.88)"
                    stroke="rgba(20, 184, 166, 0.7)"
                    strokeWidth="1"
                  />
                  <text
                    ref={svgPhotoDistTextRef}
                    x="24"
                    y="9"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#ffffff"
                    fontSize="11"
                    fontWeight="700"
                    fontFamily='"JetBrains Mono", monospace'
                  />
                </g>
                <g ref={svgPhotoLabelGroupRef} style={{ display: 'none' }}>
                  <rect
                    ref={svgPhotoLabelBgRef}
                    x="0"
                    y="0"
                    width="80"
                    height="22"
                    rx="6"
                    fill="rgba(15, 23, 42, 0.88)"
                    stroke="rgba(255, 255, 255, 0.25)"
                    strokeWidth="1"
                  />
                  <text
                    ref={svgPhotoLabelTextRef}
                    x="40"
                    y="11"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#ffffff"
                    fontSize="12"
                    fontWeight="700"
                    fontFamily='"Inter", sans-serif'
                  />
                </g>
              </g>
            </g>
          )}

          {!isExport && overlays?.title && (() => {
            const layout = computeTitleLayout(overlays, frame, scale);
            const fontSpec = resolveTitleFontSpec(overlays.titleFont);
            const titleColor = resolveTitleColor(overlays.titleColor);
            return (
              <g
                data-testid="draggable-title-hud"
                transform={`translate(${layout.originX}, ${layout.originY})`}
                style={{
                  pointerEvents: currentStep === 'overlays' || !isPlaying ? 'all' : 'none',
                  cursor: currentStep === 'overlays' || !isPlaying ? 'grab' : 'default',
                }}
                onPointerDown={(e) => {
                  if (currentStep !== 'overlays' && isPlaying) return;
                  e.stopPropagation();
                  if (activePointerIdRef.current !== null) return;
                  setDraggingTitle(true);
                  startDragInteraction(e.pointerId);
                }}
              >
                {/* Subtle dashed selection boundary when editing overlays */}
                {currentStep === 'overlays' && (
                  <rect
                    x={-8}
                    y={-4}
                    width={layout.boxWidth}
                    height={layout.boxHeight + 8}
                    rx="6"
                    fill="rgba(20, 184, 166, 0.08)"
                    stroke="rgba(20, 184, 166, 0.45)"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                  />
                )}
                <text
                  x={layout.centerX}
                  y={layout.titleBaselineY}
                  textAnchor="middle"
                  dominantBaseline="alphabetic"
                  fill={titleColor}
                  fontSize={layout.titleFontSize}
                  fontWeight={fontSpec.weight}
                  stroke="rgba(0, 0, 0, 0.85)"
                  strokeWidth={layout.titleStrokeWidth}
                  paintOrder="stroke"
                  fontFamily={fontSpec.fontFamily}
                >
                  {overlays.title}
                </text>
                {overlays.subtitle && (
                  <text
                    x={layout.centerX}
                    y={layout.subtitleBaselineY}
                    textAnchor="middle"
                    dominantBaseline="alphabetic"
                    fill={titleColor}
                    fontSize={layout.subtitleFontSize}
                    fontWeight="600"
                    opacity={0.88}
                    stroke="rgba(0, 0, 0, 0.85)"
                    strokeWidth={layout.subtitleStrokeWidth}
                    paintOrder="stroke"
                    fontFamily={fontSpec.fontFamily}
                  >
                    {overlays.subtitle}
                  </text>
                )}
              </g>
            );
          })()}

          {/* Overlays HUD: Live Animated Elevation Profile Chart */}
          {overlays?.showElevationProfile &&
            (() => {
              const pts = routes[0]?.points || [];
              const elePts = pts.filter((p) => p.ele !== undefined && Number.isFinite(p.ele));
              if (elePts.length < 2) return null;

              const progressRatio =
                routeProgress !== undefined && Number.isFinite(routeProgress)
                  ? Math.min(1, Math.max(0, routeProgress))
                  : isQuickPreviewActive && quickPreviewProgress !== undefined
                  ? Math.min(1, Math.max(0, quickPreviewProgress))
                  : (duration && duration > 0 && currentTime !== undefined
                    ? Math.min(1, Math.max(0, currentTime / duration))
                    : 1);
              const chartW = 240 * scale;
              const chartH = 44 * scale;
              const minE = Math.min(...elePts.map((p) => p.ele!));
              const maxE = Math.max(...elePts.map((p) => p.ele!));
              const spanE = Math.max(10, maxE - minE);

              const polyPoints = elePts
                .map((p, idx) => {
                  const x = (idx / (elePts.length - 1)) * chartW;
                  const y = chartH - ((p.ele! - minE) / spanE) * (chartH - 8) - 4;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');
              const areaPoints = `0,${chartH} ${polyPoints} ${chartW},${chartH}`;
              const cursorX = progressRatio * chartW;

              return (
                <g transform={`translate(${frame.x + 24}, ${frame.y + frame.height - 96 * scale})`}>
                  <rect
                    x="-8"
                    y="-8"
                    width={chartW + 16}
                    height={chartH + 16}
                    rx="6"
                    fill="rgba(15, 20, 25, 0.72)"
                    stroke="rgba(255, 255, 255, 0.14)"
                  />
                  <polygon points={areaPoints} fill={routes[0]?.color || '#ff4d2e'} opacity={0.28} />
                  <polyline
                    points={polyPoints}
                    fill="none"
                    stroke={routes[0]?.color || '#ff4d2e'}
                    strokeWidth="2"
                  />
                  <line
                    x1={cursorX}
                    y1={0}
                    x2={cursorX}
                    y2={chartH}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                    strokeDasharray="2 2"
                  />
                </g>
              );
            })()}

          {/* Overlays HUD: Distance, Speed, Altitude, Climb & Descent Telemetry (Oct 18 & 21 changelog) */}
          {!isExport && (overlays?.showDistance ||
            overlays?.showAltitude ||
            overlays?.showSpeed ||
            overlays?.showClimbDescent) &&
            (() => {
              const progressRatio =
                routeProgress !== undefined && Number.isFinite(routeProgress)
                  ? Math.min(1, Math.max(0, routeProgress))
                  : isQuickPreviewActive && quickPreviewProgress !== undefined
                  ? Math.min(1, Math.max(0, quickPreviewProgress))
                  : (duration && duration > 0 && currentTime !== undefined
                    ? Math.min(1, Math.max(0, currentTime / duration))
                    : 1);
              const pts = routes[0]?.points || [];
              const snake = getSmoothSnakePath(pts, progressRatio);
              const currIdx = snake ? snake.segmentIndex : 0;
              const currentPt = snake ? snake.tipPoint : pts[currIdx];
              const currentEle =
                currentPt?.ele !== undefined ? Math.round(currentPt.ele) : undefined;

              let currentGain = 0;
              let currentLoss = 0;
              for (let i = 1; i <= currIdx; i++) {
                const prevE = pts[i - 1].ele;
                const curE = pts[i].ele;
                if (prevE !== undefined && curE !== undefined) {
                  const diff = curE - prevE;
                  if (diff > 0) currentGain += diff;
                  else currentLoss += Math.abs(diff);
                }
              }

              const hudText = buildInfoCardTelemetryText({
                overlays,
                distanceKm: routes[0]?.stats?.distanceKm,
                avgSpeedKmh: routes[0]?.stats?.avgSpeedKmh,
                progressRatio,
                currentEleM: currentEle,
                currentGainM: currentGain,
                currentLossM: currentLoss,
              });
              if (!hudText) return null;

              const cardLayout = computeInfoCardLayout(hudText, scale, overlays?.infoCardScale);
              const cardOpacity = clampOverlayOpacity(overlays?.infoCardOpacity, 1.0);
              const themeColors = getHudThemeColors(overlays?.theme);
              const cardX = frame.x + 24 * scale;
              const cardY = frame.y + frame.height - 24 * scale - cardLayout.height;

              return (
                <g
                  transform={`translate(${cardX}, ${cardY})`}
                  opacity={cardOpacity}
                >
                  <rect
                    x={0}
                    y={0}
                    width={cardLayout.width}
                    height={cardLayout.height}
                    rx={cardLayout.cornerRadius}
                    fill={themeColors.bgFill}
                    stroke={themeColors.borderStroke}
                    strokeWidth={cardLayout.borderWidth}
                  />
                  <text
                    x={cardLayout.textX}
                    y={cardLayout.textY}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={themeColors.textFill}
                    fontSize={cardLayout.fontSize}
                    fontWeight="700"
                    fontFamily='"JetBrains Mono", monospace'
                  >
                    {hudText}
                  </text>
                </g>
              );
            })()}

          {/* Overlays HUD: Compass Rose */}
          {overlays?.showCompass && map && (
            <g transform={`translate(${frame.x + frame.width - 44 * scale}, ${frame.y + 44 * scale}) scale(${scale})`}>
              <circle
                cx="0"
                cy="0"
                r={22}
                fill="rgba(15, 20, 25, 0.7)"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <g transform={`rotate(${-map.getBearing()})`}>
                <polygon points="0,-16 5,0 -5,0" fill="#ff4d2e" />
                <polygon points="0,16 5,0 -5,0" fill="#ffffff" />
                <circle cx="0" cy="0" r="2" fill="#000000" />
              </g>
            </g>
          )}

          {/* Map Credit Watermark (Oct 30 changelog: can be left out of video) */}
          {!isExport && includeMapCredit !== false && (() => {
            const creditLayout = computeMapCreditLayout(mapCredit, frame, scale);
            return (
              <g pointerEvents="none">
                <rect
                  x={creditLayout.rectX}
                  y={creditLayout.rectY}
                  width={creditLayout.rectWidth}
                  height={creditLayout.rectHeight}
                  rx={creditLayout.borderRadius}
                  ry={creditLayout.borderRadius}
                  fill={creditLayout.backgroundColor}
                />
                <text
                  x={creditLayout.textX}
                  y={creditLayout.textY}
                  textAnchor="middle"
                  dominantBaseline="alphabetic"
                  fill={creditLayout.textColor}
                  fontSize={creditLayout.fontSize}
                  fontWeight="500"
                  fontFamily={creditLayout.fontFamily}
                >
                  {creditLayout.text}
                </text>
              </g>
            );
          })()}

          {/* Live Freehand Stroke Preview */}
          {!isQuickPreviewActive && currentStep === 'route' && map && freehandPreviewPts.length >= 2 && (() => {
            const d = freehandPreviewPts
              .map((pt, i) => {
                const p = map.project([pt.lng, pt.lat]);
                return `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
              })
              .join(' ');
            return (
              <path
                d={d}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={3}
                strokeDasharray="6 4"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ pointerEvents: 'none' }}
              />
            );
          })()}

          {/* Free Mode Editable Shaping Points & Line Insertion Hit Targets */}
          {!isQuickPreviewActive && currentStep === 'route' && map && canonicalRoute?.segments && (() => {
            const stopsById = new Map((canonicalRoute.stops || []).map((s) => [s.id, s]));
            return canonicalRoute.segments
              .filter((seg) => seg.creationMode === 'free')
              .map((seg) => {
                const fromStop = stopsById.get(seg.fromStopId);
                const toStop = stopsById.get(seg.toStopId);
                if (
                  !fromStop ||
                  !toStop ||
                  isNaN(fromStop.lng) ||
                  isNaN(fromStop.lat) ||
                  isNaN(toStop.lng) ||
                  isNaN(toStop.lat)
                ) {
                  return null;
                }
                const shaping = seg.shapingPoints || [];
                const controlChain = [fromStop, ...shaping, toStop];
                const isThisActive =
                  activeFreeDrawSegment?.fromStopId === seg.fromStopId &&
                  activeFreeDrawSegment?.toStopId === seg.toStopId;

                // Control polygon path for click-to-insert (uses rendered geometry if available, else controlChain)
                const hitPts =
                  seg.geometry && seg.geometry.length >= 2 ? seg.geometry : controlChain;
                const hitD = hitPts
                  .map((pt, i) => {
                    const p = map.project([pt.lng, pt.lat]);
                    return `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
                  })
                  .join(' ');

                return (
                  <g key={`free-seg-${seg.id}`}>
                    {/* Wide invisible hit target on the Free Mode segment line to insert a shaping point */}
                    <path
                      d={hitD}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                      style={{ pointerEvents: isThisActive && activeFreeDrawSegment?.tool === 'freehand' ? 'none' : 'stroke', cursor: 'copy' }}
                      onClick={(e) => {
                        if (!workspaceRef.current || !onFreeDrawInsertPoint) return;
                        e.stopPropagation();
                        const rect = workspaceRef.current.getBoundingClientRect();
                        const clickX = e.clientX - rect.left;
                        const clickY = e.clientY - rect.top;
                        const lngLat = map.unproject([clickX, clickY]);
                        // Find closest interval [i, i+1] in controlChain [fromStop, ...shaping, toStop]
                        let bestAfterIdx = 0;
                        let bestDistSq = Infinity;
                        for (let i = 0; i < controlChain.length - 1; i++) {
                          const a = map.project([controlChain[i].lng, controlChain[i].lat]);
                          const b = map.project([controlChain[i + 1].lng, controlChain[i + 1].lat]);
                          const dx = b.x - a.x;
                          const dy = b.y - a.y;
                          const lenSq = dx * dx + dy * dy || 1;
                          const t = Math.max(0, Math.min(1, ((clickX - a.x) * dx + (clickY - a.y) * dy) / lenSq));
                          const projX = a.x + t * dx;
                          const projY = a.y + t * dy;
                          const distSq = (clickX - projX) ** 2 + (clickY - projY) ** 2;
                          if (distSq < bestDistSq) {
                            bestDistSq = distSq;
                            bestAfterIdx = i; // insert into shapingPoints at index `bestAfterIdx`
                          }
                        }
                        onFreeDrawInsertPoint(seg.fromStopId, seg.toStopId, bestAfterIdx, {
                          lng: lngLat.lng,
                          lat: lngLat.lat,
                        });
                      }}
                    />

                    {/* Draggable intermediate shaping point handles (start/end stops remain locked) */}
                    {shaping.map((pt) => {
                      const p = map.project([pt.lng, pt.lat]);
                      return (
                        <g
                          key={pt.id}
                          data-testid={`shaping-point-${pt.id}`}
                          transform={`translate(${p.x}, ${p.y})`}
                          style={{ pointerEvents: 'all', cursor: 'grab' }}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            if (activePointerIdRef.current !== null) return;
                            setDraggingShapingPoint({
                              fromStopId: seg.fromStopId,
                              toStopId: seg.toStopId,
                              pointId: pt.id,
                            });
                            startDragInteraction(e.pointerId);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            onFreeDrawDeletePoint?.(seg.fromStopId, seg.toStopId, pt.id);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onFreeDrawDeletePoint?.(seg.fromStopId, seg.toStopId, pt.id);
                          }}
                        >
                          <circle
                            cx={0}
                            cy={0}
                            r={isThisActive ? 6 : 5}
                            fill="#38bdf8"
                            stroke="#ffffff"
                            strokeWidth={2}
                          />
                        </g>
                      );
                    })}
                  </g>
                );
              });
          })()}

          {/* Canonical Journey Stop Markers & Labels (visible across Route Editor, Quick Preview, Full Preview, Playback, and Scrubbing; Export draws synchronously on Canvas) */}
          {!isExport && map && (() => {
            const descriptors = buildStopLabelDescriptors(canonicalRoute?.stops || []);
            const canDragStops = !isQuickPreviewActive && currentStep === 'route';
            const labelScale = clampOverlayScale(overlays?.stopLabelScale, 0.6, 1.6, 1.0);
            const labelOpacity = clampOverlayOpacity(overlays?.stopLabelOpacity, 1.0);
            const pinScale = scale * STOP_PIN_BASE_SCALE;

            if (descriptors.length > 0) {
              return descriptors.map((desc) => {
                if (getCameraClipW(map, desc.lng, desc.lat, 0) <= 0.05) {
                  return null;
                }
                const p = map.project([desc.lng, desc.lat]);
                if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
                  return null;
                }
                const scaledW = desc.pillWidth * labelScale * pinScale;
                const labelDx = computeClampedLabelOffsetX(p.x, scaledW, frame, 8 * scale) / pinScale;
                const pillY = desc.pillOffsetY - (labelScale - 1) * desc.pillHeight * 0.5;

                return (
                  <g
                    key={desc.id}
                    ref={(el) => {
                      if (el) stopMarkerRefs.current.set(desc.id, el);
                      else stopMarkerRefs.current.delete(desc.id);
                    }}
                    data-testid={`canonical-stop-${desc.id}`}
                    transform={`translate(${p.x}, ${p.y}) scale(${pinScale})`}
                    style={{
                      pointerEvents: canDragStops ? 'all' : 'none',
                      cursor: canDragStops ? 'grab' : 'default',
                    }}
                    onPointerDown={
                      canDragStops
                        ? (e) => {
                            e.stopPropagation();
                            if (activePointerIdRef.current !== null) return;
                            setDraggingStopId(desc.id);
                            startDragInteraction(e.pointerId);
                          }
                        : undefined
                    }
                  >
                    {/* Ground drop shadow */}
                    <ellipse cx={0} cy={0} rx={10} ry={4} fill="rgba(0,0,0,0.35)" />
                    {/* Pin shape */}
                    <path
                      d="M0 0 C -3 -8, -14 -16, -14 -26 C -14 -35, -8 -41, 0 -41 C 8 -41, 14 -35, 14 -26 C 14 -16, 3 -8, 0 0 Z"
                      fill={desc.pinColor}
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                    <circle cx={0} cy={-26} r={4.5} fill="#ffffff" />
                    {/* Stop name pill badge (1 or 2 lines) */}
                    {desc.lines.length > 0 && (
                      <g
                        ref={(el) => {
                          if (el) stopLabelGroupRefs.current.set(desc.id, el);
                          else stopLabelGroupRefs.current.delete(desc.id);
                        }}
                        transform={`translate(${labelDx}, ${pillY}) scale(${labelScale})`}
                        opacity={labelOpacity}
                      >
                        <rect
                          x={-(desc.pillWidth / 2)}
                          y={-(desc.pillHeight / 2) - 1}
                          width={desc.pillWidth}
                          height={desc.pillHeight}
                          rx={10}
                          fill="#0f172ae6"
                          stroke={desc.pinColor}
                          strokeWidth="1.2"
                        />
                        <text
                          x={0}
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize={10.5}
                          fontWeight="700"
                          fontFamily="sans-serif"
                        >
                          {desc.lines.length === 1 ? (
                            <tspan x={0} y={3}>
                              {desc.lines[0]}
                            </tspan>
                          ) : (
                            <>
                              <tspan x={0} y={-3}>
                                {desc.lines[0]}
                              </tspan>
                              <tspan x={0} dy={13}>
                                {desc.lines[1]}
                              </tspan>
                            </>
                          )}
                        </text>
                      </g>
                    )}
                  </g>
                );
              });
            }

            if (!canDragStops) return null;

            // Fallback for manual or GPX imported routes without canonical stops:
            // Render only start, end, and explicit pauses/sharp corners (never hundreds of internal points) (B06)
            return routes.flatMap((route) =>
              route.points
                .map((pt, idx) => ({ pt, idx }))
                .filter(
                  ({ pt, idx }) =>
                    idx === 0 ||
                    idx === route.points.length - 1 ||
                    (pt.pauseSec && pt.pauseSec > 0) ||
                    pt.sharpCorner
                )
                .map(({ pt, idx }) => {
                  const p = map.project([pt.lng, pt.lat]);
                  const isPaused = pt.pauseSec && pt.pauseSec > 0;
                  return (
                    <g
                      key={`${route.id}-pt-${idx}`}
                      style={{ pointerEvents: 'all', cursor: 'grab' }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (activePointerIdRef.current !== null) return;
                        setDraggingPoint({ routeId: route.id, index: idx });
                        startDragInteraction(e.pointerId);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePointClick(route.id, idx);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        handlePointDoubleClick(route.id, idx);
                      }}
                      className="cursor-pointer"
                    >
                      <circle cx={p.x} cy={p.y} r={pt.sharpCorner ? 5.5 : 6.5} className="anchor" />
                      {isPaused && (
                        <g transform={`translate(${p.x + 9}, ${p.y - 9})`}>
                          <rect x="-7" y="-7" width="14" height="14" rx="3" fill="#ff4d2e" stroke="#ffffff" strokeWidth="1" />
                          <rect x="-4" y="-4" width="2.5" height="8" rx="0.5" fill="#ffffff" />
                          <rect x="1.5" y="-4" width="2.5" height="8" rx="0.5" fill="#ffffff" />
                        </g>
                      )}
                    </g>
                  );
                })
            );
          })()}

          {/* Destination Pin Marker on Map when entered prior to route generation */}
          {!isQuickPreviewActive &&
            destinationPreview &&
            !(canonicalRoute?.stops && canonicalRoute.stops.some((s) => !isNaN(s.lng) && Math.abs(s.lng - destinationPreview.lng) < 1e-4)) &&
            map && (() => {
              const pos = map.project([destinationPreview.lng, destinationPreview.lat]);
              return (
                <g
                  key="destination-preview-pin"
                  transform={`translate(${pos.x}, ${pos.y})`}
                  className="pointer-events-none select-none transition-all duration-300"
                >
                  <ellipse cx={0} cy={0} rx={12 * scale} ry={5 * scale} fill="rgba(0,0,0,0.4)" />
                  <path
                    d={`M0 0 C -4 -10, -18 -22, -18 -36 C -18 -48, -10 -56, 0 -56 C 10 -56, 18 -48, 18 -36 C 18 -22, 4 -10, 0 0 Z`}
                    fill="#f97316"
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                  <circle cx={0} cy={-36 * scale} r={6 * scale} fill="#ffffff" />
                  <g transform={`translate(0, ${-64 * scale})`}>
                    <rect
                      x={-((destinationPreview.name.length * 7.5 + 24) / 2)}
                      y={-14}
                      width={destinationPreview.name.length * 7.5 + 24}
                      height={24}
                      rx={12}
                      fill="#0f172ae6"
                      stroke="#f97316"
                      strokeWidth="1.5"
                    />
                    <text
                      x={0}
                      y={3}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize={11.5}
                      fontWeight="700"
                      fontFamily="sans-serif"
                    >
                      🎯 {destinationPreview.name}
                    </text>
                  </g>
                </g>
              );
            })()}
        </svg>
      )}

      {/* Quick Preview Remaining-Distance HUD */}
      {isQuickPreviewActive && quickPreviewRemainingDistance && (
        <div
          data-testid="quick-preview-hud"
          className="absolute top-4 left-4 z-20 pointer-events-none flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-900/90 text-white shadow-xl border border-teal-500/40 backdrop-blur-md text-xs font-semibold tracking-wide"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-teal-400 animate-pulse" />
          <span>Remaining: {quickPreviewRemainingDistance}</span>
        </div>
      )}

      {/* Photon Place Search (`Q3` exact structure) */}
      {!isExport && viewSize.w > 0 && (
        <div
          ref={searchBoxRef}
          className={`place-search float${searchOpen ? ' open' : ''}`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {searchOpen ? (
            <>
              <div className="place-field">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <circle cx="10.5" cy="10.5" r="6.5" />
                  <path d="M15.5 15.5L21 21" />
                </svg>
                <input
                  ref={searchInputRef}
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setSearchOpen(false);
                      return;
                    }
                    if (visibleResults.length) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setActiveResultIdx((i) => (i + 1) % visibleResults.length);
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setActiveResultIdx(
                          (i) => (i - 1 + visibleResults.length) % visibleResults.length
                        );
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSelectPlace(visibleResults[activeResultIdx]);
                      }
                    }
                  }}
                  placeholder="Search for a place"
                  aria-label="Search for a place"
                  role="combobox"
                  aria-expanded={visibleResults.length > 0}
                  aria-controls="place-results"
                />
                <button
                  className="place-close"
                  aria-label="Close search"
                  onClick={() => setSearchOpen(false)}
                >
                  ×
                </button>
              </div>
              {visibleResults.length > 0 && (
                <ul id="place-results" className="place-results" role="listbox">
                  {visibleResults.map((item, idx) => (
                    <li
                      key={item.id + idx}
                      id={`place-${idx}`}
                      role="option"
                      aria-selected={idx === activeResultIdx}
                    >
                      <button
                        onMouseEnter={() => setActiveResultIdx(idx)}
                        onClick={() => handleSelectPlace(item)}
                      >
                        <svg
                          className="place-icon"
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <path d={PLACE_ICONS[item.kind]} />
                        </svg>
                        <span className="place-text">
                          <span className="place-name">{item.name}</span>
                          {item.context && <span className="place-context">{item.context}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {visibleStatus === 'busy' && !visibleResults.length && (
                <p className="place-note">Searching…</p>
              )}
              {visibleStatus === 'none' && (
                <p className="place-note">
                  No places found. Try another spelling, or add the country.
                </p>
              )}
              {visibleStatus === 'error' && (
                <p className="place-note">
                  Search isn't available right now. Check your connection and try again.
                </p>
              )}
              {visibleResults.length > 0 && (
                <p className="place-credit">Search by Photon · © OpenStreetMap contributors</p>
              )}
            </>
          ) : (
            <button
              className="place-open"
              title="Search for a place (/)"
              aria-label="Search for a place"
              onClick={() => {
                setSearchOpen(true);
                requestAnimationFrame(() => searchInputRef.current?.focus());
              }}
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle cx="10.5" cy="10.5" r="6.5" />
                <path d="M15.5 15.5L21 21" />
              </svg>
            </button>
          )}
        </div>
      )}

      {/* Touch-friendly Waypoint Options Modal (replaces blocking window.prompt) */}
      {editingWaypoint && (() => {
        const activeR = routes.find((r) => r.id === editingWaypoint.routeId);
        if (!activeR) return null;
        return (
          <WaypointOptionsModal
            route={activeR}
            pointIndex={editingWaypoint.index}
            onUpdateRoute={(updated) => onUpdateRouteRef.current?.(updated)}
            onClose={() => setEditingWaypoint(null)}
          />
        );
      })()}
    </div>
  );
});
