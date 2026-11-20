import React, { useState, useEffect, useRef } from 'react';
import { Route, UIMode, DestinationPreview, CanonicalRoute, RouteStop, RouteSegment, CanonicalTransportType, RouteCalculationStatus, QuickPreviewState, CameraModePreset, DurationPreset } from '../types';
import {
  SnapProfile,
  PlaceSuggestion,
  searchPlaceSuggestions,
  buildJourneyWithSegments,
  buildFreeModeSegmentPoints,
  concatenateSegmentGeometries,
  finalizeCanonicalFreeModeSegments,
  JourneyCalculationResult,
  SegmentCalculationConfig,
} from '../utils/roadRouter';
import { calculateTrackStats } from '../utils/gpxParser';
import { notify, dismissNotification } from '../utils/notificationStore';
import { validateRouteStops } from '../utils/routeValidation';
import { useAppConfig, clampCustomDuration } from '../config/appConfig';
import { getAppAccessState } from '../services/appAccessService';
import { useAppAccessState } from '../services/useAppAccessState';
import {
  FLY_ALONG_MIN_ZOOM,
  FLY_ALONG_MAX_ZOOM,
  FLY_ALONG_DEFAULT_ZOOM,
  clampFlyAlongZoom,
} from '../utils/cameraPresetMapper';
import {
  Plus,
  Car,
  Bike,
  Footprints,
  Plane,
  Ship,
  Train,
  MapPin,
  Navigation,
  Loader2,
  AlertTriangle,
  Pencil,
  Undo2,
  Trash2,
  Check,
} from 'lucide-react';

import {
  CANONICAL_TRANSPORTS as CANONICAL_META,
  STANDARD_CANONICAL_TRANSPORTS,
  getRoutingProfileForTransport,
  isLegacyTransport,
} from '../constants/canonicalTransports';
import {
  DEFAULT_SPEED_MULTIPLIER,
  formatDurationDisplay,
  insertStopBeforeDestinationPreservingSegments,
  preserveSegmentSettings,
  removeStopPreservingSegments,
  splitFreeHandShapingPoints,
  updateSegmentTransportByEndpointPair,
  updateSegmentCreationModeByEndpointPair,
} from '../utils/routeTiming';

interface RouteEditorPanelProps {
  routes: Route[];
  canonicalRoute?: CanonicalRoute;
  activeRouteId: string;
  uiMode?: UIMode;
  snapProfile: SnapProfile;
  onSetSnapProfile: (profile: SnapProfile) => void;
  routingInterval?: number | 'auto';
  onSetRoutingInterval?: (interval: number | 'auto') => void;
  onSelectRoute: (id: string) => void;
  onAddRoute: () => void;
  onDuplicateRoute?: (route: Route) => void;
  onFitRoute?: (route: Route) => void;
  onUpdateRoute: (route: Route, skipUndo?: boolean) => void;
  onUpdateCanonicalRoute?: (canonical: CanonicalRoute, isCalculationResult?: boolean) => boolean | void;
  onUpdateSegmentSpeed?: (fromStopId: string, toStopId: string, speedMultiplier: number) => boolean;
  onStartInteraction?: () => void;
  onMoveInteraction?: () => void;
  onEndInteraction?: () => void;
  onCancelInteraction?: () => void;
  onDeleteRoute?: (id: string) => void;
  onImportGPX: (file: File, options?: { importWaypoints: boolean; createDayEndSigns: boolean }) => void;
  onPreviewDestination?: (dest: DestinationPreview | null) => void;
  onNext?: () => void;
  quickPreviewState?: QuickPreviewState;
  quickPreviewProgress?: number;
  onStartQuickPreview?: () => void;
  onPauseQuickPreview?: () => void;
  onResumeQuickPreview?: () => void;
  onRestartQuickPreview?: () => void;
  onStopQuickPreview?: () => void;
  onSeekQuickPreview?: (progress: number) => void;
  remainingDistanceKm?: number;
  durationPreset?: DurationPreset;
  duration?: number;
  onSetDuration?: (duration: number, preset?: DurationPreset) => void;
  cameraPreset?: CameraModePreset;
  onSetCameraPreset?: (preset: CameraModePreset) => void;
  followZoom?: number;
  onSetFollowZoom?: (zoom: number) => void;
  wholeTourZoomOffset?: number;
  onSetWholeTourZoomOffset?: (offset: number) => void;
  activeFreeDrawSegment?: { fromStopId: string; toStopId: string; tool: 'click' | 'freehand' } | null;
  onSetActiveFreeDrawSegment?: (seg: { fromStopId: string; toStopId: string; tool: 'click' | 'freehand' } | null) => void;
  onFinalizeFreeSegment?: () => void;
  onUndoFreeSegmentPoint?: (fromStopId: string, toStopId: string) => void;
  onClearFreeSegmentPoints?: (fromStopId: string, toStopId: string) => void;
  onShowExpirationModal?: () => void;
}

interface JourneyStop {
  id: string;
  query: string;
  selectedPlace?: PlaceSuggestion | null;
}

const ICONS: Record<CanonicalTransportType, React.ReactNode> = {
  car: <Car className="w-5 h-5" />,
  walking: <Footprints className="w-5 h-5" />,
  bike: <Bike className="w-5 h-5" />,
  train: <Train className="w-5 h-5" />,
  boat: <Ship className="w-5 h-5" />,
  plane: <Plane className="w-5 h-5" />,
};

export const CANONICAL_TRANSPORTS = CANONICAL_META.map((meta) => ({
  ...meta,
  icon: ICONS[meta.id],
}));

const STANDARD_TRANSPORTS = STANDARD_CANONICAL_TRANSPORTS.map((meta) => ({
  ...meta,
  icon: ICONS[meta.id],
}));

const DURATION_PRESET_META: Record<number, { title: string; subtitle: string; testId?: string }> = {
  20: { title: 'Short', subtitle: 'Fast overview', testId: 'duration-preset-short' },
  40: { title: 'Normal (Recommended)', subtitle: 'Standard pace', testId: 'duration-preset-normal' },
  60: { title: 'Long', subtitle: 'Cinematic detailed', testId: 'duration-preset-long' },
};

export const RouteEditorPanel: React.FC<RouteEditorPanelProps> = React.memo(({
  routes,
  canonicalRoute,
  activeRouteId,
  uiMode: _uiMode = 'simple',
  snapProfile: _snapProfile,
  onSetSnapProfile,
  routingInterval: _routingInterval = 0.1,
  onSetRoutingInterval: _onSetRoutingInterval,
  onSelectRoute: _onSelectRoute,
  onAddRoute: _onAddRoute,
  onDuplicateRoute: _onDuplicateRoute,
  onFitRoute,
  onUpdateRoute,
  onUpdateCanonicalRoute,
  onUpdateSegmentSpeed: _onUpdateSegmentSpeed,
  onStartInteraction,
  onMoveInteraction,
  onEndInteraction,
  onCancelInteraction,
  onDeleteRoute: _onDeleteRoute,
  onImportGPX: _onImportGPX,
  onPreviewDestination,
  onNext,
  quickPreviewState: _quickPreviewState = 'idle',
  quickPreviewProgress: _quickPreviewProgress = 0,
  onStartQuickPreview: _onStartQuickPreview,
  onPauseQuickPreview: _onPauseQuickPreview,
  onResumeQuickPreview: _onResumeQuickPreview,
  onRestartQuickPreview: _onRestartQuickPreview,
  onStopQuickPreview: _onStopQuickPreview,
  onSeekQuickPreview: _onSeekQuickPreview,
  remainingDistanceKm: _remainingDistanceKm,
  durationPreset = 40,
  duration = 40,
  onSetDuration,
  cameraPreset = 'whole_tour',
  onSetCameraPreset,
  followZoom = FLY_ALONG_DEFAULT_ZOOM,
  onSetFollowZoom,
  wholeTourZoomOffset = 0,
  onSetWholeTourZoomOffset,
  activeFreeDrawSegment,
  onSetActiveFreeDrawSegment,
  onFinalizeFreeSegment,
  onUndoFreeSegmentPoint,
  onClearFreeSegmentPoints,
  onShowExpirationModal,
}) => {
  const activeRoute = routes.find((r) => r.id === activeRouteId) || routes[0];
  const appConfig = useAppConfig();
  const accessState = useAppAccessState();
  const presets = appConfig?.editorOptions?.durationPresetsSec || [20, 40, 60];
  const minDurationSec = appConfig?.limits?.duration?.minSec ?? 5;
  const maxDurationSec = appConfig?.limits?.duration?.maxSec ?? 300;
  const [customDurationText, setCustomDurationText] = useState<string>(() =>
    String(clampCustomDuration(duration, minDurationSec, maxDurationSec))
  );
  const isEditingCustomDurationRef = useRef(false);

  useEffect(() => {
    if (!isEditingCustomDurationRef.current) {
      setCustomDurationText(String(clampCustomDuration(duration, minDurationSec, maxDurationSec)));
    }
  }, [duration, minDurationSec, maxDurationSec]);

  // Initialize Journey Stops from canonicalRoute.stops if present
  const [stops, setStops] = useState<JourneyStop[]>(() => {
    if (canonicalRoute && canonicalRoute.stops && canonicalRoute.stops.length >= 2) {
      return canonicalRoute.stops.map((s) => ({
        id: s.id,
        query: s.customLabel || s.placeName || s.query || '',
        selectedPlace: {
          id: s.placeId || s.id,
          name: s.placeName,
          context: '',
          fullName: s.customLabel || s.placeName,
          lng: s.lng,
          lat: s.lat,
        },
      }));
    }
    return [
      {
        id: 'stop-start',
        query: '',
        selectedPlace: null,
      },
      {
        id: 'stop-end',
        query: '',
        selectedPlace: null,
      },
    ];
  });
  const [activeStopAutocomplete, setActiveStopAutocomplete] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [isBuildingRoute, setIsBuildingRoute] = useState(false);
  const searchAbortRef = useRef<AbortController | null>(null);
  const isUserTypingRef = useRef(false);
  const isSliderKeyActiveRef = useRef(false);
  const stopsRef = useRef<JourneyStop[]>(stops);
  stopsRef.current = stops;

  // Sync stops when switching projects or canonical routes
  useEffect(() => {
    if (isUserTypingRef.current) return;
    if (canonicalRoute?.stops && canonicalRoute.stops.length >= 2) {
      const nextStops = canonicalRoute.stops.map((s) => ({
        id: s.id,
        query: s.customLabel || s.placeName || s.query || '',
        selectedPlace: !isNaN(s.lng) && !isNaN(s.lat) && (s.lng !== 0 || s.lat !== 0)
          ? {
              id: s.placeId || s.id,
              name: s.placeName,
              context: '',
              fullName: s.customLabel || s.placeName,
              lng: s.lng,
              lat: s.lat,
            }
          : null,
      }));
      stopsRef.current = nextStops;
      setStops(nextStops);
    }
  }, [canonicalRoute?.id, canonicalRoute?.stops]);

  const handleSelectSegmentTransportByPair = (
    fromStopId: string,
    toStopId: string,
    tId: CanonicalTransportType,
    snap: SnapProfile
  ) => {
    onSetSnapProfile(snap);
    if (!canonicalRoute || !onUpdateCanonicalRoute) return;

    const existingSegments = canonicalRoute.segments || [];
    const skeletonSegments: RouteSegment[] = [];
    for (let i = 0; i < stops.length - 1; i++) {
      const fromId = stops[i].id;
      const toId = stops[i + 1].id;
      skeletonSegments.push({
        id: `seg-${fromId}-${toId}`,
        fromStopId: fromId,
        toStopId: toId,
        transportType: 'car',
        routingProfile: 'driving',
        shapingPoints: [],
        use3dSymbol: true,
        status: 'stale',
        speedMultiplier: DEFAULT_SPEED_MULTIPLIER,
        geometry: [],
      });
    }

    const baseSegments =
      existingSegments.length > 0 ? existingSegments : skeletonSegments;
    const preserved = preserveSegmentSettings(baseSegments, skeletonSegments);
    if (!preserved.ok) {
      notify.error(preserved.reason);
      return;
    }

    const updated = updateSegmentTransportByEndpointPair(
      preserved.segments,
      fromStopId,
      toStopId,
      tId
    );
    if (!updated.ok) {
      notify.error(updated.reason);
      return;
    }

    const targetSeg = updated.segments.find(
      (s) => s.fromStopId === fromStopId && s.toStopId === toStopId
    );
    const fromStop = canonicalRoute.stops?.find((s) => s.id === fromStopId);
    const toStop = canonicalRoute.stops?.find((s) => s.id === toStopId);
    const hasValidEndpoints =
      fromStop &&
      toStop &&
      !isNaN(fromStop.lng) &&
      !isNaN(fromStop.lat) &&
      !isNaN(toStop.lng) &&
      !isNaN(toStop.lat) &&
      (fromStop.lng !== 0 || fromStop.lat !== 0) &&
      (toStop.lng !== 0 || toStop.lat !== 0);

    if (targetSeg?.creationMode === 'free' && hasValidEndpoints && fromStop && toStop) {
      const rebuiltSegPts = buildFreeModeSegmentPoints(
        fromStop,
        toStop,
        targetSeg.shapingPoints || [],
        tId
      );
      const nextSegments = updated.segments.map((s) =>
        s.fromStopId === fromStopId && s.toStopId === toStopId
          ? { ...s, geometry: rebuiltSegPts, status: 'calculated' as const }
          : s
      );
      const allReady = nextSegments.every((s) => Array.isArray(s.geometry) && s.geometry.length >= 2);
      if (allReady) {
        const mergedGeom = concatenateSegmentGeometries(nextSegments.map((s) => s.geometry));
        onUpdateCanonicalRoute(
          {
            ...canonicalRoute,
            status: 'calculated',
            segments: nextSegments,
            calculatedGeometry: mergedGeom,
            stats: calculateTrackStats(mergedGeom),
          },
          true
        );
        return;
      }
      onUpdateCanonicalRoute({
        ...canonicalRoute,
        status: 'stale',
        segments: nextSegments,
      });
      return;
    }

    onUpdateCanonicalRoute({
      ...canonicalRoute,
      status: 'stale',
      segments: updated.segments,
    });
  };

  const handleSelectSegmentCreationModeByPair = async (
    fromStopId: string,
    toStopId: string,
    mode: 'auto' | 'free'
  ) => {
    if (!canonicalRoute || !onUpdateCanonicalRoute) return;

    const existingSegments = canonicalRoute.segments || [];
    const skeletonSegments: RouteSegment[] = [];
    for (let i = 0; i < stops.length - 1; i++) {
      const fromId = stops[i].id;
      const toId = stops[i + 1].id;
      skeletonSegments.push({
        id: `seg-${fromId}-${toId}`,
        fromStopId: fromId,
        toStopId: toId,
        transportType: 'car',
        routingProfile: 'driving',
        shapingPoints: [],
        use3dSymbol: true,
        status: 'stale',
        speedMultiplier: DEFAULT_SPEED_MULTIPLIER,
        geometry: [],
      });
    }

    const baseSegments =
      existingSegments.length > 0 ? existingSegments : skeletonSegments;
    const preserved = preserveSegmentSettings(baseSegments, skeletonSegments);
    if (!preserved.ok) {
      notify.error(preserved.reason);
      return;
    }

    const updated = updateSegmentCreationModeByEndpointPair(
      preserved.segments,
      fromStopId,
      toStopId,
      mode
    );
    if (!updated.ok) {
      notify.error(updated.reason);
      return;
    }

    const fromStop = canonicalRoute.stops?.find((s) => s.id === fromStopId);
    const toStop = canonicalRoute.stops?.find((s) => s.id === toStopId);
    const hasValidEndpoints =
      fromStop &&
      toStop &&
      !isNaN(fromStop.lng) &&
      !isNaN(fromStop.lat) &&
      !isNaN(toStop.lng) &&
      !isNaN(toStop.lat) &&
      (fromStop.lng !== 0 || fromStop.lat !== 0) &&
      (toStop.lng !== 0 || toStop.lat !== 0);

    if (mode === 'free') {
      const targetSeg = updated.segments.find(
        (s) => s.fromStopId === fromStopId && s.toStopId === toStopId
      );
      if (
        targetSeg &&
        targetSeg.shapingPoints &&
        targetSeg.shapingPoints.length > 0 &&
        hasValidEndpoints &&
        fromStop &&
        toStop
      ) {
        const finalized = finalizeCanonicalFreeModeSegments({
          ...canonicalRoute,
          segments: updated.segments,
        });
        if (finalized.allReady) {
          onUpdateCanonicalRoute(finalized.route, true);
          onSetActiveFreeDrawSegment?.({ fromStopId, toStopId, tool: 'click' });
          return;
        }
        onUpdateCanonicalRoute(finalized.route);
        onSetActiveFreeDrawSegment?.({ fromStopId, toStopId, tool: 'click' });
        return;
      }

      onUpdateCanonicalRoute({
        ...canonicalRoute,
        status: 'stale',
        segments: updated.segments,
      });
      onSetActiveFreeDrawSegment?.({ fromStopId, toStopId, tool: 'click' });
      return;
    }

    // Switching from Free Mode -> Auto
    if (
      activeFreeDrawSegment &&
      activeFreeDrawSegment.fromStopId === fromStopId &&
      activeFreeDrawSegment.toStopId === toStopId
    ) {
      onSetActiveFreeDrawSegment?.(null);
    }

    const targetSeg = updated.segments.find(
      (s) => s.fromStopId === fromStopId && s.toStopId === toStopId
    );
    if (hasValidEndpoints && fromStop && toStop && targetSeg) {
      try {
        setIsBuildingRoute(true);
        const autoRes = await buildJourneyWithSegments(
          [fromStop, toStop],
          [targetSeg.transportType],
          [{ transportType: targetSeg.transportType, creationMode: 'auto' }]
        );
        const autoSegGeom = autoRes.segmentGeometries[0] || autoRes.points;
        if (autoSegGeom.length >= 2) {
          const autoDistM = Math.round(calculateTrackStats(autoSegGeom).distanceKm * 1000);
          const nextSegments = updated.segments.map((s) =>
            s.fromStopId === fromStopId && s.toStopId === toStopId
              ? {
                  ...s,
                  geometry: autoSegGeom,
                  distanceMeters: autoDistM,
                  status: 'calculated' as const,
                }
              : s
          );
          const finalized = finalizeCanonicalFreeModeSegments({
            ...canonicalRoute,
            segments: nextSegments,
          });
          if (finalized.allReady) {
            onUpdateCanonicalRoute(finalized.route, true);
            return;
          }
          onUpdateCanonicalRoute(finalized.route);
          return;
        }
      } catch {
        // Fall back to stale state below
      } finally {
        setIsBuildingRoute(false);
      }
    }

    onUpdateCanonicalRoute({
      ...canonicalRoute,
      status: 'stale',
      segments: updated.segments,
    });
  };

  const mapJourneyStopsToRouteStops = (updatedStops: JourneyStop[]): RouteStop[] =>
    updatedStops.map((s, idx) => {
      const prevStop = canonicalRoute?.stops?.find((ps) => ps.id === s.id);
      let resolvedLng: number = Number.NaN;
      let resolvedLat: number = Number.NaN;
      const trimmedQuery = s.query.trim();

      if (s.selectedPlace) {
        resolvedLng = s.selectedPlace.lng;
        resolvedLat = s.selectedPlace.lat;
      } else if (
        trimmedQuery &&
        prevStop &&
        !isNaN(prevStop.lng) &&
        !isNaN(prevStop.lat) &&
        (prevStop.lng !== 0 || prevStop.lat !== 0) &&
        (prevStop.placeName === trimmedQuery || prevStop.customLabel === trimmedQuery)
      ) {
        resolvedLng = prevStop.lng;
        resolvedLat = prevStop.lat;
      }

      return {
        id: s.id.startsWith('stop-') ? s.id : `stop-${Date.now()}-${idx}`,
        placeName: s.selectedPlace?.name || trimmedQuery || '',
        customLabel: s.selectedPlace?.fullName || trimmedQuery || '',
        showLabel: true,
        lng: resolvedLng,
        lat: resolvedLat,
        placeId: trimmedQuery ? (s.selectedPlace?.id || prevStop?.placeId) : undefined,
        query: s.query,
      };
    });

  const syncCanonicalStops = (updatedStops: JourneyStop[]) => {
    if (!canonicalRoute || !onUpdateCanonicalRoute) return;
    const mappedStops: RouteStop[] = mapJourneyStopsToRouteStops(updatedStops);

    const segmentSkeletons: RouteSegment[] = [];
    for (let i = 0; i < mappedStops.length - 1; i++) {
      const fromId = mappedStops[i].id;
      const toId = mappedStops[i + 1].id;
      segmentSkeletons.push({
        id: `seg-${Date.now()}-${i}`,
        fromStopId: fromId,
        toStopId: toId,
        transportType: 'car',
        routingProfile: 'driving',
        shapingPoints: [],
        use3dSymbol: true,
        status: 'stale',
        speedMultiplier: DEFAULT_SPEED_MULTIPLIER,
        geometry: [],
      });
    }

    const preserved = preserveSegmentSettings(
      canonicalRoute.segments || [],
      segmentSkeletons
    );
    if (!preserved.ok) {
      notify.error(preserved.reason);
      return;
    }

    const hasCoords = (s: RouteStop | undefined) =>
      Boolean(s && !isNaN(s.lng) && !isNaN(s.lat) && (s.lng !== 0 || s.lat !== 0));

    let nextSegments = preserved.segments;
    let updatedFreeSplit = false;

    for (let idx = 1; idx < mappedStops.length - 1; idx++) {
      const nextStop = mappedStops[idx];
      const prevStop = canonicalRoute.stops?.find((ps) => ps.id === nextStop.id);
      if (hasCoords(nextStop) && !hasCoords(prevStop)) {
        const segBefore = nextSegments[idx - 1];
        const segAfter = nextSegments[idx];
        if (segBefore?.creationMode === 'free' && segAfter?.creationMode === 'free') {
          const fromStop = mappedStops[idx - 1];
          const toStop = mappedStops[idx + 1];
          const combined = [
            ...(segBefore.shapingPoints || []),
            ...(segAfter.shapingPoints || []),
          ];
          const { before, after } = splitFreeHandShapingPoints(
            fromStop,
            toStop,
            nextStop,
            combined
          );
          const beforeGeom =
            hasCoords(fromStop) && hasCoords(nextStop)
              ? buildFreeModeSegmentPoints(fromStop, nextStop, before, segBefore.transportType)
              : segBefore.geometry;
          const afterGeom =
            hasCoords(nextStop) && hasCoords(toStop)
              ? buildFreeModeSegmentPoints(nextStop, toStop, after, segAfter.transportType)
              : segAfter.geometry;

          nextSegments = nextSegments.map((s, sIdx) => {
            if (sIdx === idx - 1) {
              return {
                ...s,
                shapingPoints: before,
                geometry: beforeGeom,
                ...(beforeGeom.length >= 2
                  ? {
                      distanceMeters: Math.round(
                        calculateTrackStats(beforeGeom).distanceKm * 1000
                      ),
                      status: 'calculated' as const,
                    }
                  : {}),
              };
            }
            if (sIdx === idx) {
              return {
                ...s,
                shapingPoints: after,
                geometry: afterGeom,
                ...(afterGeom.length >= 2
                  ? {
                      distanceMeters: Math.round(
                        calculateTrackStats(afterGeom).distanceKm * 1000
                      ),
                      status: 'calculated' as const,
                    }
                  : {}),
              };
            }
            return s;
          });
          updatedFreeSplit = true;
        }
      }
    }

    if (updatedFreeSplit) {
      const allReady = nextSegments.every(
        (s) => Array.isArray(s.geometry) && s.geometry.length >= 2
      );
      const validGeoms = nextSegments
        .filter((s) => Array.isArray(s.geometry) && s.geometry.length >= 2)
        .map((s) => s.geometry);
      const mergedGeom = concatenateSegmentGeometries(validGeoms);
      onUpdateCanonicalRoute(
        {
          ...canonicalRoute,
          status: allReady ? 'calculated' : 'stale',
          stops: mappedStops,
          segments: nextSegments,
          ...(mergedGeom.length >= 2
            ? {
                calculatedGeometry: mergedGeom,
                stats: calculateTrackStats(mergedGeom),
              }
            : {}),
        },
        allReady
      );
      return;
    }

    onUpdateCanonicalRoute({
      ...canonicalRoute,
      status: 'stale',
      stops: mappedStops,
      segments: nextSegments,
    });
  };

  const handleStopQueryChange = async (stopId: string, value: string) => {
    isUserTypingRef.current = true;
    onPreviewDestination?.(null);
    const next = stopsRef.current.map((s) =>
      s.id === stopId ? { ...s, query: value, selectedPlace: null } : s
    );
    stopsRef.current = next;
    setStops(next);
    syncCanonicalStops(next);
    setActiveStopAutocomplete(stopId);

    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
    }
    if (value.trim().length < 2) {
      setSuggestions([]);
      return;
    }

    const ctrl = new AbortController();
    searchAbortRef.current = ctrl;
    const res = await searchPlaceSuggestions(value, ctrl.signal);
    setSuggestions(res);
  };

  const handleSelectSuggestion = (stopId: string, place: PlaceSuggestion) => {
    const next = stopsRef.current.map((s) =>
      s.id === stopId ? { ...s, query: place.fullName, selectedPlace: place } : s
    );
    stopsRef.current = next;
    setStops(next);
    syncCanonicalStops(next);
    setActiveStopAutocomplete(null);
    setSuggestions([]);

    // When the destination stop (or any selected stop) is chosen, show it immediately on the map
    const isDestination = stopId === next[next.length - 1]?.id;
    onPreviewDestination?.({
      id: place.id,
      name: place.name,
      fullName: place.fullName,
      lng: place.lng,
      lat: place.lat,
      isDestination,
    });
  };

  const handleAddStop = () => {
    const newStop: JourneyStop = {
      id: `stop-${Date.now()}`,
      query: '',
      selectedPlace: null,
    };
    const current = stopsRef.current;
    // Insert before destination so destination keeps its own name and the new stop starts empty
    const next = [
      ...current.slice(0, Math.max(1, current.length - 1)),
      newStop,
      current[current.length - 1],
    ];
    stopsRef.current = next;
    setStops(next);

    if (!canonicalRoute || !onUpdateCanonicalRoute) return;
    const mappedStops = mapJourneyStopsToRouteStops(next);
    const mappedNewStop = mappedStops[Math.max(1, mappedStops.length - 2)];
    const prevStops = mappedStops.filter((s) => s.id !== mappedNewStop.id);
    const inserted = insertStopBeforeDestinationPreservingSegments(
      canonicalRoute.segments || [],
      prevStops,
      mappedNewStop
    );
    if (!inserted.ok) {
      notify.error(inserted.reason);
      return;
    }
    onUpdateCanonicalRoute({
      ...canonicalRoute,
      status: 'stale',
      stops: inserted.stops,
      segments: inserted.segments,
    });
  };

  const handleRemoveStop = async (stopId: string) => {
    const current = stopsRef.current;
    if (current.length <= 2) return;
    if (
      activeFreeDrawSegment &&
      (activeFreeDrawSegment.fromStopId === stopId || activeFreeDrawSegment.toStopId === stopId)
    ) {
      onSetActiveFreeDrawSegment?.(null);
    }
    onPreviewDestination?.(null);
    const prevMappedStops = mapJourneyStopsToRouteStops(current);
    const next = current.filter((s) => s.id !== stopId);
    stopsRef.current = next;
    setStops(next);

    if (!canonicalRoute || !onUpdateCanonicalRoute) return;
    const removed = removeStopPreservingSegments(
      canonicalRoute.segments || [],
      prevMappedStops,
      stopId
    );
    if (!removed.ok) {
      notify.error(removed.reason);
      return;
    }

    const { fromStopId, toStopId } = removed.joinedPair;
    const fromStop = removed.stops.find((s) => s.id === fromStopId);
    const toStop = removed.stops.find((s) => s.id === toStopId);
    const joinedSeg = removed.segments.find(
      (s) => s.fromStopId === fromStopId && s.toStopId === toStopId
    );
    const hasValidEndpoints =
      fromStop &&
      toStop &&
      !isNaN(fromStop.lng) &&
      !isNaN(fromStop.lat) &&
      !isNaN(toStop.lng) &&
      !isNaN(toStop.lat) &&
      (fromStop.lng !== 0 || fromStop.lat !== 0) &&
      (toStop.lng !== 0 || toStop.lat !== 0);

    if (joinedSeg && hasValidEndpoints && fromStop && toStop) {
      if (joinedSeg.creationMode === 'free') {
        const freeGeom = buildFreeModeSegmentPoints(
          fromStop,
          toStop,
          joinedSeg.shapingPoints || [],
          joinedSeg.transportType
        );
        const freeDistM = Math.round(calculateTrackStats(freeGeom).distanceKm * 1000);
        const nextSegments = removed.segments.map((s) =>
          s.fromStopId === fromStopId && s.toStopId === toStopId
            ? {
                ...s,
                geometry: freeGeom,
                distanceMeters: freeDistM,
                status: 'calculated' as const,
              }
            : s
        );
        const allReady = nextSegments.every(
          (s) => Array.isArray(s.geometry) && s.geometry.length >= 2
        );
        const validGeoms = nextSegments
          .filter((s) => Array.isArray(s.geometry) && s.geometry.length >= 2)
          .map((s) => s.geometry);
        const mergedGeom = concatenateSegmentGeometries(validGeoms);
        onUpdateCanonicalRoute(
          {
            ...canonicalRoute,
            status: allReady ? 'calculated' : 'stale',
            stops: removed.stops,
            segments: nextSegments,
            ...(mergedGeom.length >= 2
              ? {
                  calculatedGeometry: mergedGeom,
                  stats: calculateTrackStats(mergedGeom),
                }
              : {}),
          },
          allReady
        );
        return;
      }

      // Joined connection is Auto: update stops/segments immediately, then recalculate only the new Auto connection
      onUpdateCanonicalRoute({
        ...canonicalRoute,
        status: 'stale',
        stops: removed.stops,
        segments: removed.segments,
      });

      try {
        setIsBuildingRoute(true);
        const autoRes = await buildJourneyWithSegments(
          [fromStop, toStop],
          [joinedSeg.transportType],
          [{ transportType: joinedSeg.transportType, creationMode: 'auto' }]
        );
        const autoSegGeom = autoRes.segmentGeometries[0] || autoRes.points;
        if (autoSegGeom.length >= 2) {
          const autoDistM = Math.round(calculateTrackStats(autoSegGeom).distanceKm * 1000);
          const nextSegments = removed.segments.map((s) =>
            s.fromStopId === fromStopId && s.toStopId === toStopId
              ? {
                  ...s,
                  geometry: autoSegGeom,
                  distanceMeters: autoDistM,
                  status: 'calculated' as const,
                }
              : s
          );
          const allReady = nextSegments.every(
            (s) => Array.isArray(s.geometry) && s.geometry.length >= 2
          );
          const validGeoms = nextSegments
            .filter((s) => Array.isArray(s.geometry) && s.geometry.length >= 2)
            .map((s) => s.geometry);
          const mergedGeom = concatenateSegmentGeometries(validGeoms);
          onUpdateCanonicalRoute(
            {
              ...canonicalRoute,
              status: allReady ? 'calculated' : 'stale',
              stops: removed.stops,
              segments: nextSegments,
              ...(mergedGeom.length >= 2
                ? {
                    calculatedGeometry: mergedGeom,
                    stats: calculateTrackStats(mergedGeom),
                  }
                : {}),
            },
            allReady
          );
        }
      } catch {
        // Keep stale state already applied above
      } finally {
        setIsBuildingRoute(false);
      }
      return;
    }

    onUpdateCanonicalRoute({
      ...canonicalRoute,
      status: 'stale',
      stops: removed.stops,
      segments: removed.segments,
    });
  };

  const routeErrorNotifIdRef = useRef<string | null>(null);
  const routeValidationNotifIdRef = useRef<string | null>(null);

  const handleCreateJourney = async () => {
    if (!getAppAccessState().canCreateRoute) {
      onShowExpirationModal?.();
      return;
    }
    if (!activeRoute || isBuildingRoute) return;
    onSetActiveFreeDrawSegment?.(null);

    const validation = validateRouteStops(stops);
    if (!validation.valid && validation.message) {
      if (routeValidationNotifIdRef.current) {
        dismissNotification(routeValidationNotifIdRef.current);
      }
      routeValidationNotifIdRef.current = notify.warning(validation.message);
      return;
    }

    if (routeValidationNotifIdRef.current) {
      dismissNotification(routeValidationNotifIdRef.current);
      routeValidationNotifIdRef.current = null;
    }

    setIsBuildingRoute(true);
    try {
      const resolvedSlots: ({ lng: number; lat: number; name: string } | null)[] = new Array(stops.length).fill(null);
      for (let i = 0; i < stops.length; i++) {
        const s = stops[i];
        const trimmedQuery = s.query.trim();
        if (s.selectedPlace) {
          resolvedSlots[i] = {
            lng: s.selectedPlace.lng,
            lat: s.selectedPlace.lat,
            name: s.selectedPlace.name,
          };
        } else if (trimmedQuery) {
          // Reuse previous canonical stop only if its name still matches the current query
          const prevStop = canonicalRoute?.stops?.[i];
          if (
            prevStop &&
            !isNaN(prevStop.lng) &&
            !isNaN(prevStop.lat) &&
            (prevStop.lng !== 0 || prevStop.lat !== 0) &&
            (prevStop.placeName === trimmedQuery || prevStop.customLabel === trimmedQuery)
          ) {
            resolvedSlots[i] = {
              lng: prevStop.lng,
              lat: prevStop.lat,
              name: prevStop.placeName,
            };
          } else {
            const matches = await searchPlaceSuggestions(trimmedQuery);
            if (matches.length > 0) {
              resolvedSlots[i] = {
                lng: matches[0].lng,
                lat: matches[0].lat,
                name: matches[0].name,
              };
            }
          }
        }
      }

      // Check for unresolved stops: if any stop could not be resolved, PREVENT CALCULATION!
      const unresolvedIdx = resolvedSlots.findIndex((c) => c === null);
      if (unresolvedIdx !== -1 || resolvedSlots.length < 2) {
        setIsBuildingRoute(false);
        const stopLabel = unresolvedIdx === 0 ? 'Start' : unresolvedIdx === stops.length - 1 ? 'Finish' : `Stop #${unresolvedIdx + 1}`;
        if (routeValidationNotifIdRef.current) {
          dismissNotification(routeValidationNotifIdRef.current);
        }
        routeValidationNotifIdRef.current = notify.warning(
          `Cannot create route: ${stopLabel} destination could not be resolved. Please select a valid place from the suggestions.`
        );
        return;
      }

      const resolvedCoords = resolvedSlots as { lng: number; lat: number; name: string }[];

      // Build per-segment transport & creationMode configs strictly by (fromStopId, toStopId)
      const existingSegments = canonicalRoute?.segments || [];
      const segmentTransports: CanonicalTransportType[] = [];
      const segmentConfigs: SegmentCalculationConfig[] = [];
      const matchedSegments: (RouteSegment | undefined)[] = [];
      for (let i = 0; i < stops.length - 1; i++) {
        const fromId = stops[i].id;
        const toId = stops[i + 1].id;
        const matchingSegs = existingSegments.filter(
          (seg) => seg.fromStopId === fromId && seg.toStopId === toId
        );
        if (matchingSegs.length > 1) {
          setIsBuildingRoute(false);
          notify.error(`Ambiguous duplicate segment (${fromId} -> ${toId}).`);
          return;
        }
        const matched = matchingSegs[0];
        matchedSegments.push(matched);
        const segTransport =
          matched?.transportType ||
          (activeRoute.transportType as CanonicalTransportType) ||
          'car';
        segmentTransports.push(segTransport);
        segmentConfigs.push({
          transportType: segTransport,
          creationMode: matched?.creationMode || 'auto',
          shapingPoints: matched?.shapingPoints || [],
        });
      }

      let journeyResult: JourneyCalculationResult | null = null;
      let calculationSucceeded = false;
      try {
        journeyResult = await buildJourneyWithSegments(
          resolvedCoords,
          segmentTransports,
          segmentConfigs
        );
        calculationSucceeded = Array.isArray(journeyResult.points) && journeyResult.points.length >= 2;
      } catch {
        calculationSucceeded = false;
      }

      // Approved Staged Calculation Policy (Requirement D):
      // - On success: commit new geometry and set status 'calculated'
      // - On failure: discard incomplete staged result, preserve previous successful geometry for atomic rollback,
      //   mark status 'stale', and ensure failed calculations do not overwrite segments with corrupt or incompatible geometry.
      if (!calculationSucceeded || !journeyResult) {
        setIsBuildingRoute(false);
        if (canonicalRoute && onUpdateCanonicalRoute) {
          onUpdateCanonicalRoute({
            ...canonicalRoute,
            status: 'stale',
          }, true);
        }
        routeErrorNotifIdRef.current = notify.error('Could not calculate route. Previous valid route preserved.');
        return;
      }

      if (routeErrorNotifIdRef.current) {
        dismissNotification(routeErrorNotifIdRef.current);
        routeErrorNotifIdRef.current = null;
      }

      const finalGeometry = journeyResult.points;
      const calculationStatus: RouteCalculationStatus = 'calculated';
      const stats = calculateTrackStats(finalGeometry);
      const journeyName = `${resolvedCoords[0].name} → ${resolvedCoords[resolvedCoords.length - 1].name}`;

      // Construct Canonical Route Stops using authoritative Stop IDs
      const canonicalStops: RouteStop[] = resolvedCoords.map((c, idx) => ({
        id: stops[idx]?.id || `stop-${Date.now()}-${idx}`,
        placeName: c.name,
        customLabel: c.name,
        showLabel: true,
        lng: c.lng,
        lat: c.lat,
      }));

      // Requirement B: Each canonical segment contains only its own geometry, not the entire journey geometry!
      const rawCanonicalSegments: RouteSegment[] = [];
      for (let i = 0; i < canonicalStops.length - 1; i++) {
        const segTransport = segmentTransports[i];
        const segGeometry = journeyResult.segmentGeometries[i] || [];
        const prevMatched = matchedSegments[i];
        rawCanonicalSegments.push({
          id: `seg-${Date.now()}-${i}`,
          fromStopId: canonicalStops[i].id,
          toStopId: canonicalStops[i + 1].id,
          transportType: segTransport,
          routingProfile: getRoutingProfileForTransport(segTransport),
          creationMode: prevMatched?.creationMode,
          shapingPoints: prevMatched?.shapingPoints || [],
          use3dSymbol: true,
          status: calculationStatus,
          distanceMeters:
            segGeometry.length >= 2
              ? Math.round(calculateTrackStats(segGeometry).distanceKm * 1000)
              : undefined,
          speedMultiplier: DEFAULT_SPEED_MULTIPLIER,
          geometry: segGeometry,
        });
      }

      const preserved = preserveSegmentSettings(
        canonicalRoute?.segments || [],
        rawCanonicalSegments
      );
      if (!preserved.ok) {
        notify.error(preserved.reason);
        return;
      }
      const canonicalSegments = preserved.segments;

      let committed = true;
      if (onUpdateCanonicalRoute) {
        committed =
          onUpdateCanonicalRoute(
            {
              id: canonicalRoute?.id || activeRoute.id,
              name: journeyName,
              status: calculationStatus,
              color: activeRoute.color,
              width: activeRoute.width,
              style: activeRoute.style,
              gap: canonicalRoute?.gap ?? activeRoute.gap,
              basePaceSecPerKm: canonicalRoute?.basePaceSecPerKm,
              startOffsetSec: canonicalRoute?.startOffsetSec,
              stops: canonicalStops,
              segments: canonicalSegments,
              calculatedGeometry: finalGeometry,
              stats,
            },
            true
          ) !== false;
      }

      if (!committed) {
        return;
      }

      const primaryTransport = segmentTransports[0] || 'car';
      const updatedRoute: Route = {
        ...activeRoute,
        name: journeyName,
        transportType: primaryTransport as any,
        points: finalGeometry,
        stats,
      };
      onUpdateRoute(updatedRoute, true);
      onFitRoute?.(updatedRoute);
    } catch (err) {
      console.error('Journey creation error:', err);
    } finally {
      setIsBuildingRoute(false);
    }
  };

  return (
    <aside className="panel w-85 h-full overflow-y-auto p-5 flex flex-col space-y-5 text-xs bg-[#0f172a] border-r border-slate-800 text-slate-100">
      {/* 1. Simple Friendly Header */}
      <div>
        <span className="text-[11px] font-bold tracking-wider text-teal-400 uppercase">
          STEP 1 · ROUTE
        </span>
        <h2 className="text-2xl font-extrabold text-slate-100 mt-1 mb-1 tracking-tight">
          Where are we going?
        </h2>
        <p className="text-xs text-slate-400 leading-relaxed">
          Create your journey in a few easy steps, or click directly on the map.
        </p>
      </div>

      {/* 2. Simple Journey Builder (Starting Point -> Stops -> Destination) */}
      <div className="space-y-3 bg-[#1e293b]/80 p-3.5 rounded-xl border border-slate-700/80">
        {stops.map((stop, idx) => {
          const isStart = idx === 0;
          const isEnd = idx === stops.length - 1;
          const label = isStart
            ? 'Starting point'
            : isEnd
            ? 'Destination'
            : `Stop ${idx}`;

          return (
            <div key={stop.id} className="relative space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-300 flex items-center space-x-1.5">
                  <MapPin
                    className={`w-3.5 h-3.5 ${
                      isStart
                        ? 'text-teal-400'
                        : isEnd
                        ? 'text-orange-400'
                        : 'text-sky-400'
                    }`}
                  />
                  <span>{label}</span>
                </label>
                {!isStart && !isEnd && (
                  <button
                    type="button"
                    onClick={() => handleRemoveStop(stop.id)}
                    className="text-[10px] text-slate-400 hover:text-red-400"
                  >
                    Remove
                  </button>
                )}
              </div>

              <input
                type="text"
                value={stop.query}
                onFocus={() => {
                  isUserTypingRef.current = true;
                  setActiveStopAutocomplete(stop.id);
                  if (stop.query.trim().length >= 2) {
                    handleStopQueryChange(stop.id, stop.query);
                  }
                }}
                onBlur={() => {
                  setTimeout(() => {
                    isUserTypingRef.current = false;
                    setActiveStopAutocomplete(null);
                  }, 200);
                }}
                onKeyDown={async (e) => {
                  if (e.key === 'Escape') {
                    setActiveStopAutocomplete(null);
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    if (suggestions.length > 0) {
                      handleSelectSuggestion(stop.id, suggestions[0]);
                    } else if (stop.query.trim().length >= 2) {
                      const matches = await searchPlaceSuggestions(stop.query);
                      if (matches.length > 0) {
                        handleSelectSuggestion(stop.id, matches[0]);
                      }
                    }
                  }
                }}
                onChange={(e) => handleStopQueryChange(stop.id, e.target.value)}
                placeholder={isStart ? 'e.g. Baku, Azerbaijan' : 'e.g. Laza, Azerbaijan'}
                className="w-full px-3 py-2 rounded-lg bg-[#0f172a] border border-slate-700 focus:border-teal-400 focus:outline-none text-xs text-slate-100 placeholder-slate-500"
              />

              {/* Autocomplete Dropdown */}
              {activeStopAutocomplete === stop.id && suggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1.5 bg-[#0f172a]/95 backdrop-blur-md border border-slate-700/80 rounded-xl shadow-2xl z-50 max-h-56 overflow-y-auto divide-y divide-slate-800/80">
                  {suggestions.map((sug) => (
                    <button
                      key={sug.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectSuggestion(stop.id, sug);
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-teal-500/15 flex items-center justify-between text-xs transition-colors cursor-pointer group"
                    >
                      <div className="flex flex-col min-w-0 pr-2">
                        <span className="font-bold text-slate-100 group-hover:text-teal-300 truncate">
                          {sug.name}
                        </span>
                        {sug.context && (
                          <span className="text-[10px] text-slate-400 group-hover:text-slate-300 truncate mt-0.5">
                            {sug.context}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono shrink-0">
                        {sug.lat.toFixed(2)}°, {sug.lng.toFixed(2)}°
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Segment controls: Start & intermediate stops control outgoing segment; Destination controls final incoming segment */}
              {(() => {
                const renderSegmentControls = (
                  segFromStop: JourneyStop,
                  segToStop: JourneyStop,
                  segIdx: number,
                  ariaPrefix: string,
                  headerText?: string
                ) => {
                  const matchingSegs = (canonicalRoute?.segments || []).filter(
                    (seg) => seg.fromStopId === segFromStop.id && seg.toStopId === segToStop.id
                  );
                  const outgoingSeg = matchingSegs.length === 1 ? matchingSegs[0] : undefined;
                  const currentTransport: CanonicalTransportType =
                    outgoingSeg?.transportType || 'car';
                  const isLegacyBike = isLegacyTransport(currentTransport);
                  const creationMode: 'auto' | 'free' =
                    outgoingSeg?.creationMode === 'free' ? 'free' : 'auto';
                  const isDrawingThisSegment =
                    activeFreeDrawSegment?.fromStopId === segFromStop.id &&
                    activeFreeDrawSegment?.toStopId === segToStop.id;
                  const shapingCount = outgoingSeg?.shapingPoints?.length || 0;

                  return (
                    <div className="mt-2 pt-2 border-t border-slate-700/60 space-y-2">
                      {headerText && (
                        <div className="text-[10px] font-semibold text-slate-400">
                          {headerText}
                        </div>
                      )}
                      {matchingSegs.length > 1 && (
                        <div className="text-[10px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1">
                          Ambiguous duplicate segment ({segFromStop.id} → {segToStop.id})
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider shrink-0">
                          Transport
                        </span>
                        <select
                          aria-label={`Transport ${ariaPrefix}`}
                          value={currentTransport}
                          onChange={(e) => {
                            const tId = e.target.value as CanonicalTransportType;
                            const meta = STANDARD_TRANSPORTS.find((t) => t.id === tId);
                            if (!meta) return;
                            handleSelectSegmentTransportByPair(
                              segFromStop.id,
                              segToStop.id,
                              meta.id,
                              meta.snap
                            );
                          }}
                          className="bg-[#0f172a] border border-slate-700 focus:border-teal-400 rounded-lg px-2 py-1 text-[11px] text-slate-200 flex-1 min-w-0"
                        >
                          {isLegacyBike && (
                            <option value="bike" disabled>
                              Legacy: Bike
                            </option>
                          )}
                          {STANDARD_TRANSPORTS.map((tm) => (
                            <option key={tm.id} value={tm.id}>
                              {tm.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Creation Method Toggle: Auto vs Free Mode */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider shrink-0">
                          Route
                        </span>
                        <div className="grid grid-cols-2 gap-1 flex-1 bg-[#0f172a] p-0.5 rounded-lg border border-slate-700/80">
                          <button
                            type="button"
                            data-testid={`segment-mode-auto-${segIdx}`}
                            onClick={() =>
                              handleSelectSegmentCreationModeByPair(
                                segFromStop.id,
                                segToStop.id,
                                'auto'
                              )
                            }
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                              creationMode === 'auto'
                                ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                                : 'text-slate-400 hover:text-slate-200 border border-transparent'
                            }`}
                          >
                            Auto
                          </button>
                          <button
                            type="button"
                            data-testid={`segment-mode-free-${segIdx}`}
                            onClick={() =>
                              handleSelectSegmentCreationModeByPair(
                                segFromStop.id,
                                segToStop.id,
                                'free'
                              )
                            }
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                              creationMode === 'free'
                                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                                : 'text-slate-400 hover:text-slate-200 border border-transparent'
                            }`}
                          >
                            Free Mode
                          </button>
                        </div>
                      </div>

                      {/* Free Mode Drawing Controls */}
                      {creationMode === 'free' && (
                        <div className="p-2 rounded-lg bg-[#0f172a]/90 border border-sky-500/30 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] text-sky-300 font-medium">
                              {shapingCount === 0
                                ? 'Draw path on map'
                                : `${shapingCount} point${shapingCount === 1 ? '' : 's'}`}
                            </span>
                            <button
                              type="button"
                              data-testid={`segment-draw-toggle-${segIdx}`}
                              onClick={() => {
                                if (isDrawingThisSegment) {
                                  if (onFinalizeFreeSegment) {
                                    onFinalizeFreeSegment();
                                  } else {
                                    onSetActiveFreeDrawSegment?.(null);
                                  }
                                } else {
                                  onSetActiveFreeDrawSegment?.({
                                    fromStopId: segFromStop.id,
                                    toStopId: segToStop.id,
                                    tool: activeFreeDrawSegment?.tool || 'click',
                                  });
                                }
                              }}
                              className={`px-2 py-1 rounded-md text-[10px] font-bold flex items-center space-x-1 cursor-pointer transition-colors ${
                                isDrawingThisSegment
                                  ? 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                                  : 'bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 border border-sky-500/40'
                              }`}
                            >
                              {isDrawingThisSegment ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>Done</span>
                                </>
                              ) : (
                                <>
                                  <Pencil className="w-3 h-3" />
                                  <span>{shapingCount > 0 ? 'Edit path' : 'Draw'}</span>
                                </>
                              )}
                            </button>
                          </div>

                          {isDrawingThisSegment && (
                            <div className="space-y-1.5 pt-1 border-t border-slate-800">
                              <div className="grid grid-cols-2 gap-1">
                                <button
                                  type="button"
                                  data-testid={`free-tool-click-${segIdx}`}
                                  onClick={() =>
                                    onSetActiveFreeDrawSegment?.({
                                      fromStopId: segFromStop.id,
                                      toStopId: segToStop.id,
                                      tool: 'click',
                                    })
                                  }
                                  className={`px-2 py-1 rounded text-[10px] font-semibold cursor-pointer ${
                                    activeFreeDrawSegment?.tool === 'click'
                                      ? 'bg-sky-500 text-slate-950'
                                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                  }`}
                                >
                                  Click points
                                </button>
                                <button
                                  type="button"
                                  data-testid={`free-tool-freehand-${segIdx}`}
                                  onClick={() =>
                                    onSetActiveFreeDrawSegment?.({
                                      fromStopId: segFromStop.id,
                                      toStopId: segToStop.id,
                                      tool: 'freehand',
                                    })
                                  }
                                  className={`px-2 py-1 rounded text-[10px] font-semibold cursor-pointer ${
                                    activeFreeDrawSegment?.tool === 'freehand'
                                      ? 'bg-sky-500 text-slate-950'
                                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                  }`}
                                >
                                  Freehand
                                </button>
                              </div>
                              <div className="flex items-center justify-between gap-1 text-[10px]">
                                <span className="text-slate-400">
                                  {activeFreeDrawSegment?.tool === 'freehand'
                                    ? 'Hold & drag on map'
                                    : 'Click map to add; drag handles'}
                                </span>
                                <div className="flex items-center space-x-1 shrink-0">
                                  <button
                                    type="button"
                                    data-testid={`free-undo-${segIdx}`}
                                    disabled={shapingCount === 0}
                                    onClick={() =>
                                      onUndoFreeSegmentPoint?.(segFromStop.id, segToStop.id)
                                    }
                                    title="Remove last point"
                                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 cursor-pointer"
                                  >
                                    <Undo2 className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`free-clear-${segIdx}`}
                                    disabled={shapingCount === 0}
                                    onClick={() =>
                                      onClearFreeSegmentPoints?.(segFromStop.id, segToStop.id)
                                    }
                                    title="Clear all drawn points"
                                    className="p-1 rounded bg-slate-800 hover:bg-red-500/20 disabled:opacity-40 text-slate-200 hover:text-red-300 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {isLegacyBike && (
                        <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[10px] text-amber-200">
                          <span>Legacy: Bike (read-only)</span>
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectSegmentTransportByPair(
                                segFromStop.id,
                                segToStop.id,
                                'car',
                                'driving'
                              )
                            }
                            className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-semibold cursor-pointer"
                          >
                            Convert to Car
                          </button>
                        </div>
                      )}
                    </div>
                  );
                };

                if (!isEnd) {
                  return renderSegmentControls(stop, stops[idx + 1], idx, `from ${label}`);
                }
                return null;
              })()}
            </div>
          );
        })}

        <button
          type="button"
          onClick={handleAddStop}
          className="text-xs font-semibold text-teal-400 hover:text-teal-300 flex items-center space-x-1 pt-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add another stop</span>
        </button>
      </div>

      {/* 3. Create My Route Primary CTA */}
      <div className="space-y-2">
        {canonicalRoute?.status === 'stale' && (
          <div
            data-testid="route-stale-badge"
            className="flex items-center space-x-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs"
          >
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Route modified — recalculate to update preview &amp; duration</span>
          </div>
        )}

        <div className="space-y-2">
          <button
            type="button"
            disabled={isBuildingRoute || !accessState.canCreateRoute}
            onClick={handleCreateJourney}
            data-testid="create-my-route-button"
            className="w-full py-3 px-4 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 font-extrabold text-sm shadow-lg shadow-teal-500/20 transition-all flex items-center justify-center space-x-2 cursor-pointer"
          >
            {isBuildingRoute ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Finding route...</span>
              </>
            ) : (
              <>
                <Navigation className="w-4 h-4" />
                <span>Create my route →</span>
              </>
            )}
          </button>
        </div>

        {canonicalRoute?.status === 'calculated' && activeRoute && activeRoute.points.length >= 2 && (
          <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-teal-500/10 border border-teal-500/30 text-teal-300 text-[11px]">
            <span>
              ✓ Route ready ({activeRoute.stats?.distanceKm || 0} km)
            </span>
            {onNext && (
              <button
                type="button"
                onClick={onNext}
                className="font-bold underline hover:text-teal-200 cursor-pointer"
              >
                Next: Map →
              </button>
            )}
          </div>
        )}
      </div>

      {/* B. Animation Duration */}
      <div className="space-y-3 pt-2 border-t border-slate-800" data-testid="route-duration-section">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase">
            LENGTH ?
          </span>
          <span className="text-[11px] font-mono text-slate-400" data-testid="selected-duration-label">
            {formatDurationDisplay(duration)} s
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {presets.map((presetSec) => {
            const meta = DURATION_PRESET_META[presetSec] || {
              title: `${presetSec}s Preset`,
              subtitle: 'Configured pace',
              testId: `duration-preset-${presetSec}`,
            };
            const isSelected =
              durationPreset !== 'custom' && (durationPreset === presetSec || duration === presetSec);
            return (
              <button
                key={presetSec}
                type="button"
                data-testid={meta.testId || `duration-preset-${presetSec}`}
                onClick={() => onSetDuration?.(presetSec, presetSec)}
                className={`p-3 rounded-xl border flex items-center justify-between transition-all duration-200 cursor-pointer ${
                  isSelected
                    ? 'bg-teal-500/10 border-teal-500 ring-2 ring-teal-500 text-teal-400'
                    : 'bg-[#1e293b] border-slate-700 text-slate-200 hover:border-teal-400'
                }`}
              >
                <div className="text-left">
                  <strong className="text-xs block">{meta.title}</strong>
                  <span className="text-[10px] text-slate-400">{meta.subtitle}</span>
                </div>
                <span className="font-mono text-sm font-bold">{presetSec} s</span>
              </button>
            );
          })}

          {/* Custom */}
          <button
            type="button"
            data-testid="duration-preset-custom"
            onClick={() => {
              const parsed = parseInt(customDurationText, 10);
              const targetDur = clampCustomDuration(
                Number.isFinite(parsed) ? parsed : duration,
                minDurationSec,
                maxDurationSec
              );
              setCustomDurationText(String(targetDur));
              onSetDuration?.(targetDur, 'custom');
            }}
            className={`p-3 rounded-xl border flex items-center justify-between transition-all duration-200 cursor-pointer ${
              durationPreset === 'custom'
                ? 'bg-teal-500/10 border-teal-500 ring-2 ring-teal-500 text-teal-400'
                : 'bg-[#1e293b] border-slate-700 text-slate-200 hover:border-teal-400'
            }`}
          >
            <div className="text-left">
              <strong className="text-xs block">Custom</strong>
              <span className="text-[10px] text-slate-400">User specified</span>
            </div>
            <span className="font-mono text-sm font-bold">{formatDurationDisplay(duration)} s</span>
          </button>
        </div>

        {/* Custom duration slider / input */}
        {durationPreset === 'custom' && (
          <div className="mt-2 p-3 bg-[#1e293b] border border-slate-700 rounded-xl space-y-2">
            <div className="flex justify-between items-center text-xs text-slate-300">
              <span>Set custom length:</span>
              <div className="flex items-center space-x-1 font-mono">
                <input
                  type="number"
                  aria-label="Custom animation duration in seconds"
                  data-testid="custom-duration-input"
                  min={minDurationSec}
                  max={maxDurationSec}
                  value={customDurationText}
                  onFocus={() => {
                    isEditingCustomDurationRef.current = true;
                  }}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setCustomDurationText(raw);
                    const parsed = parseInt(raw, 10);
                    if (Number.isFinite(parsed) && parsed >= minDurationSec && parsed <= maxDurationSec) {
                      onSetDuration?.(parsed, 'custom');
                    }
                  }}
                  onBlur={() => {
                    isEditingCustomDurationRef.current = false;
                    const parsed = parseInt(customDurationText, 10);
                    const clamped = clampCustomDuration(
                      Number.isFinite(parsed) ? parsed : duration,
                      minDurationSec,
                      maxDurationSec
                    );
                    setCustomDurationText(String(clamped));
                    if (clamped !== duration) {
                      onSetDuration?.(clamped, 'custom');
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const parsed = parseInt(customDurationText, 10);
                      const clamped = clampCustomDuration(
                        Number.isFinite(parsed) ? parsed : duration,
                        minDurationSec,
                        maxDurationSec
                      );
                      setCustomDurationText(String(clamped));
                      onSetDuration?.(clamped, 'custom');
                    }
                  }}
                  className="w-16 bg-slate-800 border border-slate-600 rounded px-2 py-0.5 text-center text-teal-400 font-bold"
                />
                <span>sec</span>
              </div>
            </div>
            <input
              type="range"
              aria-label="Custom animation duration slider"
              data-testid="custom-duration-slider"
              min={minDurationSec}
              max={maxDurationSec}
              step="1"
              value={clampCustomDuration(duration, minDurationSec, maxDurationSec)}
              onPointerDown={() => onStartInteraction?.()}
              onPointerUp={() => onEndInteraction?.()}
              onLostPointerCapture={() => onEndInteraction?.()}
              onPointerCancel={() => onCancelInteraction?.()}
              onKeyDown={(e) => {
                if (
                  [
                    'ArrowLeft',
                    'ArrowRight',
                    'ArrowUp',
                    'ArrowDown',
                    'Home',
                    'End',
                    'PageUp',
                    'PageDown',
                  ].includes(e.key) &&
                  !isSliderKeyActiveRef.current
                ) {
                  isSliderKeyActiveRef.current = true;
                  onStartInteraction?.();
                }
              }}
              onKeyUp={() => {
                if (isSliderKeyActiveRef.current) {
                  isSliderKeyActiveRef.current = false;
                  onEndInteraction?.();
                }
              }}
              onBlur={() => {
                isSliderKeyActiveRef.current = false;
                onEndInteraction?.();
              }}
              onChange={(e) => {
                const val = Math.max(5, Math.min(300, parseInt(e.target.value, 10) || 40));
                setCustomDurationText(String(val));
                onMoveInteraction?.();
                onSetDuration?.(val, 'custom');
              }}
              className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
            />
            <div className="flex justify-between text-[10px] text-slate-500">
              <span>5s</span>
              <span>150s</span>
              <span>300s (5 min)</span>
            </div>
          </div>
        )}
      </div>

      {/* C. Camera Movement */}
      <div className="space-y-3 pt-2 border-t border-slate-800" data-testid="route-camera-section">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase">
            CAMERA ?
          </span>
          <span className="text-[11px] font-mono text-slate-500 capitalize">
            {cameraPreset.replace(/_/g, ' ')}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {/* Preset 1: Fly Along */}
          <button
            type="button"
            data-testid="camera-preset-fly-along"
            onClick={() => onSetCameraPreset?.('fly_along')}
            className={`flex flex-col items-center justify-center p-3.5 rounded-xl border text-center transition-all duration-200 cursor-pointer ${
              cameraPreset === 'fly_along'
                ? 'bg-teal-500/10 border-teal-500 ring-2 ring-teal-500'
                : 'bg-[#1e293b] border-slate-700 hover:border-teal-400'
            }`}
          >
            <div className="w-10 h-7.5 flex items-center justify-center mb-2">
              <svg width="40" height="30" viewBox="0 0 40 30" fill="none" className="text-teal-400">
                <path
                  d="M5 25 C 15 22, 20 12, 35 6"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray="2 2"
                />
                <polygon points="35,6 27,6 31,12" fill="currentColor" />
                <circle cx="10" cy="23" r="2.5" fill="#f97316" />
              </svg>
            </div>
            <strong
              className={`text-xs font-bold leading-tight ${
                cameraPreset === 'fly_along' ? 'text-teal-400' : 'text-slate-200'
              }`}
            >
              Fly Along
            </strong>
            <span className="text-[10px] text-slate-400 mt-1 leading-snug line-clamp-2">
              Follows direction of travel
            </span>
          </button>

          {/* Preset 2: Whole Tour */}
          <button
            type="button"
            data-testid="camera-preset-whole-tour"
            onClick={() => onSetCameraPreset?.('whole_tour')}
            className={`flex flex-col items-center justify-center p-3.5 rounded-xl border text-center transition-all duration-200 cursor-pointer ${
              cameraPreset === 'whole_tour'
                ? 'bg-teal-500/10 border-teal-500 ring-2 ring-teal-500'
                : 'bg-[#1e293b] border-slate-700 hover:border-teal-400'
            }`}
          >
            <div className="w-10 h-7.5 flex items-center justify-center mb-2">
              <svg width="40" height="30" viewBox="0 0 40 30" fill="none" className="text-teal-400">
                <rect x="6" y="5" width="28" height="20" rx="3" stroke="#475569" strokeWidth="1.5" strokeDasharray="2 2" />
                <path d="M10 20 Q 20 8 30 18" stroke="#14b8a6" strokeWidth="2" strokeLinecap="round" />
                <circle cx="10" cy="20" r="2" fill="#14b8a6" />
                <circle cx="30" cy="18" r="2" fill="#ef4444" />
              </svg>
            </div>
            <strong
              className={`text-xs font-bold leading-tight ${
                cameraPreset === 'whole_tour' ? 'text-teal-400' : 'text-slate-200'
              }`}
            >
              Whole Tour
            </strong>
            <span className="text-[10px] text-slate-400 mt-1 leading-snug line-clamp-2">
              Shows complete route overview
            </span>
          </button>
        </div>

        {/* Zoom Slider directly under Camera Preset */}
        <div className="p-3 bg-[#1e293b]/70 border border-slate-700/80 rounded-xl space-y-1.5">
          {cameraPreset === 'whole_tour' ? (
            <>
              <div className="flex justify-between items-center text-slate-300">
                <span className="font-semibold">Whole Route Zoom</span>
                <span className="font-mono text-teal-400">
                  {wholeTourZoomOffset === 0 ? 'Auto-Fit (Max)' : `${wholeTourZoomOffset.toFixed(1)}`}
                </span>
              </div>
              <input
                type="range"
                min="-4.0"
                max="0.0"
                step="0.1"
                aria-label="Whole route zoom"
                value={wholeTourZoomOffset}
                onChange={(e) => onSetWholeTourZoomOffset?.(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>Wider View</span>
                <span>Fit Route</span>
              </div>
            </>
          ) : (
            <>
              <div className="flex justify-between items-center text-slate-300">
                <span className="font-semibold">Fly Along Zoom</span>
                <span className="font-mono text-teal-400">{clampFlyAlongZoom(followZoom).toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={FLY_ALONG_MIN_ZOOM}
                max={FLY_ALONG_MAX_ZOOM}
                step="0.5"
                aria-label="Fly along zoom"
                value={clampFlyAlongZoom(followZoom)}
                onChange={(e) => onSetFollowZoom?.(clampFlyAlongZoom(parseFloat(e.target.value)))}
                className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>Wide</span>
                <span>Close</span>
              </div>
            </>
          )}
        </div>
      </div>

      {onNext && (
        <div className="pt-4 mt-auto border-t border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onNext}
            className="px-6 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-sm shadow-lg shadow-teal-500/20 transition-all flex items-center space-x-2 cursor-pointer"
          >
            <span>Next: Map</span>
            <span>→</span>
          </button>
        </div>
      )}
    </aside>
  );
});
