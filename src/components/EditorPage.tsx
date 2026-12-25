import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  MapProject,
  StepId,
  Route,
  MapTheme,
  RoutePoint,
  MapSign,
  OverlayConfig,
  CameraBlock,
  CameraModePreset,
  AspectRatioOption,
  DurationPreset,
  DestinationPreview,
  CanonicalRoute,
  Scene,
  QuickPreviewState,
  ShapingPoint,
} from '../types';
import { CatmullRom3DPath } from '../utils/catmullRom3DPath';
import { getAdaptedCanonicalRoute } from '../utils/routeAdapter';
import {
  applySegmentSpeedUpdate,
  applyTotalDurationCalculatedRouteTiming,
  getGlobalTimeForScene,
  lookupProjectTimelineState,
  lookupQuickPreviewDistanceProgress,
  precomputeProjectTimeline,
  precomputeQuickPreviewTiming,
  rebaseRouteTimingForSceneDuration,
  rebaseRouteTimingForScenes,
  resolveInitialLastCalculatedRoute,
  resolveProjectFps,
  formatDurationDisplay,
} from '../utils/routeTiming';
import { shouldHandleGlobalShortcut } from '../utils/keyboardShortcuts';
import { projectStorage } from '../utils/indexedDbStorage';
import { MapViewer, MapViewerHandle } from './MapViewer';
import { RouteEditorPanel } from './RouteEditorPanel';
import { SignsEditorPanel } from './SignsEditorPanel';
import { OverlaysEditorPanel } from './OverlaysEditorPanel';
import { MobileSheetHeader, MobileBottomStageBar } from './MobileStageNav';
import { TabletDrawerContainer } from './TabletDrawerContainer';
import {
  useResponsiveLayout,
  getStageForStep,
  getDefaultStepForStage,
  MobileStageId,
  MobileSheetSnap,
} from '../utils/useResponsiveLayout';
import { Play, Pause, HelpCircle, Download, PanelLeftClose, PanelLeftOpen, RotateCcw } from 'lucide-react';
import {
  SnapProfile,
  getRoadRoute,
  buildFreeModeSegmentPoints,
  buildJourneyWithSegments,
  concatenateSegmentGeometries,
  finalizeCanonicalFreeModeSegments,
} from '../utils/roadRouter';
import {
  buildStopLabelDescriptors,
  drawStopPinAndLabelOnCanvas,
} from '../utils/stopLabels';
import {
  ensureTitleFontLoaded,
  drawTitleOverlayOnCanvas,
  drawInfoCardOnCanvas,
  buildInfoCardTelemetryText,
  drawPhotoBadgesOnCanvas,
  drawSignCardOnCanvas,
  drawNormalAlwaysSignOnCanvas,
  computeSignCardLayout,
  drawMapCreditOnCanvas,
} from '../utils/overlayVisuals';
import { loadTitleFontsConfig } from '../utils/titleFonts';
import { useAppConfig } from '../config/appConfig';
import { getAppAccessState } from '../services/appAccessService';
import { useAppAccessState } from '../services/useAppAccessState';
import { recordCompletedVideoExport, useAppCoreState } from '../services/appCoreSession';
import { notifyDesktopExportActive } from '../platform/platformAdapter';
import { calculateTrackStats } from '../utils/gpxParser';
import { exportProjectFile } from '../utils/projectStorage';
import {
  startCanvasRecording,
  getLogicalExportStageSize,
  getExportPixelRatio,
  resolveExportSceneAtTime,
} from '../utils/videoRecorder';
import {
  buildScenePhotoSchedule,
  evaluatePhotoPresentationAtTime,
  computePhotoLayout,
  formatPhotoDistanceKm,
  getAlwaysVisibleSigns,
} from '../utils/photoTimeline';
import { notify, dismissNotification } from '../utils/notificationStore';
import {
  mapPresetToCameraBlocks,
  shortestAngularDiff,
  FLY_ALONG_DEFAULT_ZOOM,
  clampFlyAlongZoom,
} from '../utils/cameraPresetMapper';
import { getSmoothSnakePath } from '../utils/snakePathInterpolation';
import {
  PRIMARY_THEMES,
  MORE_THEMES_LIST,
  LABEL_LANGUAGES,
} from '../constants/themes';

interface EditorPageProps {
  project: MapProject;
  onUpdateProject: (updater: (prev: MapProject) => MapProject) => void;
  onBackToHome: () => void;
  onImportGPX: (
    file: File,
    options?: { importWaypoints: boolean; createDayEndSigns: boolean },
    sceneIndex?: number
  ) => void;
  onShowExpirationModal?: () => void;
  onOpenAccountModal?: () => void;
}

/** Visual preview swatch rendering land, water, road, and animated path for a map theme */
const ThemeSwatch: React.FC<{ info: MapTheme }> = ({ info }) => {
  const [land, water, road] = info.swatch;
  const isSat = info.id === 'satellite';
  return (
    <svg className="theme-swatch" viewBox="0 0 80 48" aria-hidden="true">
      <rect width="80" height="48" fill={land} />
      {isSat && (
        <>
          <ellipse cx="22" cy="14" rx="18" ry="9" fill={road} opacity="0.55" />
          <ellipse cx="52" cy="36" rx="16" ry="8" fill={road} opacity="0.4" />
        </>
      )}
      <path
        d="M50 0 C56 12 68 14 80 12 V0Z M0 32 C12 28 20 38 28 48 H0Z"
        fill={water}
      />
      {!isSat && (
        <path
          d="M0 24 C22 18 36 28 56 20 S74 16 80 24"
          fill="none"
          stroke={road}
          strokeWidth="3"
        />
      )}
      <path
        d="M10 38 C26 30 42 14 70 18"
        fill="none"
        stroke="#ff4d2e"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
};

const ASPECT_RATIO_META: Record<string, {
  label: string;
  sub: string;
  boxClass: string;
  testId?: string;
}> = {
  '16:9': {
    label: 'Landscape',
    sub: '1920 × 1080',
    boxClass: 'w-10 h-6 border-2 border-current rounded-sm mb-2 flex items-center justify-center text-slate-400',
    testId: 'format-option-16-9',
  },
  '9:16': {
    label: 'Vertical',
    sub: 'Reels / Shorts',
    boxClass: 'w-6 h-8 border-2 border-current rounded-sm mb-1.5 flex items-center justify-center text-slate-400',
    testId: 'format-option-9-16',
  },
  '1:1': {
    label: 'Square',
    sub: '1080 × 1080',
    boxClass: 'w-7 h-7 border-2 border-current rounded-sm mb-2 flex items-center justify-center text-slate-400',
    testId: 'format-option-1-1',
  },
  '4:5': {
    label: 'Portrait (Legacy)',
    sub: '4:5 Format',
    boxClass: 'w-6 h-7.5 border-2 border-current rounded-sm mb-2 flex items-center justify-center text-slate-400',
    testId: 'format-option-4-5',
  },
  '21:9': {
    label: 'Cinema (Legacy)',
    sub: '21:9 Ultra-wide',
    boxClass: 'w-11 h-5 border-2 border-current rounded-sm mb-2 flex items-center justify-center text-slate-400',
    testId: 'format-option-21-9',
  },
};

export const EditorPage: React.FC<EditorPageProps> = ({
  project,
  onUpdateProject,
  onBackToHome,
  onImportGPX,
  onShowExpirationModal,
  onOpenAccountModal,
}) => {
  const appCore = useAppCoreState();
  const appConfig = useAppConfig();
  const accessState = useAppAccessState();
  const [currentStep, setCurrentStep] = useState<StepId>('route');
  const [selectedPhotoSignId, setSelectedPhotoSignId] = useState<string | null>(null);
  const [activeFreeDrawSegment, setActiveFreeDrawSegment] = useState<{
    fromStopId: string;
    toStopId: string;
    tool: 'click' | 'freehand';
  } | null>(null);

  useEffect(() => {
    if (currentStep !== 'route' && activeFreeDrawSegment !== null) {
      void finalizeFreeModeDrawing();
    }
  }, [currentStep, activeFreeDrawSegment]);

  // Lock body scroll while in editor; restore on unmount for homepage
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const mapViewerRef = useRef<MapViewerHandle | null>(null);
  const currentTimeRef = useRef<number>(0);
  const lastTimelineUIUpdateRef = useRef<number>(0);
  const lastQuickPreviewUIUpdateRef = useRef<number>(0);

  if (!isPlaying) {
    currentTimeRef.current = currentTime;
  }
  const [moreThemesOpen, setMoreThemesOpen] = useState(false);
  const [snapProfile, setSnapProfile] = useState<SnapProfile>('driving');
  const [routingInterval, setRoutingInterval] = useState<number | 'auto'>(0.1);
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);

  // Responsive layout state (Desktop / Tablet Drawer / iPhone 4-Stage Sheet)
  const { tier, experience } = useResponsiveLayout();
  const [tabletDrawerOpen, setTabletDrawerOpen] = useState(true);
  const [mobileSheetSnap, setMobileSheetSnap] = useState<MobileSheetSnap>('split');
  const [lastStepByStage, setLastStepByStage] = useState<Record<MobileStageId, StepId>>({
    journey: 'route',
    style: 'map',
    personalize: 'title',
    video: 'preview',
  });

  useEffect(() => {
    const stageId = getStageForStep(currentStep);
    setLastStepByStage((prev) =>
      prev[stageId] === currentStep ? prev : { ...prev, [stageId]: currentStep }
    );
  }, [currentStep]);

  const handleSelectMobileStage = (stageId: MobileStageId) => {
    const targetStep = lastStepByStage[stageId] || getDefaultStepForStage(stageId);
    setCurrentStep(targetStep);
    if (mobileSheetSnap === 'map') {
      setMobileSheetSnap('split');
    }
  };

  // Command+Z Undo / Redo action history stack (Unified project-wide, max 20 entries)
  const MAX_UNDO_ENTRIES = 20;
  type HistoryEntry = {
    project: MapProject;
    lastCalculatedRoute: CanonicalRoute | null;
  };
  const undoStackRef = useRef<HistoryEntry[]>([]);
  const redoStackRef = useRef<HistoryEntry[]>([]);
  const isInteractionActiveRef = useRef<boolean>(false);
  const hasInteractionMovedRef = useRef<boolean>(false);
  const preInteractionSnapshotRef = useRef<HistoryEntry | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const lastCalculatedRouteRef = useRef<CanonicalRoute | null>(null);
  const lastCalculatedProjectIdRef = useRef<string>(project.id);
  const lastCalculatedInitAttemptedRef = useRef<boolean>(false);
  if (lastCalculatedProjectIdRef.current !== project.id) {
    lastCalculatedProjectIdRef.current = project.id;
    lastCalculatedRouteRef.current = null;
    lastCalculatedInitAttemptedRef.current = false;
  }
  const currentCanonicalForRef = project.routes?.[0];
  if (
    !currentCanonicalForRef?.calculatedGeometry ||
    currentCanonicalForRef.calculatedGeometry.length < 2
  ) {
    lastCalculatedRouteRef.current = null;
  } else if (currentCanonicalForRef.status === 'calculated') {
    const resolvedBaseline = resolveInitialLastCalculatedRoute(
      currentCanonicalForRef,
      project.scenes,
      resolveProjectFps(project.fps)
    );
    if (resolvedBaseline) {
      lastCalculatedRouteRef.current = resolvedBaseline;
    }
    lastCalculatedInitAttemptedRef.current = true;
  } else if (
    currentCanonicalForRef.status === 'stale' &&
    lastCalculatedRouteRef.current === null &&
    !lastCalculatedInitAttemptedRef.current
  ) {
    lastCalculatedInitAttemptedRef.current = true;
    const resolvedBaseline = resolveInitialLastCalculatedRoute(
      currentCanonicalForRef,
      project.scenes,
      resolveProjectFps(project.fps)
    );
    if (resolvedBaseline) {
      lastCalculatedRouteRef.current = resolvedBaseline;
    }
  }

  const captureHistoryEntry = (): HistoryEntry => ({
    project: JSON.parse(JSON.stringify(projectRef.current)),
    lastCalculatedRoute: lastCalculatedRouteRef.current
      ? JSON.parse(JSON.stringify(lastCalculatedRouteRef.current))
      : null,
  });

  // Explicit drag interaction lifecycle handling:
  // 1. Pointer-down starts tracking, but does not yet create a history entry
  const beginTrackingInteraction = () => {
    isInteractionActiveRef.current = true;
    hasInteractionMovedRef.current = false;
    preInteractionSnapshotRef.current = captureHistoryEntry();
  };

  // 2. The first actual position change captures the pre-drag project snapshot
  const notifyInteractionMoved = () => {
    if (isInteractionActiveRef.current && !hasInteractionMovedRef.current) {
      hasInteractionMovedRef.current = true;
      if (preInteractionSnapshotRef.current) {
        undoStackRef.current.push(preInteractionSnapshotRef.current);
        if (undoStackRef.current.length > MAX_UNDO_ENTRIES) {
          undoStackRef.current.shift();
        }
        redoStackRef.current = [];
      }
    }
  };

  // 3. Normal completion (pointer-up): commits the drag and its single undo snapshot
  const endTrackingInteraction = () => {
    if (!isInteractionActiveRef.current) return;
    isInteractionActiveRef.current = false;
    hasInteractionMovedRef.current = false;
    preInteractionSnapshotRef.current = null;
  };

  // 4. Cancellation (pointer-cancel, lost pointer capture, or interrupted drag):
  // Restores the project back to the pre-drag snapshot and removes the pending undo entry
  const cancelTrackingInteraction = () => {
    if (!isInteractionActiveRef.current) return;
    const entryToRestore = preInteractionSnapshotRef.current;
    const hadMoved = hasInteractionMovedRef.current;

    isInteractionActiveRef.current = false;
    hasInteractionMovedRef.current = false;
    preInteractionSnapshotRef.current = null;

    if (hadMoved && entryToRestore) {
      if (undoStackRef.current.length > 0) {
        undoStackRef.current.pop();
      }
      lastCalculatedRouteRef.current = entryToRestore.lastCalculatedRoute;
      onUpdateProject((_prev) => ({
        ...entryToRestore.project,
        updatedAt: Date.now(),
      }));
    }
  };

  // Unconditionally captures a snapshot for a discrete completed user action.
  // Suppressed during an active drag interaction to prevent partial history pollution.
  const pushUndoSnapshot = () => {
    if (isInteractionActiveRef.current) return;

    undoStackRef.current.push(captureHistoryEntry());
    if (undoStackRef.current.length > MAX_UNDO_ENTRIES) {
      undoStackRef.current.shift();
    }
    redoStackRef.current = [];
  };

  const handleUndo = () => {
    // Prevent Undo during an active drag interaction
    if (isInteractionActiveRef.current) return;
    if (undoStackRef.current.length === 0) return;
    const previousEntry: HistoryEntry = undoStackRef.current.pop()!;
    redoStackRef.current.push(captureHistoryEntry());
    if (redoStackRef.current.length > MAX_UNDO_ENTRIES) {
      redoStackRef.current.shift();
    }

    lastCalculatedRouteRef.current =
      previousEntry.project.routes?.[0]?.status === 'calculated'
        ? previousEntry.project.routes[0]
        : previousEntry.lastCalculatedRoute;

    onUpdateProject((_prev) => ({
      ...previousEntry.project,
      updatedAt: Date.now(),
    }));
  };

  const handleRedo = () => {
    // Prevent Redo during an active drag interaction
    if (isInteractionActiveRef.current) return;
    if (redoStackRef.current.length === 0) return;
    const nextEntry: HistoryEntry = redoStackRef.current.pop()!;
    undoStackRef.current.push(captureHistoryEntry());
    if (undoStackRef.current.length > MAX_UNDO_ENTRIES) {
      undoStackRef.current.shift();
    }

    lastCalculatedRouteRef.current =
      nextEntry.project.routes?.[0]?.status === 'calculated'
        ? nextEntry.project.routes[0]
        : nextEntry.lastCalculatedRoute;

    onUpdateProject((_prev) => ({
      ...nextEntry.project,
      updatedAt: Date.now(),
    }));
  };

  // Camera settings state (Follow, Still, Tripod, Orbit)
  const initialPreset: CameraModePreset = project.cameraPreset || 'whole_tour';
  const [cameraMode, setCameraMode] = useState<'follow' | 'still' | 'orbit' | 'tripod'>(
    initialPreset === 'whole_tour' ? 'still' : 'follow'
  );
  const [followOrient, setFollowOrient] = useState<'north' | 'heading'>(
    initialPreset === 'fly_along' ? 'heading' : 'north'
  );
  const [rotateOffset, setRotateOffset] = useState<number>(0);
  const [followZoom, setFollowZoom] = useState(() => {
    const raw = project.cameraSettings?.zoom;
    if (initialPreset === 'fly_along') return clampFlyAlongZoom(raw);
    return raw ?? 8;
  });
  const [wholeTourZoomOffset, setWholeTourZoomOffset] = useState(
    project.cameraSettings?.wholeTourZoomOffset ?? 0
  );
  const [tilt, setTilt] = useState(initialPreset === 'fly_along' ? 50 : (initialPreset === 'whole_tour' ? 10 : 0));
  const [lookAhead] = useState(0.15);
  const [distanceKm, setDistanceKm] = useState<number>(2.3);
  const [heightKm, setHeightKm] = useState<number>(2.9);
  const [orbitDirection, setOrbitDirection] = useState<'clockwise' | 'anticlockwise'>('clockwise');

  // In-browser video rendering state (isolated from editor playback & camera)
  const [isRendering, setIsRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderStatus, setRenderStatus] = useState('');
  const [renderAllScenes, setRenderAllScenes] = useState(false);
  const [exportSceneIndex, setExportSceneIndex] = useState(0);
  const [exportSceneTime, setExportSceneTime] = useState(0);
  const [exportConfig, setExportConfig] = useState<{
    aspectRatio: AspectRatioOption;
    size: 480 | 720 | 1080 | 1440 | 2160;
    renderAllScenes: boolean;
    initialSceneIndex: number;
    durationSec: number;
    fps: number;
  } | null>(null);
  const exportStageRef = useRef<HTMLDivElement>(null);
  const exportMapViewerRef = useRef<MapViewerHandle | null>(null);
  const exportRecorderRef = useRef<{ stop: () => void } | null>(null);
  const exportSessionIdRef = useRef<number>(0);
  const exportSceneIdxRef = useRef<number>(0);
  const lastExportUIUpdateRef = useRef<number>(0);
  const exportErrorNotifIdRef = useRef<string | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const [creditCopied, setCreditCopied] = useState(false);
  const [fitRouteRequested, setFitRouteRequested] = useState<Route | null>(null);
  const [destinationPreview, setDestinationPreview] = useState<DestinationPreview | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTab, setHelpTab] = useState<'guide' | 'shortcuts' | 'heic'>('guide');
  const [aboutOpen, setAboutOpen] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const canonicalRoute = project.routes?.[0];
  const projectRoutes: Route[] = useMemo(
    () => [getAdaptedCanonicalRoute(canonicalRoute)],
    [canonicalRoute]
  );

  // Quick Route Preview state (controlled by authoritative scene Length)
  const [quickPreviewState, setQuickPreviewState] = useState<QuickPreviewState>('idle');
  const [quickPreviewProgress, setQuickPreviewProgress] = useState<number>(0);

  const previewRafRef = useRef<number | null>(null);
  const previewLastTimeRef = useRef<number>(0);
  const previewProgressRef = useRef<number>(0);
  if (quickPreviewState !== 'playing') {
    previewProgressRef.current = quickPreviewProgress;
  }

  const activeScene = project.scenes[activeSceneIndex] || project.scenes[0];
  const [activeRouteId, setActiveRouteId] = useState<string>(
    projectRoutes[0]?.id || 'route-1'
  );

  const duration = activeScene?.duration || 40;
  const mapLabels = activeScene?.mapLabels ?? true;
  const labelLang = activeScene?.labelLang ?? '';
  const regions = activeScene?.regions ?? false;
  const selectedExtraTheme = MORE_THEMES_LIST.find((t) => t.id === activeScene?.mapThemeId);

  useEffect(() => {
    void loadTitleFontsConfig();
  }, []);

  useEffect(() => {
    const fontId = activeScene?.overlays?.titleFont;
    if (fontId) {
      void ensureTitleFontLoaded(fontId);
    }
  }, [activeScene?.overlays?.titleFont]);

  // Active camera keyframe block resolution
  const playheadRatio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
  const sortedCameraBlocks = (activeScene.cameraBlocks || []).slice().sort((a, b) => a.tRatio - b.tRatio);
  const activeCameraBlock = sortedCameraBlocks.filter((cb) => cb.tRatio <= playheadRatio).pop() || null;

  // Single consistent distance-normalized progress model derived from CatmullRom3DPath
  const previewPathEngine = useMemo(() => {
    const pts = (canonicalRoute?.calculatedGeometry && canonicalRoute.calculatedGeometry.length > 0)
      ? canonicalRoute.calculatedGeometry
      : (projectRoutes[0]?.points || []);
    return new CatmullRom3DPath(pts);
  }, [canonicalRoute?.calculatedGeometry, projectRoutes]);

  const totalPreviewDistanceKm = previewPathEngine.getTotalDistanceKm();
  const projectFps = resolveProjectFps(project.fps);
  const precomputedQuickPreviewTiming = useMemo(
    () => precomputeQuickPreviewTiming(canonicalRoute, projectFps),
    [canonicalRoute, projectFps]
  );
  const precomputedQuickPreviewTimingRef = useRef(precomputedQuickPreviewTiming);
  precomputedQuickPreviewTimingRef.current = precomputedQuickPreviewTiming;

  const precomputedProjectTimeline = useMemo(() => {
    if (
      !canonicalRoute ||
      !Array.isArray(canonicalRoute.segments) ||
      canonicalRoute.segments.length === 0
    ) {
      return null;
    }
    return precomputeProjectTimeline(canonicalRoute, project.scenes, projectFps);
  }, [canonicalRoute, project.scenes, projectFps]);
  const precomputedProjectTimelineRef = useRef(precomputedProjectTimeline);
  precomputedProjectTimelineRef.current = precomputedProjectTimeline;

  const resolveSceneTimelineContext = (
    sceneIdx: number,
    localTimeSec: number,
    precomputedOverride = precomputedProjectTimelineRef.current,
    scenesList = projectRef.current.scenes
  ) => {
    if (!precomputedOverride || !precomputedOverride.ok) {
      return null;
    }
    const globalTimeSec = getGlobalTimeForScene(scenesList, sceneIdx, localTimeSec);
    const state = lookupProjectTimelineState(precomputedOverride, globalTimeSec);
    if (!state.ok) return null;
    return {
      phase: state.phase,
      sceneIndex: state.sceneIndex,
      localTimeSec: state.localTime,
      routeClockSec: state.routeClockSec,
      totalRouteDurationSec: state.totalRouteDurationSec,
      routeDistanceProgress: state.routeDistanceProgress,
      activeSegmentIndex: state.activeSegmentIndex,
      segmentTimings: precomputedOverride.segmentTimings,
    };
  };

  const resolveSceneRouteDistanceProgress = (
    sceneIdx: number,
    localTimeSec: number,
    precomputedOverride = precomputedProjectTimelineRef.current,
    scenesList = projectRef.current.scenes
  ): number => {
    const activeDur = scenesList[sceneIdx]?.duration || 0;
    const linearFallback =
      activeDur > 0 ? Math.max(0, Math.min(1, localTimeSec / activeDur)) : 0;
    if (!precomputedOverride) {
      return linearFallback;
    }
    const globalTimeSec = getGlobalTimeForScene(scenesList, sceneIdx, localTimeSec);
    const state = lookupProjectTimelineState(precomputedOverride, globalTimeSec);
    return state.ok ? state.routeDistanceProgress : linearFallback;
  };

  const resolveQuickPreviewRouteProgress = (
    normalizedProgress: number,
    precomputedOverride = precomputedProjectTimelineRef.current,
    scenesList = projectRef.current.scenes
  ): number => {
    const clampedProgress = Math.max(0, Math.min(1, normalizedProgress));
    if (precomputedOverride && scenesList && scenesList.length > 0) {
      const sceneIdx = Math.min(activeSceneIndex, scenesList.length - 1);
      const sceneDur = scenesList[sceneIdx]?.duration || duration;
      return resolveSceneRouteDistanceProgress(
        sceneIdx,
        clampedProgress * sceneDur,
        precomputedOverride,
        scenesList
      );
    }
    return lookupQuickPreviewDistanceProgress(
      precomputedQuickPreviewTimingRef.current,
      clampedProgress
    );
  };

  const quickPreviewDistanceProgress = resolveQuickPreviewRouteProgress(
    quickPreviewProgress,
    precomputedProjectTimeline,
    project.scenes
  );
  const remainingPreviewDistanceKm = previewPathEngine.getRemainingDistanceKm(
    quickPreviewDistanceProgress
  );

  const scenePhotoSchedule = useMemo(() => {
    const pts =
      canonicalRoute?.calculatedGeometry && canonicalRoute.calculatedGeometry.length > 0
        ? canonicalRoute.calculatedGeometry
        : projectRoutes[0]?.points || [];
    return buildScenePhotoSchedule({
      signs: activeScene.signs || [],
      routePoints: pts,
      totalRouteDistanceKm: totalPreviewDistanceKm,
      precomputedTimeline: precomputedProjectTimeline,
      sceneIndex: activeSceneIndex,
      sceneDurationSec: duration,
      unit: activeScene.overlays?.unit,
    });
  }, [
    activeScene.signs,
    activeScene.overlays?.unit,
    activeSceneIndex,
    duration,
    canonicalRoute?.calculatedGeometry,
    projectRoutes,
    totalPreviewDistanceKm,
    precomputedProjectTimeline,
  ]);

  const invalidateRouteAndStopPreview = () => {
    if (previewRafRef.current !== null) {
      cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
    setQuickPreviewState('idle');
    setQuickPreviewProgress(0);
    previewProgressRef.current = 0;
    mapViewerRef.current?.updatePlaybackFrame({
      progress: 0,
      currentTime: 0,
      dtSec: 0,
      rafTime: performance.now(),
      isPlaying: false,
      isQuickPreview: false,
      isSeek: true,
    });
  };

  const stopQuickPreview = () => {
    invalidateRouteAndStopPreview();
  };

  const pauseQuickPreview = () => {
    if (previewRafRef.current !== null) {
      cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
    setQuickPreviewState('paused');
    mapViewerRef.current?.updatePlaybackFrame({
      progress: resolveQuickPreviewRouteProgress(previewProgressRef.current),
      currentTime: previewProgressRef.current * duration,
      dtSec: 0,
      rafTime: performance.now(),
      isPlaying: false,
      isQuickPreview: true,
      isSeek: true,
    });
  };

  const resumeQuickPreview = () => {
    if (totalPreviewDistanceKm <= 0) {
      setQuickPreviewState('finished');
      setQuickPreviewProgress(1);
      previewProgressRef.current = 1;
      return;
    }
    previewLastTimeRef.current = performance.now();
    lastQuickPreviewUIUpdateRef.current = performance.now();
    setQuickPreviewState('playing');
  };

  const startQuickPreview = async () => {
    let effectiveDistanceKm = totalPreviewDistanceKm;
    const currentCanonical = projectRef.current.routes?.[0];
    if (
      activeFreeDrawSegment !== null ||
      (currentCanonical?.segments?.some((s) => s.creationMode === 'free' && s.status !== 'calculated'))
    ) {
      const finalized = await finalizeFreeModeDrawing();
      if (finalized?.stats?.distanceKm && finalized.stats.distanceKm > 0) {
        effectiveDistanceKm = finalized.stats.distanceKm;
      }
    }
    if (effectiveDistanceKm <= 0) {
      setQuickPreviewState('finished');
      setQuickPreviewProgress(1);
      previewProgressRef.current = 1;
      return;
    }
    setQuickPreviewProgress(0);
    previewProgressRef.current = 0;
    previewLastTimeRef.current = performance.now();
    lastQuickPreviewUIUpdateRef.current = performance.now();
    setQuickPreviewState('playing');
  };

  const restartQuickPreview = () => {
    setQuickPreviewProgress(0);
    previewProgressRef.current = 0;
    if (totalPreviewDistanceKm <= 0) {
      setQuickPreviewState('finished');
      return;
    }
    previewLastTimeRef.current = performance.now();
    lastQuickPreviewUIUpdateRef.current = performance.now();
    setQuickPreviewState('playing');
  };

  const handleSeekQuickPreview = (p: number) => {
    const clamped = Math.max(0, Math.min(1, p));
    previewProgressRef.current = clamped;
    setQuickPreviewProgress(clamped);
    setQuickPreviewState((prev) => (prev === 'idle' || prev === 'finished' ? 'paused' : prev));
    mapViewerRef.current?.updatePlaybackFrame({
      progress: resolveQuickPreviewRouteProgress(clamped),
      currentTime: clamped * duration,
      dtSec: 0,
      rafTime: performance.now(),
      isPlaying: false,
      isQuickPreview: true,
      isSeek: true,
    });
  };

  // Quick Preview Animation Loop: driven by authoritative scene Length (duration) and project timeline
  useEffect(() => {
    if (quickPreviewState !== 'playing') {
      if (previewRafRef.current !== null) {
        cancelAnimationFrame(previewRafRef.current);
        previewRafRef.current = null;
      }
      return;
    }

    const durationSec = duration;

    if (durationSec <= 0 || totalPreviewDistanceKm <= 0) {
      setQuickPreviewState('finished');
      setQuickPreviewProgress(1);
      previewProgressRef.current = 1;
      mapViewerRef.current?.updatePlaybackFrame({
        progress: resolveQuickPreviewRouteProgress(1),
        currentTime: durationSec,
        dtSec: 0,
        rafTime: performance.now(),
        isPlaying: false,
        isQuickPreview: true,
      });
      return;
    }

    previewLastTimeRef.current = performance.now();
    lastQuickPreviewUIUpdateRef.current = performance.now();

    const tick = (now: number) => {
      const deltaSec = (now - previewLastTimeRef.current) / 1000;
      previewLastTimeRef.current = now;

      const progressDelta = deltaSec / durationSec;
      const nextProgress = Math.min(1, previewProgressRef.current + progressDelta);
      previewProgressRef.current = nextProgress;

      if (nextProgress >= 1) {
        previewProgressRef.current = 1;
        setQuickPreviewProgress(1);
        setQuickPreviewState('finished');
        previewRafRef.current = null;
        mapViewerRef.current?.updatePlaybackFrame({
          progress: resolveQuickPreviewRouteProgress(1),
          timelineState: resolveSceneTimelineContext(activeSceneIndex, durationSec),
          currentTime: durationSec,
          dtSec: deltaSec,
          rafTime: now,
          isPlaying: false,
          isQuickPreview: true,
        });
      } else {
        // Correction E: Schedule next frame's rAF callback FIRST (before updatePlaybackFrame triggers MapLibre's repaint rAF)
        // so the authoritative playback clock always runs as Callback #1 ahead of MapLibre's _render (Callback #2) in every frame.
        previewRafRef.current = requestAnimationFrame(tick);

        // High-frequency 60Hz update directly to MapViewer (camera, vehicle, SVG route)
        mapViewerRef.current?.updatePlaybackFrame({
          progress: resolveQuickPreviewRouteProgress(nextProgress),
          timelineState: resolveSceneTimelineContext(activeSceneIndex, nextProgress * durationSec),
          currentTime: nextProgress * durationSec,
          dtSec: deltaSec,
          rafTime: now,
          isPlaying: false,
          isQuickPreview: true,
        });

        // Throttle React state update to ~30Hz (interval >= 33ms)
        if (now - lastQuickPreviewUIUpdateRef.current >= 33) {
          lastQuickPreviewUIUpdateRef.current = now;
          setQuickPreviewProgress(nextProgress);
        }
      }
    };

    previewRafRef.current = requestAnimationFrame(tick);
    mapViewerRef.current?.updatePlaybackFrame({
      progress: resolveQuickPreviewRouteProgress(previewProgressRef.current),
      timelineState: resolveSceneTimelineContext(
        activeSceneIndex,
        previewProgressRef.current * durationSec
      ),
      dtSec: 0,
      rafTime: previewLastTimeRef.current,
      isPlaying: false,
      isQuickPreview: true,
    });

    return () => {
      if (previewRafRef.current !== null) {
        cancelAnimationFrame(previewRafRef.current);
        previewRafRef.current = null;
      }
    };
  }, [quickPreviewState, duration, totalPreviewDistanceKm, activeSceneIndex]);

  // Automatically exit preview mode if stepping away from 'route'
  useEffect(() => {
    if (currentStep !== 'route' && quickPreviewState !== 'idle') {
      invalidateRouteAndStopPreview();
    }
  }, [currentStep, quickPreviewState]);

  const fullPreviewRouteProgress = resolveSceneRouteDistanceProgress(
    activeSceneIndex,
    currentTime,
    precomputedProjectTimeline,
    project.scenes
  );

  const handleSeekTimeline = (t: number) => {
    const clamped = Math.max(0, Math.min(duration, t));
    currentTimeRef.current = clamped;
    setCurrentTime(clamped);
    const progress = resolveSceneRouteDistanceProgress(activeSceneIndex, clamped);
    mapViewerRef.current?.updatePlaybackFrame({
      progress,
      timelineState: resolveSceneTimelineContext(activeSceneIndex, clamped),
      currentTime: clamped,
      dtSec: 0,
      rafTime: performance.now(),
      isPlaying,
      isQuickPreview: false,
      isSeek: true,
    });
  };

  // Animation timeline playhead loop
  useEffect(() => {
    if (!isPlaying) return;
    let lastTime = performance.now();
    lastTimelineUIUpdateRef.current = performance.now();
    let frameId: number;

    const loop = (now: number) => {
      const deltaSec = (now - lastTime) / 1000;
      lastTime = now;

      const nextTime = currentTimeRef.current + deltaSec;

      if (nextTime >= duration) {
        currentTimeRef.current = duration;
        setCurrentTime(duration);
        setIsPlaying(false);
        mapViewerRef.current?.updatePlaybackFrame({
          progress: resolveSceneRouteDistanceProgress(activeSceneIndex, duration),
          timelineState: resolveSceneTimelineContext(activeSceneIndex, duration),
          currentTime: duration,
          dtSec: deltaSec,
          rafTime: now,
          isPlaying: false,
          isQuickPreview: false,
        });
        return;
      }

      currentTimeRef.current = nextTime;
      const progress = resolveSceneRouteDistanceProgress(activeSceneIndex, nextTime);

      // Correction E: Schedule next frame's rAF callback FIRST (before updatePlaybackFrame triggers MapLibre's repaint rAF)
      // so the authoritative playback clock always runs as Callback #1 ahead of MapLibre's _render (Callback #2) in every frame.
      frameId = requestAnimationFrame(loop);

      // High-frequency 60Hz update directly to MapViewer (camera, vehicle, SVG route)
      mapViewerRef.current?.updatePlaybackFrame({
        progress,
        timelineState: resolveSceneTimelineContext(activeSceneIndex, nextTime),
        currentTime: nextTime,
        dtSec: deltaSec,
        rafTime: now,
        isPlaying: true,
        isQuickPreview: false,
      });

      // Throttle React state update to ~30Hz (interval >= 33ms)
      if (now - lastTimelineUIUpdateRef.current >= 33) {
        lastTimelineUIUpdateRef.current = now;
        setCurrentTime(nextTime);
      }
    };

    frameId = requestAnimationFrame(loop);
    mapViewerRef.current?.updatePlaybackFrame({
      progress: resolveSceneRouteDistanceProgress(
        activeSceneIndex,
        currentTimeRef.current
      ),
      timelineState: resolveSceneTimelineContext(
        activeSceneIndex,
        currentTimeRef.current
      ),
      currentTime: currentTimeRef.current,
      dtSec: 0,
      rafTime: lastTime,
      isPlaying: true,
      isQuickPreview: false,
    });
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, duration, activeSceneIndex]);

  const uiMode = project.uiMode || 'simple';
  const activeRoute = projectRoutes[0];

  const steps: { id: StepId; label: string; num: number }[] = [
    { id: 'route', label: 'Route', num: 1 },
    { id: 'map', label: 'Map', num: 2 },
    { id: 'line', label: 'Line', num: 3 },
    { id: 'title', label: 'Title', num: 4 },
    { id: 'signs', label: 'Photos', num: 5 },
    { id: 'overlays', label: 'Info', num: 6 },
    { id: 'preview', label: 'Video', num: 7 },
  ];

  const updateActiveScene = (patch: Partial<typeof activeScene>) => {
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: Date.now(),
      scenes: prev.scenes.map((s, idx) => (idx === activeSceneIndex ? { ...s, ...patch } : s)),
    }));
  };

  const handleAddScene = () => {
    const currentProject = projectRef.current;
    const currentActiveScene =
      currentProject.scenes[activeSceneIndex] || currentProject.scenes[0];
    const newScene: Scene = {
      id: `scene-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: `Scene ${currentProject.scenes.length + 1}`,
      duration: currentActiveScene.duration || 40,
      holdStartSec: 0,
      holdEndSec: 0,
      mapThemeId: currentActiveScene.mapThemeId || 'satellite-streets',
      mapLabels: currentActiveScene.mapLabels,
      labelLang: currentActiveScene.labelLang,
      regions: currentActiveScene.regions,
      camera: currentActiveScene.camera ? { ...currentActiveScene.camera } : undefined,
      signs: [],
      cameraBlocks: [],
      overlays: { ...currentActiveScene.overlays },
    };
    const nextScenes = [...currentProject.scenes, newScene];
    const rebased = rebaseRouteTimingForScenes({
      route: currentProject.routes?.[0],
      lastCalculatedRoute: lastCalculatedRouteRef.current ?? undefined,
      scenes: nextScenes,
      fps: resolveProjectFps(currentProject.fps),
    });
    if (!rebased.ok || !rebased.scenes) {
      notify.error(
        rebased.reason || 'Cannot add scene: unable to reconcile route timing.'
      );
      return;
    }

    if (!isInteractionActiveRef.current) {
      pushUndoSnapshot();
    }
    if (rebased.lastCalculatedRoute) {
      lastCalculatedRouteRef.current = rebased.lastCalculatedRoute;
    }

    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: Date.now(),
      routes:
        rebased.route && prev.routes && prev.routes.length > 0
          ? [rebased.route, ...prev.routes.slice(1)]
          : prev.routes,
      scenes: rebased.scenes!,
    }));
    setActiveSceneIndex(nextScenes.length - 1);
  };

  const handleDeleteScene = (indexToDelete: number) => {
    const currentProject = projectRef.current;
    if (currentProject.scenes.length <= 1) {
      notify.warning('A project must contain at least one scene.');
      return;
    }
    const nextScenes = currentProject.scenes.filter(
      (_, idx) => idx !== indexToDelete
    );
    const rebased = rebaseRouteTimingForScenes({
      route: currentProject.routes?.[0],
      lastCalculatedRoute: lastCalculatedRouteRef.current ?? undefined,
      scenes: nextScenes,
      fps: resolveProjectFps(currentProject.fps),
    });
    if (!rebased.ok || !rebased.scenes) {
      notify.error(
        rebased.reason ||
          'Cannot delete scene: remaining scenes cannot satisfy the route timing contract.'
      );
      return;
    }

    if (!isInteractionActiveRef.current) {
      pushUndoSnapshot();
    }
    if (rebased.lastCalculatedRoute) {
      lastCalculatedRouteRef.current = rebased.lastCalculatedRoute;
    }

    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: Date.now(),
      routes:
        rebased.route && prev.routes && prev.routes.length > 0
          ? [rebased.route, ...prev.routes.slice(1)]
          : prev.routes,
      scenes: rebased.scenes!,
    }));
    if (activeSceneIndex >= indexToDelete) {
      setActiveSceneIndex(Math.max(0, activeSceneIndex - 1));
    }
  };

  const handleAddPoint = async (point: { lng: number; lat: number }) => {
    invalidateRouteAndStopPreview();
    pushUndoSnapshot();
    const targetRoute = projectRoutes[0];
    let newPoints: RoutePoint[] = [point];

    if (snapProfile !== 'off' && targetRoute && targetRoute.points.length > 0) {
      const lastPoint = targetRoute.points[targetRoute.points.length - 1];
      try {
        newPoints = await getRoadRoute(lastPoint, point, snapProfile, routingInterval, false);
      } catch (err) {
        console.warn('Road routing failed, falling back:', err);
        newPoints = await getRoadRoute(lastPoint, point, snapProfile, routingInterval, true);
      }
    }

    onUpdateProject((prev) => {
      const canonical = prev.routes?.[0];
      const mergedPoints = [...(canonical?.calculatedGeometry || targetRoute.points), ...newPoints];
      const updatedRoute: CanonicalRoute = {
        id: canonical?.id || targetRoute.id,
        name: canonical?.name || targetRoute.name,
        color: canonical?.color || targetRoute.color || '#ff4d2e',
        width: canonical?.width ?? targetRoute.width ?? 8,
        style: canonical?.style || targetRoute.style || 'solid',
        status: 'stale',
        stops: canonical?.stops ? [...canonical.stops] : [],
        segments: canonical?.segments ? [...canonical.segments] : [],
        calculatedGeometry: mergedPoints,
        stats: calculateTrackStats(mergedPoints),
      };
      return {
        ...prev,
        updatedAt: Date.now(),
        routes: [updatedRoute],
      };
    });
  };

  const handleAddRoute = () => {
    // Single canonical route model enforces exactly 1 route per project
    notify.info('Map Animator enforces a single continuous journey per project.');
  };

  const handleDuplicateRoute = (_route: Route) => {
    notify.info('Map Animator enforces a single continuous journey per project.');
  };

  const handleDeleteRoute = (_id: string) => {
    invalidateRouteAndStopPreview();
    pushUndoSnapshot();
    onUpdateProject((prev) => {
      const canonical = prev.routes?.[0];
      const clearedRoute: CanonicalRoute = {
        id: canonical?.id || `route-${Date.now()}`,
        name: canonical?.name || 'Main Journey',
        color: canonical?.color || '#ff4d2e',
        width: canonical?.width || 8,
        style: canonical?.style || 'solid',
        status: 'idle',
        stops: [],
        segments: [],
        calculatedGeometry: [],
        stats: { distanceKm: 0, elevationGainM: 0, elevationLossM: 0 },
      };
      return {
        ...prev,
        updatedAt: Date.now(),
        routes: [clearedRoute],
      };
    });
  };

  const handleUpdateCanonicalRoute = (updatedCanonical: CanonicalRoute, isCalculationResult?: boolean): boolean => {
    if (isCalculationResult) {
      let committedRoute: CanonicalRoute =
        updatedCanonical.calculatedGeometry && updatedCanonical.calculatedGeometry.length >= 2
          ? {
              ...updatedCanonical,
              stats: calculateTrackStats(updatedCanonical.calculatedGeometry),
            }
          : updatedCanonical;
      let committedScenes = projectRef.current.scenes;

      if (committedRoute.status === 'calculated') {
        const timingResult = applyTotalDurationCalculatedRouteTiming({
          nextRoute: committedRoute,
          scenes: projectRef.current.scenes,
          fps: resolveProjectFps(projectRef.current.fps),
        });
        if (!timingResult.ok) {
          notify.error(timingResult.reason);
          return false;
        }
        committedRoute = timingResult.route;
        committedScenes = timingResult.scenes;
        lastCalculatedRouteRef.current = committedRoute;
      }

      projectRef.current = {
        ...projectRef.current,
        updatedAt: Date.now(),
        routes: [committedRoute],
        scenes: committedRoute.status === 'calculated' ? committedScenes : projectRef.current.scenes,
      };

      onUpdateProject((prev) => {
        const newGeom = committedRoute.calculatedGeometry || [];
        let newEngine: CatmullRom3DPath | null = null;
        if (newGeom.length >= 2) {
          newEngine = new CatmullRom3DPath(newGeom);
        }
        const newTotalKm = newEngine?.getTotalDistanceKm() || committedRoute.stats?.distanceKm || 0;

        const baseScenes = updatedCanonical.status === 'calculated' ? committedScenes : prev.scenes;
        const updatedScenes = baseScenes.map((scene) => {
          if (!scene.signs || scene.signs.length === 0) return scene;
          const updatedSigns = scene.signs.map((sign) => {
            if (sign.style === 'photo' && sign.routeDistanceKm !== undefined && newTotalKm > 0) {
              const clampedDist = Math.min(sign.routeDistanceKm, newTotalKm);
              let updatedLng = sign.lng;
              let updatedLat = sign.lat;
              if (newEngine) {
                const pGeo = clampedDist / newTotalKm;
                const u = newEngine.getSplineParameterAtDistanceProgress(pGeo);
                const sample = newEngine.sample(u);
                if (sample) {
                  updatedLng = sample.worldPoint[0];
                  updatedLat = sample.worldPoint[1];
                }
              }
              return {
                ...sign,
                lng: updatedLng,
                lat: updatedLat,
                routeDistanceKm: clampedDist,
              };
            }
            return sign;
          });
          return {
            ...scene,
            signs: updatedSigns,
          };
        });

        return {
          ...prev,
          updatedAt: Date.now(),
          routes: [committedRoute],
          scenes: updatedScenes,
        };
      });
      return true;
    } else {
      invalidateRouteAndStopPreview();
      pushUndoSnapshot();
      onUpdateProject((prev) => {
        const canonical = prev.routes?.[0];
        const nextGeom =
          updatedCanonical.calculatedGeometry && updatedCanonical.calculatedGeometry.length > 0
            ? updatedCanonical.calculatedGeometry
            : (canonical?.calculatedGeometry || []);
        const staleCanonical: CanonicalRoute = {
          ...updatedCanonical,
          status: 'stale',
          calculatedGeometry: nextGeom,
          stats:
            updatedCanonical.stats ||
            (nextGeom.length >= 2 ? calculateTrackStats(nextGeom) : canonical?.stats),
        };
        return {
          ...prev,
          updatedAt: Date.now(),
          routes: [staleCanonical],
        };
      });
      return true;
    }
  };

  const applyFreeModeShapingPoints = (
    fromStopId: string,
    toStopId: string,
    transformFn: (prevPoints: ShapingPoint[]) => ShapingPoint[],
    skipUndo: boolean = false
  ) => {
    const latestCanonical = projectRef.current.routes?.[0];
    if (!latestCanonical) return;
    const targetSeg = latestCanonical.segments.find(
      (s) => s.fromStopId === fromStopId && s.toStopId === toStopId
    );
    if (!targetSeg) return;

    const fromStop = latestCanonical.stops?.find((s) => s.id === fromStopId);
    const toStop = latestCanonical.stops?.find((s) => s.id === toStopId);
    const hasValidEndpoints =
      fromStop &&
      toStop &&
      !isNaN(fromStop.lng) &&
      !isNaN(fromStop.lat) &&
      !isNaN(toStop.lng) &&
      !isNaN(toStop.lat) &&
      (fromStop.lng !== 0 || fromStop.lat !== 0) &&
      (toStop.lng !== 0 || toStop.lat !== 0);

    invalidateRouteAndStopPreview();
    if (!skipUndo) {
      pushUndoSnapshot();
    }

    const nextShapingPoints = transformFn(targetSeg.shapingPoints || []);
    const nextSegGeometry =
      hasValidEndpoints && fromStop && toStop
        ? buildFreeModeSegmentPoints(
            fromStop,
            toStop,
            nextShapingPoints,
            targetSeg.transportType
          )
        : targetSeg.geometry;
    const nextSegDistM =
      hasValidEndpoints && nextSegGeometry.length >= 2
        ? Math.round(calculateTrackStats(nextSegGeometry).distanceKm * 1000)
        : targetSeg.distanceMeters;

    const nextSegments = latestCanonical.segments.map((s) =>
      s.fromStopId === fromStopId && s.toStopId === toStopId
        ? {
            ...s,
            creationMode: 'free' as const,
            shapingPoints: nextShapingPoints,
            geometry: nextSegGeometry,
            distanceMeters: nextSegDistM,
            status: hasValidEndpoints ? ('calculated' as const) : ('stale' as const),
          }
        : s
    );

    const finalized = finalizeCanonicalFreeModeSegments({
      ...latestCanonical,
      segments: nextSegments,
    });

    if (finalized.allReady) {
      handleUpdateCanonicalRoute(finalized.route, true);
    } else {
      onUpdateProject((prev) => {
        const canonical = prev.routes?.[0];
        if (!canonical) return prev;
        return {
          ...prev,
          updatedAt: Date.now(),
          routes: [finalized.route],
        };
      });
    }
  };

  const finalizeFreeModeDrawing = async (): Promise<CanonicalRoute | undefined> => {
    setActiveFreeDrawSegment(null);
    const latestCanonical = projectRef.current.routes?.[0];
    if (!latestCanonical) return undefined;

    const syncResult = finalizeCanonicalFreeModeSegments(latestCanonical);
    if (syncResult.allReady) {
      handleUpdateCanonicalRoute(syncResult.route, true);
      return syncResult.route;
    }

    // If any Auto segment still lacks geometry and all stops are valid, calculate missing Auto segments alongside Free Mode segments
    const stops = latestCanonical.stops || [];
    const allStopsValid =
      stops.length >= 2 &&
      stops.every(
        (s) =>
          !Number.isNaN(s.lng) &&
          !Number.isNaN(s.lat) &&
          (s.lng !== 0 || s.lat !== 0)
      );

    if (syncResult.hasMissingAutoSegments && allStopsValid) {
      try {
        const segmentTransports = syncResult.route.segments.map((s) => s.transportType);
        const segmentConfigs = syncResult.route.segments.map((s) => ({
          transportType: s.transportType,
          creationMode: s.creationMode || 'auto',
          shapingPoints: s.shapingPoints || [],
        }));
        const journeyRes = await buildJourneyWithSegments(
          stops,
          segmentTransports,
          segmentConfigs
        );
        if (journeyRes.points.length >= 2) {
          const completedSegments = syncResult.route.segments.map((s, idx) => {
            const segGeom = journeyRes.segmentGeometries[idx] || s.geometry;
            const segDistM =
              segGeom.length >= 2
                ? Math.round(calculateTrackStats(segGeom).distanceKm * 1000)
                : s.distanceMeters;
            return {
              ...s,
              geometry: segGeom,
              distanceMeters: segDistM,
              status: 'calculated' as const,
            };
          });
          const mergedGeom = concatenateSegmentGeometries(
            completedSegments.map((s) => s.geometry)
          );
          const completedRoute: CanonicalRoute = {
            ...syncResult.route,
            status: 'calculated',
            segments: completedSegments,
            calculatedGeometry: mergedGeom,
            stats: calculateTrackStats(mergedGeom),
          };
          handleUpdateCanonicalRoute(completedRoute, true);
          return completedRoute;
        }
      } catch {
        // Fall through to partial update below
      }
    }

    onUpdateProject((prev) => {
      const canonical = prev.routes?.[0];
      if (!canonical) return prev;
      return {
        ...prev,
        updatedAt: Date.now(),
        routes: [syncResult.route],
      };
    });
    return syncResult.route;
  };

  const handleFreeDrawAddPoint = (
    fromStopId: string,
    toStopId: string,
    point: { lng: number; lat: number }
  ) => {
    applyFreeModeShapingPoints(fromStopId, toStopId, (prev) => [
      ...prev,
      {
        id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        lng: point.lng,
        lat: point.lat,
      },
    ]);
  };

  const handleFreeDrawReplacePoints = (
    fromStopId: string,
    toStopId: string,
    points: { lng: number; lat: number }[]
  ) => {
    applyFreeModeShapingPoints(fromStopId, toStopId, () =>
      points.map((p, idx) => ({
        id: `sp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        lng: p.lng,
        lat: p.lat,
      }))
    );
  };

  const handleFreeDrawUpdatePoint = (
    fromStopId: string,
    toStopId: string,
    pointId: string,
    lng: number,
    lat: number
  ) => {
    applyFreeModeShapingPoints(
      fromStopId,
      toStopId,
      (prev) => prev.map((p) => (p.id === pointId ? { ...p, lng, lat } : p)),
      true
    );
  };

  const handleFreeDrawInsertPoint = (
    fromStopId: string,
    toStopId: string,
    afterIndex: number,
    point: { lng: number; lat: number }
  ) => {
    applyFreeModeShapingPoints(fromStopId, toStopId, (prev) => {
      const insertAt = Math.max(0, Math.min(prev.length, afterIndex));
      return [
        ...prev.slice(0, insertAt),
        {
          id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          lng: point.lng,
          lat: point.lat,
        },
        ...prev.slice(insertAt),
      ];
    });
  };

  const handleFreeDrawDeletePoint = (
    fromStopId: string,
    toStopId: string,
    pointId: string
  ) => {
    applyFreeModeShapingPoints(fromStopId, toStopId, (prev) =>
      prev.filter((p) => p.id !== pointId)
    );
  };

  const handleUndoFreeSegmentPoint = (fromStopId: string, toStopId: string) => {
    applyFreeModeShapingPoints(fromStopId, toStopId, (prev) =>
      prev.length > 0 ? prev.slice(0, -1) : prev
    );
  };

  const handleClearFreeSegmentPoints = (fromStopId: string, toStopId: string) => {
    applyFreeModeShapingPoints(fromStopId, toStopId, () => []);
  };

  const handleUpdateSegmentSpeed = (
    fromStopId: string,
    toStopId: string,
    speedMultiplier: number
  ): boolean => {
    const latestProject = projectRef.current;
    const currentCanonical = latestProject.routes?.[0];
    if (!currentCanonical) return false;

    const previewResult = applySegmentSpeedUpdate({
      route: currentCanonical,
      scenes: latestProject.scenes,
      fromStopId,
      toStopId,
      speedMultiplier,
      fps: resolveProjectFps(latestProject.fps),
    });

    if (!previewResult.ok) {
      notify.error(previewResult.reason);
      return false;
    }

    const updatedAt = Date.now();
    projectRef.current = {
      ...latestProject,
      updatedAt,
      routes: [previewResult.route],
      scenes: previewResult.scenes,
    };
    if (previewResult.route.status === 'calculated') {
      lastCalculatedRouteRef.current = previewResult.route;
    }

    onUpdateProject((prev) => {
      const prevCanonical = prev.routes?.[0];
      if (!prevCanonical) return prev;
      const atomicResult = applySegmentSpeedUpdate({
        route: prevCanonical,
        scenes: prev.scenes,
        fromStopId,
        toStopId,
        speedMultiplier,
        fps: resolveProjectFps(prev.fps),
      });
      if (!atomicResult.ok) {
        return prev;
      }
      return {
        ...prev,
        updatedAt,
        routes: [atomicResult.route],
        scenes: atomicResult.scenes,
      };
    });
    return true;
  };

  const handleUpdateRoute = (updated: Route, skipUndo?: boolean) => {
    invalidateRouteAndStopPreview();
    if (!skipUndo) {
      pushUndoSnapshot();
    }
    onUpdateProject((prev) => {
      const canonical = prev.routes?.[0];
      const isSameGeometry =
        canonical &&
        canonical.calculatedGeometry &&
        canonical.calculatedGeometry.length === updated.points.length &&
        (updated.points.length === 0 ||
          (canonical.calculatedGeometry[0]?.lng === updated.points[0]?.lng &&
            canonical.calculatedGeometry[0]?.lat === updated.points[0]?.lat &&
            canonical.calculatedGeometry[canonical.calculatedGeometry.length - 1]?.lng ===
              updated.points[updated.points.length - 1]?.lng &&
            canonical.calculatedGeometry[canonical.calculatedGeometry.length - 1]?.lat ===
              updated.points[updated.points.length - 1]?.lat));
      const updatedRoute: CanonicalRoute = {
        id: updated.id || canonical?.id || `route-${Date.now()}`,
        name: updated.name || canonical?.name || 'Main Journey',
        color: updated.color || canonical?.color || '#ff4d2e',
        width: updated.width ?? (canonical?.width || 8),
        style: updated.style || canonical?.style || 'solid',
        gap: updated.gap ?? canonical?.gap ?? 6,
        hideLine: updated.hideLine,
        symbolScale: updated.symbolScale,
        startOffsetSec: updated.startOffsetSec,
        basePaceSecPerKm: canonical?.basePaceSecPerKm,
        status: skipUndo || isSameGeometry ? (canonical?.status || 'idle') : 'stale',
        stops: canonical?.stops ? [...canonical.stops] : [],
        segments: canonical?.segments ? [...canonical.segments] : [],
        calculatedGeometry: [...updated.points],
        stats: updated.stats || calculateTrackStats(updated.points),
      };
      return {
        ...prev,
        updatedAt: Date.now(),
        routes: [updatedRoute],
      };
    });
  };

  // Signs handlers
  const handleAddSign = (sign: MapSign) => {
    pushUndoSnapshot();
    updateActiveScene({ signs: [...activeScene.signs, sign] });
  };
  const handleUpdateSign = (sign: MapSign) => {
    pushUndoSnapshot();
    updateActiveScene({
      signs: activeScene.signs.map((s) => (s.id === sign.id ? sign : s)),
    });
  };
  const handleDeleteSign = (id: string) => {
    pushUndoSnapshot();
    updateActiveScene({
      signs: activeScene.signs.filter((s) => s.id !== id),
    });
  };
  const handleReorderSigns = (newSigns: MapSign[]) => {
    pushUndoSnapshot();
    updateActiveScene({ signs: newSigns });
  };

  // Overlays handler
  const handleUpdateOverlays = (overlays: OverlayConfig) => {
    updateActiveScene({ overlays });
  };

  // Camera keyframe block handlers (Oct 20 changelog & 3D pipeline)
  const handleUpdateActiveCameraBlock = (updates: Partial<CameraBlock>) => {
    if (!activeCameraBlock) return;
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: Date.now(),
      scenes: prev.scenes.map((s, idx) => {
        if (idx !== activeSceneIndex) return s;
        const updatedBlocks = (s.cameraBlocks || []).map((cb) =>
          cb.id === activeCameraBlock.id ? { ...cb, ...updates } : cb
        );
        return { ...s, cameraBlocks: updatedBlocks };
      }),
    }));
  };

  const keydownContextRef = useRef({
    currentStep,
    quickPreviewState,
    currentTime,
    duration,
    cameraMode,
    pauseQuickPreview,
    resumeQuickPreview,
    restartQuickPreview,
    startQuickPreview,
    handleUndo,
    handleRedo,
  });
  keydownContextRef.current = {
    currentStep,
    quickPreviewState,
    currentTime,
    duration,
    cameraMode,
    pauseQuickPreview,
    resumeQuickPreview,
    restartQuickPreview,
    startQuickPreview,
    handleUndo,
    handleRedo,
  };

  // Global Keyboard Shortcuts (Official Help Guide feature + 'N' for Camera)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (!shouldHandleGlobalShortcut(e, target)) return;
      const ctx = keydownContextRef.current;

      if (e.key === '1') setCurrentStep('route');
      else if (e.key === '2') setCurrentStep('map');
      else if (e.key === '3') setCurrentStep('line');
      else if (e.key === '4') setCurrentStep('title');
      else if (e.key === '5') setCurrentStep('signs');
      else if (e.key === '6') setCurrentStep('overlays');
      else if (e.key === '7') setCurrentStep('preview');
      else if (e.key === ' ') {
        e.preventDefault();
        if (ctx.currentStep === 'route') {
          if (ctx.quickPreviewState === 'playing') ctx.pauseQuickPreview();
          else if (ctx.quickPreviewState === 'paused') ctx.resumeQuickPreview();
          else if (ctx.quickPreviewState === 'finished') ctx.restartQuickPreview();
          else ctx.startQuickPreview();
        } else {
          if (ctx.currentTime >= ctx.duration) {
            setCurrentTime(0);
            setIsPlaying(true);
          } else {
            setIsPlaying((p) => !p);
          }
        }
      } else if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setHelpOpen((h) => {
          if (!h) setHelpTab('shortcuts');
          return !h;
        });
      } else if (e.key === 'Escape') {
        setHelpOpen(false);
        setMoreThemesOpen(false);
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        ctx.handleUndo();
      } else if (
        ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'z') ||
        ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y')
      ) {
        e.preventDefault();
        ctx.handleRedo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Synchronize local camera controls when active block changes
  useEffect(() => {
    if (activeCameraBlock) {
      if (activeCameraBlock.kind) setCameraMode(activeCameraBlock.kind);
      if (activeCameraBlock.pitch !== undefined) setTilt(activeCameraBlock.pitch);
      if (activeCameraBlock.zoom !== undefined) {
        setFollowZoom(
          cameraPreset === 'fly_along' || activeCameraBlock.followOrient === 'heading'
            ? clampFlyAlongZoom(activeCameraBlock.zoom)
            : activeCameraBlock.zoom
        );
      }
      if (activeCameraBlock.rotateOffset !== undefined) setRotateOffset(activeCameraBlock.rotateOffset);
      if (activeCameraBlock.followOrient !== undefined) setFollowOrient(activeCameraBlock.followOrient);
      if (activeCameraBlock.distanceKm !== undefined) setDistanceKm(activeCameraBlock.distanceKm);
      if (activeCameraBlock.heightKm !== undefined) setHeightKm(activeCameraBlock.heightKm);
      if (activeCameraBlock.orbitDirection !== undefined) setOrbitDirection(activeCameraBlock.orbitDirection);
    }
  }, [activeCameraBlock?.id]);

  const cameraPreset: CameraModePreset = project.cameraPreset || 'whole_tour';
  const aspectRatio: AspectRatioOption = (project.aspectRatio || project.aspect || '16:9') as AspectRatioOption;
  const durationPreset: DurationPreset = project.durationPreset || (duration === 20 ? 20 : duration === 40 ? 40 : duration === 60 ? 60 : 'custom');

  const handleSetCameraPreset = (preset: CameraModePreset) => {
    pushUndoSnapshot();
    const pts = projectRoutes[0]?.points || [];
    const newBlocks = mapPresetToCameraBlocks(preset, pts);

    onUpdateProject((prev) => ({
      ...prev,
      cameraPreset: preset,
      cameraSettings: {
        ...prev.cameraSettings,
        preset,
      },
      updatedAt: Date.now(),
      scenes: prev.scenes.map((s, idx) =>
        idx === activeSceneIndex
          ? {
              ...s,
              cameraBlocks: newBlocks,
            }
          : s
      ),
    }));

    if (preset === 'fly_along') {
      setCameraMode('follow');
      setFollowOrient('heading');
      setTilt(50);
      setFollowZoom(FLY_ALONG_DEFAULT_ZOOM);
    } else if (preset === 'follow_north_up') {
      setCameraMode('follow');
      setFollowOrient('north');
      setTilt(35);
      setFollowZoom(14);
      setRotateOffset(0);
    } else if (preset === 'whole_tour') {
      setCameraMode('still');
      setTilt(10);
    }
  };

  const handleSetFollowZoom = (zoom: number) => {
    const clampedZoom = cameraPreset === 'fly_along' ? clampFlyAlongZoom(zoom) : zoom;
    setFollowZoom(clampedZoom);
    onUpdateProject((prev) => ({
      ...prev,
      cameraSettings: {
        preset: prev.cameraPreset || 'whole_tour',
        ...prev.cameraSettings,
        zoom: clampedZoom,
      },
      updatedAt: Date.now(),
      scenes: prev.scenes.map((s, idx) =>
        idx === activeSceneIndex
          ? {
              ...s,
              cameraBlocks: s.cameraBlocks.map((cb) =>
                cb.kind === 'follow' ? { ...cb, zoom: clampedZoom } : cb
              ),
            }
          : s
      ),
    }));
  };

  const handleSetWholeTourZoomOffset = (offset: number) => {
    setWholeTourZoomOffset(offset);
    onUpdateProject((prev) => ({
      ...prev,
      cameraSettings: {
        preset: prev.cameraPreset || 'whole_tour',
        ...prev.cameraSettings,
        wholeTourZoomOffset: offset,
      },
      updatedAt: Date.now(),
    }));
  };

  const handleSetAspectRatio = (newAspect: AspectRatioOption) => {
    pushUndoSnapshot();
    onUpdateProject((prev) => ({
      ...prev,
      aspect: newAspect,
      aspectRatio: newAspect,
      updatedAt: Date.now(),
    }));
  };

  const handleSetDuration = (newDuration: number, preset?: DurationPreset) => {
    const currentProject = projectRef.current;
    const rebased = rebaseRouteTimingForSceneDuration({
      route: currentProject.routes?.[0],
      lastCalculatedRoute: lastCalculatedRouteRef.current ?? undefined,
      scenes: currentProject.scenes,
      targetSceneIndex: activeSceneIndex,
      newDuration,
      fps: resolveProjectFps(currentProject.fps),
    });

    if (!rebased.ok || !rebased.scenes) {
      notify.error(
        rebased.reason ||
          'Cannot change duration: unable to reconcile route timing.'
      );
      return;
    }

    if (!isInteractionActiveRef.current) {
      pushUndoSnapshot();
    }
    if (rebased.lastCalculatedRoute) {
      lastCalculatedRouteRef.current = rebased.lastCalculatedRoute;
    }

    const nextPreset: DurationPreset =
      preset ||
      (newDuration === 20
        ? 20
        : newDuration === 40
        ? 40
        : newDuration === 60
        ? 60
        : 'custom');

    if (currentTimeRef.current > newDuration) {
      currentTimeRef.current = newDuration;
      setCurrentTime(newDuration);
    }

    onUpdateProject((prev) => ({
      ...prev,
      duration: newDuration,
      durationPreset: nextPreset,
      updatedAt: Date.now(),
      routes:
        rebased.route && prev.routes && prev.routes.length > 0
          ? [rebased.route, ...prev.routes.slice(1)]
          : prev.routes,
      scenes: rebased.scenes!,
    }));
  };

  const handleMapCameraChange = (cam: {
    changeType?: 'zoom' | 'pitch' | 'rotate';
    zoom: number;
    pitch: number;
    bearing: number;
    center: [number, number];
  }) => {
    if (currentStep !== 'camera') return;
    if (isPlaying) return;

    if (!cam.changeType || cam.changeType === 'zoom') {
      setFollowZoom(cam.zoom);
    }
    if (!cam.changeType || cam.changeType === 'pitch') {
      setTilt(cam.pitch);
    }

    let nextRotateOffset = rotateOffset;
    if (!cam.changeType || cam.changeType === 'rotate') {
      if (followOrient === 'heading') {
        const progress = resolveSceneRouteDistanceProgress(activeSceneIndex, currentTime);
        const pts = projectRoutes[0]?.points || [];
        const snakeSample = pts.length > 0 ? getSmoothSnakePath(pts, progress) : null;
        const vehicleHeading = snakeSample ? snakeSample.headingDeg : 0;
        nextRotateOffset = shortestAngularDiff(cam.bearing, vehicleHeading);
      } else {
        nextRotateOffset = cam.bearing;
      }
      setRotateOffset(nextRotateOffset);
    }

    if (activeCameraBlock) {
      handleUpdateActiveCameraBlock({
        zoom: (!cam.changeType || cam.changeType === 'zoom') ? cam.zoom : activeCameraBlock.zoom,
        pitch: (!cam.changeType || cam.changeType === 'pitch') ? cam.pitch : activeCameraBlock.pitch,
        bearing: cam.bearing,
        rotateOffset: (!cam.changeType || cam.changeType === 'rotate') ? nextRotateOffset : activeCameraBlock.rotateOffset,
        center: cam.center,
      });
    }
  };

  // Video render handlers (independent export clock & offscreen MapViewer; never mutates editor playback or camera)
  const cleanupExportSession = () => {
    exportPreparingRef.current = false;
    exportRecorderRef.current = null;
    setIsRendering(false);
    setExportConfig(null);
  };

  const handleStartRender = async () => {
    if (!getAppAccessState(appConfig?.updateUrl).canExportVideo) {
      onShowExpirationModal?.();
      return;
    }
    if (!isMountedRef.current || isRendering) return;
    if (
      activeFreeDrawSegment !== null ||
      projectRef.current.routes?.[0]?.segments?.some(
        (s) => s.creationMode === 'free' && s.status !== 'calculated'
      )
    ) {
      await finalizeFreeModeDrawing();
    }
    const latestRoutes = projectRef.current.routes || [];
    if (
      projectRoutes.every((r) => r.points.length === 0) &&
      latestRoutes.every((r) => (r.calculatedGeometry?.length || 0) === 0)
    ) {
      return;
    }

    const multiScene = renderAllScenes && project.scenes.length > 1;
    const initialSceneIdx = multiScene ? 0 : activeSceneIndex;
    const totalDurationSec = multiScene
      ? project.scenes.reduce((acc, s) => acc + (s.duration || 40), 0)
      : duration;

    exportSessionIdRef.current += 1;
    exportSceneIdxRef.current = initialSceneIdx;
    lastExportUIUpdateRef.current = 0;
    setExportSceneIndex(initialSceneIdx);
    setExportSceneTime(0);
    setRenderProgress(0);
    setRenderStatus('Preparing export renderer...');
    setExportConfig({
      aspectRatio,
      size: project.size || 1080,
      renderAllScenes: multiScene,
      initialSceneIndex: initialSceneIdx,
      durationSec: totalDurationSec,
      fps: project.fps || 30,
    });
    setIsRendering(true);
  };

  const exportPreparingRef = useRef<boolean>(false);

  const handleExportMapReady = async () => {
    const sessionId = exportSessionIdRef.current;
    if (
      !exportConfig ||
      !exportStageRef.current ||
      exportRecorderRef.current ||
      exportPreparingRef.current
    ) {
      return;
    }
    exportPreparingRef.current = true;

    const scenesSnapshot = project.scenes;
    const cfg = exportConfig;
    const exportRouteSnapshot = projectRef.current.routes?.[0];
    const exportPrecomputedTimeline =
      exportRouteSnapshot &&
      Array.isArray(exportRouteSnapshot.segments) &&
      exportRouteSnapshot.segments.length > 0
        ? precomputeProjectTimeline(exportRouteSnapshot, scenesSnapshot, cfg.fps)
        : null;

    try {
      const initialRouteProgress = resolveSceneRouteDistanceProgress(
        cfg.initialSceneIndex,
        0,
        exportPrecomputedTimeline,
        scenesSnapshot
      );
      exportMapViewerRef.current?.updatePlaybackFrame({
        progress: initialRouteProgress,
        timelineState: resolveSceneTimelineContext(
          cfg.initialSceneIndex,
          0,
          exportPrecomputedTimeline,
          scenesSnapshot
        ),
        currentTime: 0,
        dtSec: 0,
        rafTime: performance.now(),
        isPlaying: false,
        isQuickPreview: false,
        isSeek: true,
      });
      setRenderStatus('Loading sharp map tiles & terrain...');
      await Promise.all([
        exportMapViewerRef.current?.waitForExportReady?.(15000),
        ...scenesSnapshot.map((sc) => ensureTitleFontLoaded(sc.overlays?.titleFont)),
      ]);
    } catch (err) {
      exportPreparingRef.current = false;
      if (exportSessionIdRef.current !== sessionId || !isMountedRef.current) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Map tiles could not finish loading for sharp video export.';
      exportErrorNotifIdRef.current = notify.error(`Export aborted: ${msg}`);
      cleanupExportSession();
      return;
    }

    exportPreparingRef.current = false;
    if (
      exportSessionIdRef.current !== sessionId ||
      !isMountedRef.current ||
      !exportStageRef.current ||
      exportRecorderRef.current
    ) {
      return;
    }

    const exportRoutePts =
      exportRouteSnapshot?.calculatedGeometry && exportRouteSnapshot.calculatedGeometry.length > 0
        ? exportRouteSnapshot.calculatedGeometry
        : projectRoutes[0]?.points || [];

    const exportSceneSchedules = scenesSnapshot.map((sc, sIdx) =>
      buildScenePhotoSchedule({
        signs: sc.signs || [],
        routePoints: exportRoutePts,
        totalRouteDistanceKm: totalPreviewDistanceKm,
        precomputedTimeline: exportPrecomputedTimeline,
        sceneIndex: sIdx,
        sceneDurationSec: sc.duration || 40,
        unit: sc.overlays?.unit,
      })
    );

    const decodedPhotoImages = new Map<string, HTMLImageElement>();
    for (const sc of scenesSnapshot) {
      for (const s of sc.signs || []) {
        if (s.style === 'photo' && s.photoUrl && !decodedPhotoImages.has(s.id)) {
          const img = new Image();
          img.src = s.photoUrl;
          decodedPhotoImages.set(s.id, img);
        }
      }
    }

    try {
      exportRecorderRef.current = startCanvasRecording(exportStageRef.current, project.name, {
        durationSec: cfg.durationSec,
        fps: cfg.fps,
        aspectRatio: cfg.aspectRatio,
        size: cfg.size,
        onFrame: (elapsedSec, dtSec, rafTime) => {
          if (exportSessionIdRef.current !== sessionId) return;
          const resolved = resolveExportSceneAtTime(
            scenesSnapshot,
            elapsedSec,
            cfg.renderAllScenes,
            cfg.initialSceneIndex
          );
          if (resolved.sceneIndex !== exportSceneIdxRef.current) {
            exportSceneIdxRef.current = resolved.sceneIndex;
            setExportSceneIndex(resolved.sceneIndex);
            setExportSceneTime(resolved.localTime);
            lastExportUIUpdateRef.current = rafTime;
          } else if (rafTime - lastExportUIUpdateRef.current >= 33) {
            lastExportUIUpdateRef.current = rafTime;
            setExportSceneTime(resolved.localTime);
          }

          const exportRouteProgress = resolveSceneRouteDistanceProgress(
            resolved.sceneIndex,
            resolved.localTime,
            exportPrecomputedTimeline,
            scenesSnapshot
          );
          exportMapViewerRef.current?.updatePlaybackFrame({
            progress: exportRouteProgress,
            timelineState: resolveSceneTimelineContext(
              resolved.sceneIndex,
              resolved.localTime,
              exportPrecomputedTimeline,
              scenesSnapshot
            ),
            currentTime: resolved.localTime,
            dtSec,
            rafTime,
            isPlaying: true,
            isQuickPreview: false,
            isSeek: elapsedSec === 0,
          });
        },
        onDrawOverlay: (ctx, width, height, elapsedSec) => {
          if (exportSessionIdRef.current !== sessionId) return;
          const expFrame = { x: 0, y: 0, width, height };
          const expScale = Math.min(width, height) / 1080 || 1;
          const logicalDims = getLogicalExportStageSize(cfg.aspectRatio, cfg.size);
          const projScaleX = logicalDims.width > 0 ? width / logicalDims.width : 1;
          const projScaleY = logicalDims.height > 0 ? height / logicalDims.height : 1;
          const resolved = resolveExportSceneAtTime(
            scenesSnapshot,
            elapsedSec,
            cfg.renderAllScenes,
            cfg.initialSceneIndex
          );
          const expScene = scenesSnapshot[resolved.sceneIndex];

          const stopDescriptors = buildStopLabelDescriptors(
            projectRef.current.routes?.[0]?.stops || []
          );
          for (const desc of stopDescriptors) {
            const pt = exportMapViewerRef.current?.getProjectedPoint?.(desc.lng, desc.lat);
            if (pt) {
              drawStopPinAndLabelOnCanvas(
                ctx,
                desc,
                pt.x * projScaleX,
                pt.y * projScaleY,
                expScale,
                expFrame,
                expScene?.overlays?.stopLabelScale ?? 1.0,
                expScene?.overlays?.stopLabelOpacity ?? 1.0
              );
            }
          }

          drawTitleOverlayOnCanvas(ctx, expScene?.overlays, expFrame, expScale);

          if (projectRef.current.includeMapCredit !== false) {
            drawMapCreditOnCanvas(ctx, expFrame, expScale, projectRef.current.mapCredit);
          }

          if (
            expScene?.overlays?.showDistance ||
            expScene?.overlays?.showAltitude ||
            expScene?.overlays?.showSpeed ||
            expScene?.overlays?.showClimbDescent
          ) {
            const exportRouteProgress = resolveSceneRouteDistanceProgress(
              resolved.sceneIndex,
              resolved.localTime,
              exportPrecomputedTimeline,
              scenesSnapshot
            );
            const hudText = buildInfoCardTelemetryText({
              overlays: expScene.overlays,
              distanceKm: exportRouteSnapshot?.stats?.distanceKm ?? totalPreviewDistanceKm,
              avgSpeedKmh: exportRouteSnapshot?.stats?.avgSpeedKmh,
              progressRatio: exportRouteProgress,
            });
            drawInfoCardOnCanvas(ctx, hudText, expScene.overlays, expFrame, expScale);
          }

          const schedule = exportSceneSchedules[resolved.sceneIndex];
          const presentation = evaluatePhotoPresentationAtTime(
            schedule,
            resolved.localTime,
            cameraPreset
          );
          const highlightedSignId = presentation ? presentation.item.sign.id : null;
          const frame = expFrame;
          const scale = expScale;

          // Draw persistent Always-visible Photos & Signs at normal size (skipping any item currently highlighted in Fly Along)
          const alwaysSigns = getAlwaysVisibleSigns(expScene?.signs);
          if (alwaysSigns.length > 0) {
            const clusterCounts = new Map<string, number>();
            for (const aSign of alwaysSigns) {
              const key = `${aSign.lng.toFixed(4)},${aSign.lat.toFixed(4)}`;
              const idxInCluster = clusterCounts.get(key) || 0;
              clusterCounts.set(key, idxInCluster + 1);
              if (aSign.id === highlightedSignId) continue;

              const rawA =
                exportMapViewerRef.current?.getProjectedPoint?.(aSign.lng, aSign.lat) ?? null;
              if (!rawA || !Number.isFinite(rawA.x) || !Number.isFinite(rawA.y)) continue;
              const ax = rawA.x * projScaleX;
              const ay = rawA.y * projScaleY;
              const fanDx = idxInCluster * 18 * scale;
              const fanDy = -idxInCluster * 14 * scale;

              if (aSign.style === 'photo' && aSign.photoUrl) {
                const aImg = decodedPhotoImages.get(aSign.id);
                if (!aImg || !aImg.complete || aImg.naturalWidth <= 0) continue;
                const cx = ax + fanDx;
                const cy = ay - 65 * scale + fanDy;
                const cardSize = 56 * scale;
                const r = 8 * scale;

                ctx.save();
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(cx, cy);
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1.8;
                ctx.setLineDash([3, 3]);
                ctx.stroke();
                ctx.setLineDash([]);

                ctx.beginPath();
                ctx.arc(ax, ay, 3.5, 0, Math.PI * 2);
                ctx.fillStyle = '#ffffff';
                ctx.fill();
                ctx.lineWidth = 1.5;
                ctx.strokeStyle = '#0f172a';
                ctx.stroke();

                ctx.beginPath();
                ctx.roundRect(cx - cardSize / 2, cy - cardSize / 2, cardSize, cardSize, r);
                ctx.fillStyle = '#ffffff';
                ctx.fill();
                ctx.lineWidth = 2;
                ctx.strokeStyle = '#0f172a';
                ctx.stroke();

                const pad = 3 * scale;
                const imgSize = cardSize - pad * 2;
                ctx.beginPath();
                ctx.roundRect(cx - imgSize / 2, cy - imgSize / 2, imgSize, imgSize, Math.max(2, r - 2));
                ctx.clip();
                ctx.drawImage(aImg, cx - imgSize / 2, cy - imgSize / 2, imgSize, imgSize);
                ctx.restore();
              } else {
                const cx = ax + fanDx;
                const cy = ay - 65 * scale + fanDy;
                const scheduledMatch = schedule?.items.find((it) => it.sign.id === aSign.id);
                const distKm = scheduledMatch?.routeDistanceKm ?? aSign.routeDistanceKm ?? 0;
                drawNormalAlwaysSignOnCanvas(ctx, {
                  anchorX: ax,
                  anchorY: ay,
                  centerX: cx,
                  centerY: cy,
                  scale,
                  signStyle: aSign.style,
                  distanceLabel: formatPhotoDistanceKm(distKm),
                  signLabel: aSign.text,
                  showPhotoLabels: expScene?.overlays?.showPhotoLabels !== false,
                });
              }
            }
          }

          if (!presentation) return;

          const sign = presentation.item.sign;
          const isPhotoSign = sign.style === 'photo';
          const img = isPhotoSign ? decodedPhotoImages.get(sign.id) : undefined;
          if (isPhotoSign && (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0)) {
            return;
          }

          const rawAnchor =
            exportMapViewerRef.current?.getProjectedPoint?.(sign.lng, sign.lat) ?? null;
          const anchorPos = rawAnchor
            ? { x: rawAnchor.x * projScaleX, y: rawAnchor.y * projScaleY }
            : null;

          const targetSignLayout =
            cameraPreset === 'whole_tour' && !isPhotoSign
              ? computeSignCardLayout(
                  scale * 1.45,
                  formatPhotoDistanceKm(presentation.item.routeDistanceKm),
                  sign.text,
                  expScene?.overlays?.showPhotoLabels !== false
                )
              : null;

          const layout = computePhotoLayout({
            presentation,
            frame,
            scale,
            hasCompass: Boolean(expScene?.overlays?.showCompass),
            cameraPreset,
            imageAspectRatio: img ? img.naturalWidth / img.naturalHeight : 1,
            anchorPos,
            ...(targetSignLayout
              ? {
                  targetSizeOverride: {
                    width: targetSignLayout.width,
                    height: targetSignLayout.height,
                    startOffsetY: 65 * scale,
                  },
                }
              : {}),
          });

          ctx.save();
          ctx.globalAlpha = layout.opacity;

          if (
            layout.anchorX !== null &&
            layout.anchorY !== null &&
            layout.leaderOpacity > 0.01
          ) {
            ctx.save();
            ctx.globalAlpha = layout.opacity * layout.leaderOpacity;
            const ax = layout.anchorX;
            const ay = layout.anchorY;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.bezierCurveTo(
              ax,
              ay - 20 * scale,
              layout.centerX,
              ay - 30 * scale + (layout.centerY - (ay - 30 * scale)) * 0.5,
              layout.centerX,
              layout.centerY
            );
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 3]);
            ctx.stroke();

            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.arc(ax, ay, 3.5, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.lineWidth = 1.2;
            ctx.strokeStyle = '#1b1f24';
            ctx.stroke();
            ctx.restore();
          }

          if (isPhotoSign && img) {
            const cardX = layout.centerX - layout.width / 2;
            const cardY = layout.centerY - layout.height / 2;
            const r = layout.cornerRadius;

            ctx.beginPath();
            ctx.roundRect(cardX, cardY, layout.width, layout.height, r);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#1b1f24';
            ctx.stroke();

            const pad = Math.max(3, 4 * scale);
            const imgW = Math.max(4, layout.width - pad * 2);
            const imgH = Math.max(4, layout.height - pad * 2);
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(cardX + pad, cardY + pad, imgW, imgH, Math.max(3, r - 2));
            ctx.clip();
            ctx.drawImage(img, cardX + pad, cardY + pad, imgW, imgH);
            ctx.restore();

            drawPhotoBadgesOnCanvas(ctx, {
              cardX,
              cardY,
              cardWidth: layout.width,
              cardHeight: layout.height,
              pad,
              scale,
              distanceLabel: formatPhotoDistanceKm(presentation.item.routeDistanceKm),
              photoLabel: sign.text,
              showPhotoLabels: expScene?.overlays?.showPhotoLabels !== false,
            });
          } else {
            const signDrawScale = scale * (1 + 0.45 * presentation.enlargeProgress);
            drawSignCardOnCanvas(ctx, {
              centerX: layout.centerX,
              centerY: layout.centerY,
              scale: signDrawScale,
              opacity: layout.opacity,
              signStyle: sign.style,
              distanceLabel: formatPhotoDistanceKm(presentation.item.routeDistanceKm),
              signLabel: sign.text,
              showPhotoLabels: expScene?.overlays?.showPhotoLabels !== false,
            });
          }
          ctx.restore();
        },
        onProgress: (p, status) => {
          if (exportSessionIdRef.current !== sessionId) return;
          setRenderProgress(p);
          setRenderStatus(status);
        },
        onFinish: () => {
          if (exportSessionIdRef.current !== sessionId) return;
          cleanupExportSession();
          if (exportErrorNotifIdRef.current) {
            dismissNotification(exportErrorNotifIdRef.current);
            exportErrorNotifIdRef.current = null;
          }
          notify.success('Video exported successfully.');
          void recordCompletedVideoExport({
            idempotencyKey: `export:${project.id}:${sessionId}`,
            metadata: {
              aspectRatio: cfg.aspectRatio,
              size: cfg.size,
              fps: cfg.fps,
            },
          });
        },
        onCancel: () => {
          if (exportSessionIdRef.current !== sessionId) return;
          cleanupExportSession();
          notify.info('Video export cancelled.');
        },
        onError: (err) => {
          if (exportSessionIdRef.current !== sessionId) return;
          cleanupExportSession();
          exportErrorNotifIdRef.current = notify.error(`Could not complete render: ${err.message}`, {
            action: { label: 'Retry', onClick: () => handleStartRender() },
          });
        },
      });
    } catch (err: any) {
      cleanupExportSession();
      exportErrorNotifIdRef.current = notify.error(`Could not start render: ${err.message}`, {
        action: { label: 'Retry', onClick: () => handleStartRender() },
      });
    }
  };

  const handleCancelRender = () => {
    exportSessionIdRef.current += 1;
    if (exportRecorderRef.current) {
      const rec = exportRecorderRef.current;
      exportRecorderRef.current = null;
      rec.stop();
    }
    cleanupExportSession();
    notify.info('Video export cancelled.');
  };

  useEffect(() => {
    notifyDesktopExportActive(isRendering);
  }, [isRendering]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      notifyDesktopExportActive(false);
      isMountedRef.current = false;
      exportSessionIdRef.current += 1;
      exportRecorderRef.current?.stop();
      exportRecorderRef.current = null;
      if (exportErrorNotifIdRef.current) {
        dismissNotification(exportErrorNotifIdRef.current);
        exportErrorNotifIdRef.current = null;
      }
    };
  }, []);

  const activeStepPanel = (
    <>
      {/* Step 1: Route ("Where are we going?") */}
      {currentStep === 'route' && (
        <RouteEditorPanel
          routes={projectRoutes}
          canonicalRoute={canonicalRoute}
          activeRouteId={activeRouteId}
          uiMode={uiMode}
          snapProfile={snapProfile}
          onSetSnapProfile={setSnapProfile}
          routingInterval={routingInterval}
          onSetRoutingInterval={setRoutingInterval}
          onSelectRoute={setActiveRouteId}
          onAddRoute={handleAddRoute}
          onDuplicateRoute={handleDuplicateRoute}
          onFitRoute={(r) => setFitRouteRequested({ ...r })}
          onUpdateRoute={handleUpdateRoute}
          onUpdateCanonicalRoute={handleUpdateCanonicalRoute}
          onUpdateSegmentSpeed={handleUpdateSegmentSpeed}
          onStartInteraction={beginTrackingInteraction}
          onMoveInteraction={notifyInteractionMoved}
          onEndInteraction={endTrackingInteraction}
          onCancelInteraction={cancelTrackingInteraction}
          onDeleteRoute={handleDeleteRoute}
          onImportGPX={(file, opts) => onImportGPX(file, opts, activeSceneIndex)}
          onPreviewDestination={(dest) => setDestinationPreview(dest)}
          onNext={() => setCurrentStep('map')}
          quickPreviewState={quickPreviewState}
          quickPreviewProgress={quickPreviewProgress}
          onStartQuickPreview={startQuickPreview}
          onPauseQuickPreview={pauseQuickPreview}
          onResumeQuickPreview={resumeQuickPreview}
          onRestartQuickPreview={restartQuickPreview}
          onStopQuickPreview={stopQuickPreview}
          onSeekQuickPreview={handleSeekQuickPreview}
          remainingDistanceKm={remainingPreviewDistanceKm}
          durationPreset={durationPreset}
          duration={duration}
          onSetDuration={handleSetDuration}
          cameraPreset={cameraPreset}
          onSetCameraPreset={handleSetCameraPreset}
          followZoom={followZoom}
          onSetFollowZoom={handleSetFollowZoom}
          wholeTourZoomOffset={wholeTourZoomOffset}
          onSetWholeTourZoomOffset={handleSetWholeTourZoomOffset}
          activeFreeDrawSegment={activeFreeDrawSegment}
          onSetActiveFreeDrawSegment={setActiveFreeDrawSegment}
          onFinalizeFreeSegment={finalizeFreeModeDrawing}
          onUndoFreeSegmentPoint={handleUndoFreeSegmentPoint}
          onClearFreeSegmentPoints={handleClearFreeSegmentPoints}
          onShowExpirationModal={onShowExpirationModal}
        />
      )}

      {/* Step 2: Map ("What should the map look like?") */}
      {currentStep === 'map' && (
          <aside className="panel w-85 h-full overflow-y-auto p-5 flex flex-col space-y-5 text-xs bg-[#0f172a] border-r border-slate-800 text-slate-100">
            <div>
              <span className="text-[11px] font-bold tracking-wider text-teal-400 uppercase">
                STEP 2 · MAP
              </span>
              <h2 className="text-2xl font-extrabold text-slate-100 mt-1 mb-1 tracking-tight">
                What should the map look like?
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Pick a map style and view options for your travel video.
              </p>
            </div>

            {/* Map Style Theme Selector */}
            <div className="space-y-2.5">
              <span className="text-[11px] font-bold text-teal-400 uppercase tracking-wider block">
                MAP STYLE ?
              </span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Map theme">
                {PRIMARY_THEMES.map((theme) => {
                  const isSelected = activeScene.mapThemeId === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => updateActiveScene({ mapThemeId: theme.id })}
                      title={theme.note}
                      className={`p-2 rounded-xl border flex flex-col items-center space-y-1.5 transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-teal-500/15 border-teal-500 ring-2 ring-teal-500 text-teal-400 font-bold'
                          : 'bg-[#1e293b] border-slate-700 text-slate-300 hover:border-teal-400'
                      }`}
                    >
                      <div className="w-full rounded-lg overflow-hidden border border-black/30">
                        <ThemeSwatch info={theme} />
                      </div>
                      <span className="text-xs">{theme.name}</span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  role="radio"
                  aria-checked={!!selectedExtraTheme}
                  onClick={() => setMoreThemesOpen(true)}
                  title="21 more map themes"
                  className={`p-2 rounded-xl border flex flex-col items-center justify-center space-y-1.5 transition-all cursor-pointer ${
                    selectedExtraTheme
                      ? 'bg-teal-500/15 border-teal-500 ring-2 ring-teal-500 text-teal-400 font-bold'
                      : 'bg-[#1e293b] border-slate-700 text-slate-300 hover:border-teal-400'
                  }`}
                >
                  <div className="w-full aspect-[5/3] rounded-lg overflow-hidden border border-dashed border-slate-600 bg-[#0f172a] flex items-center justify-center relative">
                    {selectedExtraTheme && <ThemeSwatch info={selectedExtraTheme} />}
                    <span className="p-1.5 rounded-md bg-black/60 text-teal-400">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                        <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
                        <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
                        <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
                        <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
                      </svg>
                    </span>
                  </div>
                  <span className="text-xs">
                    {selectedExtraTheme ? selectedExtraTheme.name : 'More Styles'}
                  </span>
                </button>
              </div>
            </div>

            {/* Map Details Visual Toggle Cards */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold text-teal-400 uppercase tracking-wider block">
                MAP DETAILS ?
              </span>
              {[
                {
                  label: 'Place names',
                  desc: 'Show city, town, and peak labels',
                  checked: mapLabels,
                  onToggle: () => updateActiveScene({ mapLabels: !mapLabels }),
                },
                {
                  label: 'Country & state borders',
                  desc: 'Draw political and regional boundaries',
                  checked: regions,
                  onToggle: () => updateActiveScene({ regions: !regions }),
                },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.onToggle}
                  className={`w-full p-3 rounded-xl border flex items-center justify-between transition-all cursor-pointer ${
                    item.checked
                      ? 'bg-teal-500/15 border-teal-500 ring-1 ring-teal-500'
                      : 'bg-[#1e293b] border-slate-700 hover:border-teal-400'
                  }`}
                >
                  <div className="text-left">
                    <strong className="text-xs text-slate-100 block">{item.label}</strong>
                    <span className="text-[10px] text-slate-400">{item.desc}</span>
                  </div>
                  <div
                    className={`w-5 h-5 rounded-md flex items-center justify-center border text-xs font-bold shrink-0 ml-2 ${
                      item.checked
                        ? 'bg-teal-500 border-teal-500 text-slate-950'
                        : 'border-slate-600 bg-slate-800 text-transparent'
                    }`}
                  >
                    ✓
                  </div>
                </button>
              ))}

              {(mapLabels || regions) && (
                <div className="p-3 rounded-xl bg-[#1e293b] border border-slate-700 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">Names in</span>
                  <select
                    value={labelLang}
                    onChange={(e) =>
                      updateActiveScene({ labelLang: e.target.value || undefined })
                    }
                    className="bg-[#0f172a] border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5"
                  >
                    <option value="">Local names</option>
                    {LABEL_LANGUAGES.map((lang) => (
                      <option key={lang.id} value={lang.id}>
                        {lang.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="pt-4 mt-auto border-t border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setCurrentStep('line')}
                className="px-6 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-sm shadow-lg shadow-teal-500/20 transition-all flex items-center space-x-2 cursor-pointer"
              >
                <span>Next: Line</span>
                <span>→</span>
              </button>
            </div>
          </aside>
        )}

        {/* Step 3: Line ("How should our journey look?") */}
        {currentStep === 'line' && activeRoute && (
          <aside className="panel w-85 h-full overflow-y-auto p-5 flex flex-col space-y-5 text-xs bg-[#0f172a] border-r border-slate-800 text-slate-100">
            <div>
              <span className="text-[11px] font-bold tracking-wider text-teal-400 uppercase">
                STEP 3 · LINE
              </span>
              <h2 className="text-2xl font-extrabold text-slate-100 mt-1 mb-1 tracking-tight">
                How should our journey look?
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Pick the color, thickness, and size of your route line and vehicle.
              </p>
            </div>

            {/* Color Swatches */}
            <div className="space-y-2.5">
              <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
                LINE COLOR ?
              </span>
              <div className="grid grid-cols-4 gap-2.5">
                {[
                  { color: '#ff4d2e', name: 'Sunset Red' },
                  { color: '#ff9800', name: 'Amber' },
                  { color: '#14b8a6', name: 'Teal' },
                  { color: '#2196f3', name: 'Ocean Blue' },
                  { color: '#ffd600', name: 'Gold' },
                  { color: '#4caf50', name: 'Forest' },
                  { color: '#9c27b0', name: 'Purple' },
                  { color: '#ffffff', name: 'Snow White' },
                ].map((item) => {
                  const isSelected = activeRoute.color === item.color;
                  return (
                    <button
                      key={item.color}
                      type="button"
                      onClick={() => handleUpdateRoute({ ...activeRoute, color: item.color })}
                      className={`p-2.5 rounded-xl border flex flex-col items-center space-y-1.5 transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-teal-500/15 border-teal-500 ring-2 ring-teal-500'
                          : 'bg-[#1e293b] border-slate-700 hover:border-teal-400'
                      }`}
                    >
                      <span
                        className="w-6 h-6 rounded-full border border-black/30 shadow-inner"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="text-[10px] font-medium text-slate-300">{item.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Line Thickness */}
            <div className="space-y-2.5">
              <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
                LINE THICKNESS ?
              </span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { width: 3, label: 'Thin' },
                  { width: 6, label: 'Normal' },
                  { width: 10, label: 'Bold' },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => handleUpdateRoute({ ...activeRoute, width: opt.width })}
                    className={`p-3 rounded-xl border text-center transition-all cursor-pointer ${
                      activeRoute.width === opt.width
                        ? 'bg-teal-500/15 border-teal-500 ring-2 ring-teal-500 text-teal-400 font-bold'
                        : 'bg-[#1e293b] border-slate-700 text-slate-200 hover:border-teal-400'
                    }`}
                  >
                    <div
                      className="w-full rounded-full mx-auto mb-2"
                      style={{
                        height: `${opt.width}px`,
                        backgroundColor: activeRoute.color || '#ff4d2e',
                      }}
                    />
                    <span className="text-xs">{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Line Pattern */}
            <div className="space-y-2.5">
              <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
                LINE PATTERN ?
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(['solid', 'dashed', 'dotted'] as const).map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => handleUpdateRoute({ ...activeRoute, style })}
                    className={`p-2.5 rounded-xl border text-center capitalize font-semibold transition-all cursor-pointer ${
                      (activeRoute.style || 'solid') === style
                        ? 'bg-teal-500/15 border-teal-500 ring-2 ring-teal-500 text-teal-400'
                        : 'bg-[#1e293b] border-slate-700 text-slate-300 hover:border-teal-400'
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>
            </div>

            {/* Gap Slider (Shared between Dotted and Dashed) */}
            {(activeRoute.style === 'dashed' || activeRoute.style === 'dotted') && (
              <div
                className="p-3 bg-[#1e293b]/70 border border-slate-700/80 rounded-xl space-y-1.5"
                data-testid="route-gap-control"
              >
                <div className="flex justify-between items-center text-slate-300">
                  <span className="font-semibold text-xs">Gap</span>
                  <span
                    className="font-mono text-teal-400 text-xs font-bold"
                    data-testid="route-gap-value"
                  >
                    {(activeRoute.gap ?? 6)}px
                  </span>
                </div>
                <input
                  type="range"
                  min="2"
                  max="30"
                  step="1"
                  aria-label="Route line gap"
                  data-testid="route-gap-slider"
                  value={activeRoute.gap ?? 6}
                  onPointerDown={() => pushUndoSnapshot()}
                  onKeyDown={(e) => {
                    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                      pushUndoSnapshot();
                    }
                  }}
                  onChange={(e) =>
                    handleUpdateRoute(
                      { ...activeRoute, gap: parseInt(e.target.value, 10) },
                      true
                    )
                  }
                  className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
                />
                <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                  <span>2px</span>
                  <span>30px</span>
                </div>
              </div>
            )}

            {/* Vehicle Size */}
            <div className="space-y-2.5">
              <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
                VEHICLE SIZE ?
              </span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { scale: 0.8, label: 'Small' },
                  { scale: 1.0, label: 'Normal' },
                  { scale: 1.4, label: 'Large' },
                ].map((sz) => (
                  <button
                    key={sz.label}
                    type="button"
                    onClick={() =>
                      handleUpdateRoute({ ...activeRoute, symbolScale: sz.scale })
                    }
                    className={`p-2.5 rounded-xl border text-center font-semibold transition-all cursor-pointer ${
                      (activeRoute.symbolScale || 1.0) === sz.scale
                        ? 'bg-teal-500/15 border-teal-500 ring-2 ring-teal-500 text-teal-400'
                        : 'bg-[#1e293b] border-slate-700 text-slate-300 hover:border-teal-400'
                    }`}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-4 mt-auto border-t border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setCurrentStep('title')}
                className="px-6 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-sm shadow-lg shadow-teal-500/20 transition-all flex items-center space-x-2 cursor-pointer"
              >
                <span>Next: Title</span>
                <span>→</span>
              </button>
            </div>
          </aside>
        )}

        {/* Step 5: Title ("What is the video called?") */}
        {currentStep === 'title' && (
          <OverlaysEditorPanel
            overlays={activeScene.overlays}
            mode="title"
            onUpdateOverlays={handleUpdateOverlays}
            onNext={() => setCurrentStep('signs')}
          />
        )}

        {/* Step 6: Photos ("Which photos should we show?") */}
        {currentStep === 'signs' && (
          <SignsEditorPanel
            signs={activeScene.signs}
            routePoints={projectRoutes[0]?.points || canonicalRoute?.calculatedGeometry || []}
            totalRouteDistanceKm={totalPreviewDistanceKm}
            pathEngine={previewPathEngine}
            defaultCenter={
              projectRoutes[0]?.points?.length
                ? [
                    projectRoutes[0].points[Math.floor(projectRoutes[0].points.length / 2)].lng,
                    projectRoutes[0].points[Math.floor(projectRoutes[0].points.length / 2)].lat,
                  ]
                : [15, 50]
            }
            onAddSign={handleAddSign}
            onUpdateSign={handleUpdateSign}
            onDeleteSign={handleDeleteSign}
            onReorderSigns={handleReorderSigns}
            selectedSignId={selectedPhotoSignId}
            onSelectSign={setSelectedPhotoSignId}
            showPhotoLabels={activeScene.overlays?.showPhotoLabels !== false}
            onTogglePhotoLabels={(show) =>
              handleUpdateOverlays({ ...activeScene.overlays, showPhotoLabels: show })
            }
            onNext={() => setCurrentStep('overlays')}
          />
        )}

        {/* Step 7: Info ("What information should appear?") */}
        {currentStep === 'overlays' && (
          <OverlaysEditorPanel
            overlays={activeScene.overlays}
            mode="info"
            onUpdateOverlays={handleUpdateOverlays}
            onNext={() => setCurrentStep('preview')}
          />
        )}

        {/* Step 7: Video ("Create my video!") */}
        {currentStep === 'preview' && (
              <aside className="panel w-85 h-full overflow-y-auto p-5 flex flex-col space-y-5 text-xs bg-[#0f172a] border-r border-slate-800 text-slate-100">
                <div>
                  <span className="text-[11px] font-bold tracking-wider text-teal-400 uppercase">
                    STEP 7 · VIDEO
                  </span>
                  <h2 className="text-2xl font-extrabold text-slate-100 mt-1 mb-1 tracking-tight">
                    Create my video!
                  </h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Your journey is ready! Press the button below to record and download your travel video.
                  </p>
                </div>

                {/* Video Format Selector */}
                <div className="space-y-3" data-testid="video-format-section">
                  <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
                    FORMAT ?
                  </span>
                  <div className="grid grid-cols-3 gap-2.5">
                    {Array.from(new Set([
                      ...(appConfig?.editorOptions?.aspectRatios || ['16:9', '9:16', '1:1']),
                      ...(aspectRatio ? [aspectRatio] : []),
                    ])).map((ratio) => {
                      const meta = ASPECT_RATIO_META[ratio] || {
                        label: ratio,
                        sub: `${ratio} Format`,
                        boxClass: 'w-8 h-6 border-2 border-current rounded-sm mb-2 flex items-center justify-center text-slate-400',
                      };
                      const isSelected = aspectRatio === ratio;
                      return (
                        <button
                          key={ratio}
                          type="button"
                          data-testid={meta.testId || `format-option-${ratio.replace(':', '-')}`}
                          onClick={() => handleSetAspectRatio(ratio as any)}
                          className={`flex flex-col items-center justify-center p-3 rounded-xl border text-center transition-all duration-200 cursor-pointer ${
                            isSelected
                              ? 'bg-teal-500/10 border-teal-500 ring-2 ring-teal-500'
                              : 'bg-[#1e293b] border-slate-700 hover:border-teal-400'
                          }`}
                        >
                          <div className={meta.boxClass}>
                            <span className="text-[8px] font-mono">{ratio}</span>
                          </div>
                          <strong
                            className={`text-xs font-bold leading-tight ${
                              isSelected ? 'text-teal-400' : 'text-slate-200'
                            }`}
                          >
                            {meta.label}
                          </strong>
                          <span className="text-[10px] font-mono text-slate-400 mt-0.5">{meta.sub}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Section 2 — Quality and Frame Rate */}
                <div className="p-3.5 rounded-xl bg-[#1e293b]/70 border border-slate-700/80 space-y-2.5">
                  <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
                    Quality & Frame Rate
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-400 block">
                        Resolution
                      </label>
                      <select
                        aria-label="Export resolution"
                        value={project.size || 1080}
                        onChange={(e) =>
                          onUpdateProject((prev) => ({
                            ...prev,
                            size: Number(e.target.value) as any,
                            updatedAt: Date.now(),
                          }))
                        }
                        className="w-full px-2.5 py-2 rounded-lg bg-[#0f172a] border border-slate-700 text-xs text-slate-100 focus:border-teal-400 focus:outline-none"
                      >
                        {Array.from(new Set([
                          ...(appConfig.editorOptions?.resolutions || [480, 720, 1080, 1440, 2160]),
                          ...(project.size ? [project.size] : []),
                        ])).sort((a, b) => a - b).map((res) => {
                          const labels: Record<number, string> = {
                            480: '480p',
                            720: '720p HD',
                            1080: '1080p Full HD',
                            1440: '2K QHD (1440p)',
                            2160: '4K UHD (2160p)',
                          };
                          return (
                            <option key={res} value={res}>
                              {labels[res] || `${res}p`}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-400 block">
                        Frame rate
                      </label>
                      <select
                        aria-label="Export frame rate"
                        value={project.fps}
                        onChange={(e) =>
                          onUpdateProject((prev) => ({
                            ...prev,
                            fps: Number(e.target.value) as any,
                            updatedAt: Date.now(),
                          }))
                        }
                        className="w-full px-2.5 py-2 rounded-lg bg-[#0f172a] border border-slate-700 text-xs text-slate-100 focus:border-teal-400 focus:outline-none"
                      >
                        {Array.from(new Set([
                          ...(appConfig.editorOptions?.frameRates || [24, 25, 30, 50, 60]),
                          ...(project.fps ? [project.fps] : []),
                        ])).sort((a, b) => a - b).map((fps) => (
                          <option key={fps} value={fps}>
                            {fps} fps
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Section 3 — Multi-Scene and Map Credit */}
                <div className="p-3.5 rounded-xl bg-[#1e293b]/70 border border-slate-700/80 space-y-3">
                  <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
                    {project.scenes.length > 1 ? 'Multi-Scene & Map Credit' : 'Map Credit'}
                  </span>

                  {project.scenes.length > 1 && (
                    <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                      <span>All scenes in one video</span>
                      <input
                        type="checkbox"
                        checked={renderAllScenes}
                        onChange={(e) => setRenderAllScenes(e.target.checked)}
                        className="accent-teal-500 w-4 h-4 p-0 border-0 bg-transparent rounded cursor-pointer"
                      />
                    </label>
                  )}

                  <div className="p-2.5 rounded-lg bg-[#0f172a] border border-slate-800 space-y-1.5">
                    <div className="flex justify-between items-center text-[10px] text-slate-400">
                      <span>Publish Attribution Credit:</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(
                            'Map data © OpenStreetMap contributors, MapLibre'
                          );
                          setCreditCopied(true);
                          setTimeout(() => setCreditCopied(false), 2000);
                        }}
                        className="text-teal-400 font-semibold hover:underline cursor-pointer"
                      >
                        {creditCopied ? 'Copied!' : 'Copy credit'}
                      </button>
                    </div>
                    <div className="font-mono text-[10px] text-slate-300 select-all">
                      Map data © OpenStreetMap contributors, MapLibre
                    </div>
                  </div>
                </div>

                {/* Section 4 — Export Summary & Action */}
                <div className="p-3.5 rounded-xl bg-[#1e293b]/80 border border-slate-700/80 space-y-2">
                  <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
                    Export Summary
                  </span>
                  <div className="grid grid-cols-2 gap-y-1.5 text-xs">
                    <span className="text-slate-400">Format</span>
                    <span className="font-mono font-bold text-teal-400 text-right">{aspectRatio}</span>
                    <span className="text-slate-400">Duration</span>
                    <span className="font-mono font-bold text-slate-200 text-right">{duration}s</span>
                    <span className="text-slate-400">Resolution</span>
                    <span className="font-mono font-bold text-slate-200 text-right">
                      {project.size === 1440 ? '2K (1440p)' : project.size === 2160 ? '4K (2160p)' : `${project.size || 1080}p`}
                    </span>
                    <span className="text-slate-400">Frame rate</span>
                    <span className="font-mono font-bold text-slate-200 text-right">{project.fps} fps</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!accessState.canExportVideo || isRendering || projectRoutes.every((r) => r.points.length === 0)}
                  onClick={handleStartRender}
                  data-testid="create-my-video-button"
                  className="w-full py-3.5 px-5 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 font-extrabold text-sm shadow-xl shadow-teal-500/25 transition-all flex items-center justify-center space-x-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{isRendering ? 'Creating video...' : 'Create my video!'}</span>
                </button>
              </aside>
            )}
    </>
  );

  const activeStepObj = steps.find((s) => s.id === currentStep);

  return (
    <div
      className="editor h-screen w-full max-w-full flex flex-col bg-[var(--bg)] text-[var(--text)] overflow-hidden"
      data-experience={experience}
      data-tier={tier}
    >
      {/* 1. Top Bar (Adaptive for Mobile / Tablet / Desktop) */}
      {experience === 'mobile' ? (
        <header className="topbar min-h-[calc(3rem+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] border-b border-[var(--border)] bg-[var(--panel)] px-2.5 flex items-center justify-between gap-1.5 z-30 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={onBackToHome}
              aria-label="Back to Projects"
              className="min-w-[36px] min-h-[36px] px-2 rounded-lg bg-[var(--panel-2)] border border-[var(--border)] text-xs font-bold text-[var(--text)] flex items-center justify-center shrink-0"
            >
              ←
            </button>
            <input
              className="project-title bg-transparent border border-transparent focus:border-[var(--accent)] font-bold text-xs text-[var(--text)] px-1.5 py-1 rounded min-w-0 flex-1 truncate"
              value={project.name}
              onChange={(e) =>
                onUpdateProject((prev) => ({
                  ...prev,
                  name: e.target.value,
                  updatedAt: Date.now(),
                }))
              }
              aria-label="Project name"
            />
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Compact Aspect Ratio */}
            <select
              value={project.aspect}
              aria-label="Video aspect ratio"
              onChange={(e) =>
                onUpdateProject((prev) => ({
                  ...prev,
                  aspect: e.target.value as any,
                  aspectRatio: e.target.value as any,
                  updatedAt: Date.now(),
                }))
              }
              className="bg-[var(--panel-2)] text-[var(--text)] text-[10px] font-bold border border-[var(--border)] rounded-lg px-1.5 py-1 min-h-[32px]"
            >
              {Array.from(new Set([
                ...(appConfig?.editorOptions?.aspectRatios || ['16:9', '9:16', '1:1']),
                ...(project.aspect ? [project.aspect] : []),
              ])).map((ratio) => (
                <option key={ratio} value={ratio}>
                  {ratio}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => exportProjectFile(project)}
              aria-label="Export project file"
              title="Export .mapanim"
              className="min-w-[32px] min-h-[32px] p-1.5 rounded-lg bg-[var(--panel-2)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center"
            >
              <Download className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label="Help and documentation"
              title="Help"
              className="min-w-[32px] min-h-[32px] p-1.5 rounded-lg bg-[var(--panel-2)] border border-[var(--border)] text-[var(--muted)] flex items-center justify-center"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>

            {appCore.configured && onOpenAccountModal && (
              <button
                type="button"
                onClick={onOpenAccountModal}
                data-testid="mobile-topbar-account-btn"
                className="text-[11px] px-2 py-1 rounded-lg bg-[var(--panel-2)] border border-[var(--border)] text-[var(--text)] max-w-[96px] truncate min-h-[32px]"
              >
                {appCore.customer?.email || 'Sign In'}
              </button>
            )}
          </div>
        </header>
      ) : (
        <header className="topbar h-12 border-b border-[var(--border)] bg-[var(--panel)] px-3 xl:px-4 flex items-center justify-between gap-2 z-30 shrink-0">
          <div className="flex items-center space-x-2 min-w-0">
            <button
              type="button"
              className="back text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)] transition-colors flex items-center space-x-1 shrink-0 min-h-[36px] px-1.5"
              onClick={onBackToHome}
            >
              <span>← Projects</span>
            </button>
            <span className="text-[var(--border)]">/</span>
            <input
              className="project-title bg-transparent border-0 font-semibold text-sm text-[var(--text)] focus:ring-1 focus:ring-[var(--accent)] px-2 py-1 rounded w-36 lg:w-48 min-w-0 truncate"
              value={project.name}
              onChange={(e) =>
                onUpdateProject((prev) => ({
                  ...prev,
                  name: e.target.value,
                  updatedAt: Date.now(),
                }))
              }
              aria-label="Project name"
            />
          </div>

          {/* Multi-Scene Tabs */}
          <div className="scene-tabs flex items-center space-x-1 overflow-x-auto no-scrollbar min-w-0">
            {project.scenes.map((s, idx) => (
              <div
                key={s.id}
                className={`flex items-center px-3 py-1 text-xs rounded-t font-medium transition-colors shrink-0 ${
                  idx === activeSceneIndex
                    ? 'border-b-2 border-[var(--accent)] bg-[var(--panel-2)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveSceneIndex(idx);
                  }}
                  className="mr-1"
                >
                  Scene {idx + 1}
                </button>
                {project.scenes.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteScene(idx);
                    }}
                    className="ml-1 text-[var(--muted)] hover:text-red-400 font-bold text-xs"
                    title={`Delete Scene ${idx + 1}`}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            <button
              onClick={handleAddScene}
              className="px-2 py-1 text-xs text-[var(--muted)] hover:text-[var(--text)] font-medium shrink-0"
              title="Add a new scene"
            >
              +
            </button>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            {/* Export .mapanim Project File */}
            <button
              type="button"
              onClick={async () => {
                const blob = await projectStorage.exportProjectFile(project.id);
                const url = URL.createObjectURL(blob);
                const safeName = project.name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'project';
                const a = document.createElement('a');
                a.href = url;
                a.download = `${safeName}.mapanim`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
              }}
              className="text-xs px-2.5 py-1.5 rounded border border-[var(--border)] hover:bg-[var(--panel-2)] text-[var(--text)] flex items-center space-x-1 min-h-[34px]"
              title="Download project as .mapanim file"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Export .mapanim</span>
            </button>

            <button
              type="button"
              onClick={() => setAboutOpen(true)}
              className="donate-mini text-xs px-2.5 py-1.5 rounded border border-[var(--border)] hover:bg-[var(--panel-2)] text-[var(--text)] min-h-[34px] flex items-center transition-colors"
              title="About Map Animator & Support"
            >
              ❤️ <span className="hidden lg:inline ml-1">Support</span>
            </button>

            {appCore.configured && onOpenAccountModal && (
              <button
                type="button"
                onClick={onOpenAccountModal}
                data-testid="desktop-topbar-account-btn"
                className="text-xs px-2.5 py-1.5 rounded border border-[var(--border)] hover:bg-[var(--panel-2)] text-[var(--text)] min-h-[34px] max-w-[140px] truncate transition-colors"
                title={appCore.customer?.email || 'Sign In to AppCore'}
              >
                {appCore.customer?.email || 'Sign In'}
              </button>
            )}
          </div>
        </header>
      )}

      {/* 2. Step Bar (Desktop & Tablet 8-Step Workflow) */}
      {experience !== 'mobile' && (
        <nav
          aria-label="Editor workflow steps"
          className="stepbar h-11 border-b border-[var(--border)] bg-[var(--panel-2)] px-2.5 xl:px-4 flex items-center justify-between gap-2 z-20 shrink-0"
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {/* Tablet Collapsible Drawer Toggle Button */}
            {experience === 'tablet' && (
              <button
                type="button"
                onClick={() => setTabletDrawerOpen((v) => !v)}
                aria-expanded={tabletDrawerOpen}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition-all shrink-0 min-h-[36px] cursor-pointer ${
                  tabletDrawerOpen
                    ? 'bg-teal-500/15 border-teal-500 text-teal-400'
                    : 'bg-[var(--panel)] border-[var(--border)] text-[var(--text)]'
                }`}
                title={tabletDrawerOpen ? 'Collapse editing panel' : 'Open editing panel'}
              >
                {tabletDrawerOpen ? (
                  <PanelLeftClose className="w-4 h-4" />
                ) : (
                  <PanelLeftOpen className="w-4 h-4" />
                )}
                <span className="hidden md:inline">Panel</span>
              </button>
            )}

            <div className="steps flex items-center space-x-1 overflow-x-auto no-scrollbar min-w-0 py-0.5">
              {steps.map((s) => {
                const isActive = currentStep === s.id;
                return (
                  <button
                    key={s.id}
                    onClick={() => {
                      setCurrentStep(s.id);
                      if (experience === 'tablet') setTabletDrawerOpen(true);
                    }}
                    className={`step px-2 xl:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center space-x-1 xl:space-x-1.5 shrink-0 min-h-[34px] ${
                      isActive
                        ? 'active bg-[var(--panel)] text-[var(--accent)] shadow-sm border border-[var(--border)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--panel)]'
                    }`}
                  >
                    <span className="num opacity-60 text-[10px]">{s.num}</span>
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="stepbar-right flex items-center space-x-2 xl:space-x-3 shrink-0">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="shortcuts-btn text-xs text-[var(--muted)] hover:text-[var(--text)] flex items-center space-x-1.5 px-2 py-1.5 rounded border border-[var(--border)] min-h-[32px]"
              title="Help & Keyboard shortcuts (?)"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span className="shortcuts-label hidden xl:inline">Help & Shortcuts</span>
            </button>

            <label className="aspect-pick flex items-center space-x-1.5 text-xs text-[var(--muted)] cursor-pointer">
              <span className="shape-icon hidden xl:inline-block w-3.5 h-2.5 border border-current rounded-sm"></span>
              <select
                value={project.aspect}
                aria-label="Aspect ratio"
                onChange={(e) =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    aspect: e.target.value as any,
                    aspectRatio: e.target.value as any,
                    updatedAt: Date.now(),
                  }))
                }
                className="bg-[var(--panel)] text-[var(--text)] text-xs border border-[var(--border)] rounded px-2 py-1 focus:ring-1 focus:ring-[var(--accent)] min-h-[32px]"
              >
                {Array.from(new Set([
                  ...(appConfig?.editorOptions?.aspectRatios || ['16:9', '9:16', '1:1']),
                  ...(project.aspect ? [project.aspect] : []),
                ])).map((ratio) => {
                  const labels: Record<string, string> = {
                    '16:9': '16:9 Landscape',
                    '9:16': '9:16 Portrait',
                    '1:1': '1:1 Square',
                    '4:5': '4:5 Instagram',
                    '21:9': '21:9 Cinema',
                  };
                  return (
                    <option key={ratio} value={ratio}>
                      {labels[ratio] || ratio}
                    </option>
                  );
                })}
              </select>
            </label>
          </div>
        </nav>
      )}

      {/* 3. Main Workspace (Preserves single MapViewer instance across all breakpoints) */}
      <div
        className={`workspace-wrap flex-1 flex relative overflow-hidden min-h-0 ${
          experience === 'mobile' ? 'flex-col' : 'flex-row'
        }`}
      >
        {/* Slot 0: Active Editor Panel Container (Desktop Sidebar / Tablet Collapsible Drawer / Mobile Bottom Sheet) */}
        <div
          key="panel-slot"
          className={
            experience === 'mobile'
              ? `mobile-sheet-wrap order-2 w-full flex flex-col bg-[#0f172a] overflow-hidden transition-all duration-200 ${
                  mobileSheetSnap === 'map'
                    ? 'h-auto shrink-0'
                    : mobileSheetSnap === 'full'
                    ? 'flex-1 min-h-0'
                    : 'h-[56%] shrink-0'
                }`
              : 'order-1 h-full shrink-0'
          }
        >
          {experience === 'desktop' && activeStepPanel}

          {experience === 'tablet' && (
            <TabletDrawerContainer
              isOpen={tabletDrawerOpen}
              onToggle={() => setTabletDrawerOpen((v) => !v)}
              isOverlayMode={tier === 'tablet-portrait'}
              activeStepLabel={activeStepObj?.label || 'Editor'}
            >
              {activeStepPanel}
            </TabletDrawerContainer>
          )}

          {experience === 'mobile' && (
            <>
              {/* Compact Mobile Playback & Timeline Strip */}
              <div className="h-10 px-2.5 bg-[#16191e] border-t border-slate-800 flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (currentTime >= duration) {
                      handleSeekTimeline(0);
                      setIsPlaying(true);
                    } else {
                      setIsPlaying(!isPlaying);
                    }
                  }}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-7 h-7 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] flex items-center justify-center shrink-0"
                >
                  {isPlaying ? (
                    <Pause className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={duration}
                  step={0.1}
                  value={currentTime}
                  onChange={(e) => handleSeekTimeline(parseFloat(e.target.value))}
                  aria-label="Timeline scrubber"
                  className="flex-1 min-w-0 h-1.5 bg-[var(--panel-2)] rounded-lg appearance-none cursor-pointer accent-[var(--accent)]"
                />
                <span className="text-[10px] font-mono text-slate-400 shrink-0">
                  {currentTime.toFixed(1)}s/{duration}s
                </span>
              </div>

              <MobileSheetHeader
                currentStep={currentStep}
                onSelectStep={(s) => {
                  setCurrentStep(s);
                  if (mobileSheetSnap === 'map') setMobileSheetSnap('split');
                }}
                sheetSnap={mobileSheetSnap}
                onSetSheetSnap={setMobileSheetSnap}
              />

              {mobileSheetSnap !== 'map' && (
                <div className="mobile-panel-scroll flex-1 overflow-y-auto overflow-x-hidden">
                  {activeStepPanel}
                </div>
              )}
            </>
          )}
        </div>

        {/* Slot 1: 3D Map Stage (Always mounted in identical DOM position) */}
        <main
          key="stage-slot"
          ref={stageRef}
          className={`stage relative min-w-0 ${
            experience === 'mobile'
              ? mobileSheetSnap === 'full'
                ? 'order-1 h-[22%] min-h-[100px] w-full shrink-0'
                : 'order-1 flex-1 w-full min-h-[150px]'
              : 'order-2 flex-1 h-full'
          }`}
        >
          <MapViewer
            ref={mapViewerRef}
            themeId={activeScene.mapThemeId}
            mapLabels={mapLabels}
            labelLang={labelLang || undefined}
            regions={regions}
            terrain={false}
            aspect={project.aspect}
            aspectRatio={aspectRatio}
            size={project.size}
            routes={projectRoutes}
            signs={activeScene.signs}
            photoSchedule={scenePhotoSchedule}
            totalRouteDistanceKm={totalPreviewDistanceKm}
            currentStep={currentStep}
            currentTime={quickPreviewState !== 'idle' ? quickPreviewProgress * duration : currentTime}
            duration={duration}
            routeProgress={
              quickPreviewState !== 'idle'
                ? quickPreviewDistanceProgress
                : fullPreviewRouteProgress
            }
            timelineState={resolveSceneTimelineContext(
              activeSceneIndex,
              quickPreviewState !== 'idle' ? quickPreviewProgress * duration : currentTime,
              precomputedProjectTimeline,
              project.scenes
            )}
            overlays={activeScene.overlays}
            cameraMode={cameraMode}
            cameraPreset={cameraPreset}
            followOrient={followOrient}
            rotateOffset={rotateOffset}
            followZoom={followZoom}
            wholeTourZoomOffset={wholeTourZoomOffset}
            tilt={tilt}
            lookAhead={lookAhead}
            distanceKm={distanceKm}
            heightKm={heightKm}
            orbitDirection={orbitDirection}
            cameraBlocks={activeScene.cameraBlocks}
            includeMapCredit={project.includeMapCredit ?? true}
            mapCredit={project.mapCredit}
            isPlaying={isPlaying}
            fitRouteRequested={fitRouteRequested}
            destinationPreview={destinationPreview}
            isQuickPreviewActive={quickPreviewState !== 'idle'}
            isQuickPreviewPlaying={quickPreviewState === 'playing'}
            quickPreviewProgress={quickPreviewProgress}
            quickPreviewRemainingDistance={
              quickPreviewState !== 'idle'
                ? `${remainingPreviewDistanceKm.toFixed(1)} km`
                : undefined
            }
            canonicalRoute={canonicalRoute}
            onUpdateCanonicalRoute={handleUpdateCanonicalRoute}
            onUpdateOverlays={handleUpdateOverlays}
            onUpdateRoute={handleUpdateRoute}
            onAddPoint={handleAddPoint}
            onAddSign={handleAddSign}
            onUpdateSign={handleUpdateSign}
            selectedSignId={selectedPhotoSignId}
            onSelectSign={setSelectedPhotoSignId}
            onMapCameraChange={handleMapCameraChange}
            onStartInteraction={beginTrackingInteraction}
            onMoveInteraction={notifyInteractionMoved}
            onEndInteraction={endTrackingInteraction}
            onCancelInteraction={cancelTrackingInteraction}
            activeFreeDrawSegment={activeFreeDrawSegment}
            onFreeDrawAddPoint={handleFreeDrawAddPoint}
            onFreeDrawReplacePoints={handleFreeDrawReplacePoints}
            onFreeDrawUpdatePoint={handleFreeDrawUpdatePoint}
            onFreeDrawInsertPoint={handleFreeDrawInsertPoint}
            onFreeDrawDeletePoint={handleFreeDrawDeletePoint}
          />
        </main>
      </div>

      {/* Offscreen Independent Export Renderer (never touches editor camera or playback state) */}
      {isRendering && exportConfig && (() => {
        const expScene = project.scenes[exportSceneIndex] || project.scenes[0];
        const logicalDims = getLogicalExportStageSize(exportConfig.aspectRatio, exportConfig.size);
        const exportPixelRatio = getExportPixelRatio(exportConfig.aspectRatio, exportConfig.size);
        return (
          <div
            ref={exportStageRef}
            data-testid="export-stage"
            aria-hidden="true"
            style={{
              position: 'fixed',
              left: '-10000px',
              top: 0,
              width: `${logicalDims.width}px`,
              height: `${logicalDims.height}px`,
              pointerEvents: 'none',
              overflow: 'hidden',
            }}
          >
            <MapViewer
              ref={exportMapViewerRef}
              isExport
              exportPixelRatio={exportPixelRatio}
              onExportReady={handleExportMapReady}
              themeId={expScene.mapThemeId}
              mapLabels={expScene.mapLabels ?? true}
              labelLang={expScene.labelLang || undefined}
              regions={expScene.regions ?? false}
              terrain={false}
              aspect={exportConfig.aspectRatio}
              aspectRatio={exportConfig.aspectRatio}
              size={project.size}
              routes={projectRoutes}
              signs={expScene.signs}
              totalRouteDistanceKm={totalPreviewDistanceKm}
              currentStep="preview"
              currentTime={exportSceneTime}
              duration={expScene.duration || 15}
              routeProgress={resolveSceneRouteDistanceProgress(
                exportSceneIndex,
                exportSceneTime,
                precomputedProjectTimeline,
                project.scenes
              )}
              timelineState={resolveSceneTimelineContext(
                exportSceneIndex,
                exportSceneTime,
                precomputedProjectTimeline,
                project.scenes
              )}
              overlays={expScene.overlays}
              cameraMode={cameraMode}
              cameraPreset={cameraPreset}
              followOrient={followOrient}
              rotateOffset={rotateOffset}
              followZoom={followZoom}
            wholeTourZoomOffset={wholeTourZoomOffset}
              tilt={tilt}
              lookAhead={lookAhead}
              distanceKm={distanceKm}
              heightKm={heightKm}
              orbitDirection={orbitDirection}
              cameraBlocks={expScene.cameraBlocks}
              includeMapCredit={project.includeMapCredit ?? true}
              mapCredit={project.mapCredit}
              isPlaying={true}
              canonicalRoute={canonicalRoute}
            />
          </div>
        );
      })()}

      {/* Render Progress Scrim Dialog */}
      {isRendering &&
        createPortal(
          <div className="scrim">
            <div className="dialog p-6 text-center space-y-4 max-w-sm" role="dialog">
              <h3 className="text-base font-bold text-[var(--text)]">Rendering video</h3>
              <p className="text-xs text-[var(--muted)]">{renderStatus}</p>
              <div className="w-full h-2 rounded-full bg-[var(--panel-2)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)] transition-all duration-300"
                  style={{ width: `${renderProgress}%` }}
                />
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-mono font-bold text-[var(--accent)]">
                  {renderProgress}%
                </span>
                <button
                  type="button"
                  onClick={handleCancelRender}
                  className="ghost text-xs px-3 py-1.5"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* More Map Themes Dialog (`A6` exact portal dialog) */}
      {moreThemesOpen &&
        createPortal(
          <div
            className="scrim"
            onClick={(e) => e.target === e.currentTarget && setMoreThemesOpen(false)}
          >
            <div
              className="dialog picker-dialog"
              role="dialog"
              aria-modal="true"
              aria-label="More map themes"
            >
              <div className="dialog-head">
                <h3>More map themes</h3>
                <button
                  className="ghost icon-only"
                  onClick={() => setMoreThemesOpen(false)}
                  aria-label="Close"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
              <div className="more-themes" role="radiogroup" aria-label="More map themes">
                {MORE_THEMES_LIST.map((theme) => (
                  <button
                    key={theme.id}
                    role="radio"
                    aria-checked={activeScene.mapThemeId === theme.id}
                    className="theme more-theme"
                    onClick={() => {
                      updateActiveScene({ mapThemeId: theme.id });
                      setMoreThemesOpen(false);
                    }}
                  >
                    <ThemeSwatch info={theme} />
                    <span className="more-theme-name">{theme.name}</span>
                    <span className="more-theme-note">{theme.note}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 4. Bottom Navigation (Mobile 4-Stage Bar) OR Timeline Scrubber (Tablet / Desktop) */}
      {experience === 'mobile' ? (
        <MobileBottomStageBar
          currentStep={currentStep}
          onSelectStage={handleSelectMobileStage}
        />
      ) : (
        <footer className="timeline h-16 border-t border-[var(--border)] bg-[var(--panel)] px-4 xl:px-6 flex items-center space-x-4 xl:space-x-6 z-20 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (currentStep === 'route') {
                if (quickPreviewState === 'playing') {
                  pauseQuickPreview();
                } else if (quickPreviewState === 'paused') {
                  resumeQuickPreview();
                } else if (quickPreviewState === 'finished') {
                  restartQuickPreview();
                } else {
                  startQuickPreview();
                }
              } else {
                if (currentTime >= duration) {
                  handleSeekTimeline(0);
                  setIsPlaying(true);
                } else {
                  setIsPlaying(!isPlaying);
                }
              }
            }}
            className="w-9 h-9 rounded-full bg-[var(--accent)] hover:bg-[#ff6930] text-[var(--accent-ink)] flex items-center justify-center shadow-md transition-transform active:scale-95 shrink-0"
            title={
              currentStep === 'route'
                ? (quickPreviewState === 'playing' ? 'Pause Route Preview' : 'Play Route Preview')
                : (isPlaying ? 'Pause (Space)' : 'Play (Space)')
            }
          >
            {(currentStep === 'route' ? quickPreviewState === 'playing' : isPlaying) ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <div className="flex-1 flex flex-col space-y-1 relative min-w-0">
            {currentStep === 'route' ? (
              <>
                <div className="flex justify-between text-[11px] text-[var(--muted)] font-mono">
                  <span>
                    {totalPreviewDistanceKm > 0
                      ? `${(quickPreviewDistanceProgress * totalPreviewDistanceKm).toFixed(1)} km (${Math.round(quickPreviewProgress * 100)}%)`
                      : '0.0 km (0%)'}
                  </span>
                  <span>
                    {totalPreviewDistanceKm > 0
                      ? `${remainingPreviewDistanceKm.toFixed(1)} km left / ${totalPreviewDistanceKm.toFixed(1)} km`
                      : '0.0 km'}
                  </span>
                </div>
                <div className="relative flex items-center">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.001}
                    value={quickPreviewProgress}
                    onChange={(e) => {
                      const p = parseFloat(e.target.value);
                      handleSeekQuickPreview(p);
                    }}
                    className="w-full h-1.5 bg-[var(--panel-2)] rounded-lg appearance-none cursor-pointer accent-teal-400"
                    aria-label="Route Preview Progress"
                  />
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between text-[11px] text-[var(--muted)] font-mono">
                  <span>{currentTime.toFixed(1)}s</span>
                  <span>{duration.toFixed(1)}s</span>
                </div>
                <div className="relative flex items-center">
                  <input
                    type="range"
                    min={0}
                    max={duration}
                    step={0.1}
                    value={currentTime}
                    onChange={(e) => handleSeekTimeline(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-[var(--panel-2)] rounded-lg appearance-none cursor-pointer accent-[var(--accent)]"
                  />
                </div>
              </>
            )}
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (currentStep === 'route') {
                  restartQuickPreview();
                } else {
                  handleSeekTimeline(0);
                  setIsPlaying(true);
                }
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
              title={currentStep === 'route' ? 'Restart Route Preview' : 'Restart Video Preview'}
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <span
              data-testid="timeline-duration-badge"
              className="text-xs font-mono font-semibold text-slate-300 px-2.5 py-1 bg-[var(--panel-2)] rounded-md border border-[var(--border)] min-h-[32px] flex items-center"
              title="Selected animation length (configured in Route tab)"
            >
              {formatDurationDisplay(duration)}s
            </span>
          </div>
        </footer>
      )}

      {/* Help & Keyboard Shortcuts Modal Dialog (Official Help Document) */}
      {helpOpen &&
        createPortal(
          <div
            className="scrim"
            onClick={(e) => e.target === e.currentTarget && setHelpOpen(false)}
          >
            <div
              className="dialog p-6 max-w-2xl max-h-[85vh] overflow-y-auto space-y-4"
              role="dialog"
              aria-modal="true"
              aria-label="Map Animator Help"
            >
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <div className="flex items-center space-x-3">
                  <h2 className="text-lg font-bold text-[var(--text)]">Help & Documentation</h2>
                  <div className="flex bg-[var(--panel-2)] rounded-md p-0.5 text-xs">
                    <button
                      onClick={() => setHelpTab('guide')}
                      className={`px-2.5 py-1 rounded ${
                        helpTab === 'guide'
                          ? 'bg-[var(--panel)] text-[var(--text)] font-semibold shadow-sm'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      Guide
                    </button>
                    <button
                      onClick={() => setHelpTab('shortcuts')}
                      className={`px-2.5 py-1 rounded ${
                        helpTab === 'shortcuts'
                          ? 'bg-[var(--panel)] text-[var(--text)] font-semibold shadow-sm'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      Shortcuts
                    </button>
                    <button
                      onClick={() => setHelpTab('heic')}
                      className={`px-2.5 py-1 rounded ${
                        helpTab === 'heic'
                          ? 'bg-[var(--panel)] text-[var(--text)] font-semibold shadow-sm'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      iPhone HEIC
                    </button>
                  </div>
                </div>
                <button
                  onClick={() => setHelpOpen(false)}
                  className="text-[var(--muted)] hover:text-[var(--text)] text-lg p-1"
                >
                  ✕
                </button>
              </div>

              {/* Tab 1: Workflow Guide */}
              {helpTab === 'guide' && (
                <div className="space-y-4 text-xs text-[var(--text)] leading-relaxed">
                  <p className="text-[var(--muted)]">
                    A video is made in six steps, shown along the top of the editor. You can move between them at any time.
                  </p>

                  <div className="space-y-1">
                    <h3 className="font-bold text-sm text-[var(--accent)]">1. Route</h3>
                    <p className="text-[var(--muted)]">
                      The editor opens ready to draw: click on the map to place points, or drop in a GPX, KML, KMZ or IGC file. Drag points to move them, double-click a point to make it a sharp corner, and click on the line to add a point in between.
                    </p>
                    <p className="text-[var(--muted)]">
                      Use the <b>⋯ menu</b> on the route to <i>Rename</i>, <i>Duplicate as new route</i>, <i>Make it smooth</i>, <i>Reverse route</i>, or <i>Clear route</i>. Use the <b>Legs box</b> to switch transport modes mid-route (e.g. from motorcycle to ferry or plane).
                    </p>
                    <p className="text-[var(--muted)]">
                      Click any point to choose <b>Pause here</b> (½ to 20 seconds). Paused points show a small ⏸ mark while editing.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-bold text-sm text-[var(--accent)]">2. Map</h3>
                    <p className="text-[var(--muted)]">
                      Pick a map theme: the primary ones in view or More for twenty others (Old Atlas, Swiss Topo, Blueprint, Military 1930s army map, Neon Night, etc.). Toggle place names in 40 languages and region borders.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-bold text-sm text-[var(--accent)]">3. Signs</h3>
                    <p className="text-[var(--muted)]">
                      Add Map pins, Campsite tents, Start arches, Finish checkered flags, Hotels, or Photos. Photos with GPS metadata are placed automatically where they were taken. Concurrent photos display side-by-side on leader strings without overlapping.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-bold text-sm text-[var(--accent)]">4. Overlays</h3>
                    <p className="text-[var(--muted)]">
                      Add a title with subtitle, live distance, altitude (including below sea level, like Dead Sea -430m), speed, cumulative Climb & Descent counters (meters climbed and descended), dynamic elevation profile chart, and compass rose.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-bold text-sm text-[var(--accent)]">5. Camera</h3>
                    <p className="text-[var(--muted)]">
                      Choose between <b>Follow</b> (tracks moving symbol), <b>Still</b> (fixed panoramic view), <b>Tripod</b> (stands in one spot and turns to watch symbol go by), or <b>Orbit</b> (smoothly circles 360°). Tilt up to 80° for sweeping flyovers.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-bold text-sm text-[var(--accent)]">6. Preview & export</h3>
                    <p className="text-[var(--muted)]">
                      Select resolution (480p to 4K) and frame rate (24, 25, 30, 50, 60 fps). You can leave map credit out of the video as long as you copy the attribution credit snippet to where you publish. Multi-scene projects can toggle <i>All scenes in one video</i>.
                    </p>
                  </div>
                </div>
              )}

              {/* Tab 2: Keyboard Shortcuts */}
              {helpTab === 'shortcuts' && (
                <div className="space-y-3 text-xs">
                  <div className="border border-[var(--border)] rounded-lg overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[var(--panel-2)] border-b border-[var(--border)]">
                          <th className="p-2.5 font-bold text-[var(--text)]">Shortcut</th>
                          <th className="p-2.5 font-bold text-[var(--text)]">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        <tr>
                          <td className="p-2 font-mono font-bold text-[var(--accent)]">1 – 6</td>
                          <td className="p-2 text-[var(--muted)]">Go to step: Route, Map, Signs, Overlays, Camera, Preview</td>
                        </tr>
                        <tr>
                          <td className="p-2 font-mono font-bold text-[var(--accent)]">Space</td>
                          <td className="p-2 text-[var(--muted)]">Play or pause the preview animation</td>
                        </tr>
                        <tr>
                          <td className="p-2 font-mono font-bold text-[var(--accent)]">⌘ / Ctrl + Z</td>
                          <td className="p-2 text-[var(--muted)]">Undo last point placed on route</td>
                        </tr>
                        <tr>
                          <td className="p-2 font-mono font-bold text-[var(--accent)]">Hold ⌘ / Ctrl + drag</td>
                          <td className="p-2 text-[var(--muted)]">Turn and tilt the 3D map view</td>
                        </tr>
                        <tr>
                          <td className="p-2 font-mono font-bold text-[var(--accent)]">/</td>
                          <td className="p-2 text-[var(--muted)]">Search places and geographical features (Photon)</td>
                        </tr>
                        <tr>
                          <td className="p-2 font-mono font-bold text-[var(--accent)]">Esc</td>
                          <td className="p-2 text-[var(--muted)]">Close open dialogs or clear selection</td>
                        </tr>
                        <tr>
                          <td className="p-2 font-mono font-bold text-[var(--accent)]">?</td>
                          <td className="p-2 text-[var(--muted)]">Show this Help & Shortcuts guide</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Tab 3: iPhone Photos (HEIC) */}
              {helpTab === 'heic' && (
                <div className="space-y-3 text-xs text-[var(--muted)] leading-relaxed">
                  <p>
                    iPhones save photos as HEIC, which only Safari can show directly. To use them in Chrome, Edge or Firefox, turn them into JPEG first while preserving their EXIF GPS location:
                  </p>
                  <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                      <b>On a Mac, in Photos:</b> Select photos → <i>File → Export → Export Photos</i>. Choose JPEG and tick <i>Location information</i>.
                    </li>
                    <li>
                      <b>On a Mac, in Finder:</b> Select photos → right-click → <i>Quick Actions → Convert Image</i>, and choose JPEG.
                    </li>
                    <li>
                      <b>On a Windows PC:</b> On iPhone, set <i>Settings → Apps → Photos → Transfer to Mac or PC</i> to <i>Automatic</i>.
                    </li>
                    <li>
                      <b>From now on:</b> On iPhone, <i>Settings → Camera → Formats → Most Compatible</i> saves new photos as JPEG straight away.
                    </li>
                    <li>
                      <b>Or use Safari on Mac:</b> Safari renders HEIC photos natively and auto-places them where they were taken.
                    </li>
                  </ul>
                </div>
              )}

              <div className="pt-3 border-t border-[var(--border)] text-right">
                <button
                  onClick={() => setHelpOpen(false)}
                  className="btn primary"
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* About & Support Modal */}
      {aboutOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            onClick={() => setAboutOpen(false)}
          >
            <div
              className="bg-[var(--panel)] border border-[var(--border)] rounded-xl shadow-2xl max-w-md w-full p-6 space-y-5 text-[var(--text)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
                <div className="flex items-center gap-3">
                  <img
                    src="/brand/logos/map-animator-icon.svg"
                    alt="Map Animator"
                    className="w-10 h-10 rounded-full object-contain shrink-0 shadow-sm"
                  />
                  <div>
                    <h2 className="text-lg font-bold">Map Animator</h2>
                    <p className="text-xs text-[var(--muted)]">Version 1.2.0</p>
                  </div>
                </div>
                <button
                  onClick={() => setAboutOpen(false)}
                  className="p-1 rounded-md text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--panel-2)] text-lg leading-none"
                  aria-label="Close modal"
                >
                  ×
                </button>
              </div>

              <div className="space-y-4 text-xs leading-relaxed text-[var(--muted)]">
                <div className="flex flex-col items-center justify-center p-3 rounded-xl bg-[var(--panel-2)] border border-[var(--border)] text-center">
                  <img
                    src="/brand/logos/map-animator-full-vuqelio.svg"
                    alt="Map Animator by Vuqelio"
                    className="w-32 h-32 object-contain drop-shadow-md mb-2"
                  />
                  <p className="text-xs font-semibold text-[var(--text)]">Map Animator</p>
                  <p className="text-[11px] text-[var(--muted)]">By Vuqelio</p>
                </div>

                <p className="text-sm font-medium text-[var(--text)]">
                  3D Animated Travel &amp; Route Video Creator
                </p>
                <p>
                  Create stunning 3D animated route videos from GPX traces, waypoints, and travel photos. Rendered with high-fidelity camera kinematics, terrain relief, and customizable map styles.
                </p>

                <div className="pt-2 border-t border-[var(--border)] space-y-2">
                  <p className="font-semibold text-[var(--text)]">Official Links &amp; Support</p>
                  <div className="flex flex-col gap-2">
                    <a
                      href="https://www.youtube.com/@JustDoIt-Ver2.0"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 p-2 rounded-lg border border-[var(--border)] hover:bg-[var(--panel-2)] text-[var(--text)] transition-colors"
                    >
                      <span className="text-base text-red-500">▶</span>
                      <div>
                        <p className="font-medium">YouTube Tutorials &amp; Updates</p>
                        <p className="text-[11px] text-[var(--muted)]">@JustDoIt-Ver2.0</p>
                      </div>
                    </a>
                    <a
                      href="https://paypal.me/wiselink"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 p-2 rounded-lg border border-orange-500/40 bg-orange-500/5 hover:bg-orange-500/15 text-[var(--text)] transition-colors"
                    >
                      <span className="text-base">❤️</span>
                      <div>
                        <p className="font-medium text-orange-400">Support Map Animator</p>
                        <p className="text-[11px] text-[var(--muted)]">Voluntary contribution via PayPal</p>
                      </div>
                    </a>
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border)] space-y-1 text-[11px]">
                  <p className="font-semibold text-[var(--text)]">Map &amp; Data Attributions</p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li>Map data © OpenStreetMap contributors</li>
                    <li>Vector styling by OpenMapTiles &amp; OpenFreeMap</li>
                    <li>Satellite imagery © EOxCloudless (Copernicus Sentinel data)</li>
                    <li>Elevation data by AWS Terrain Tiles</li>
                  </ul>
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--border)] text-right">
                <button
                  onClick={() => setAboutOpen(false)}
                  className="btn primary"
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
