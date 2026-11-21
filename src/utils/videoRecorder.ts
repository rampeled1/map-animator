/**
 * In-browser composite canvas video recording engine.
 * Combines the 3D MapLibre WebGL canvas AND the SVG route/sign/HUD overlays
 * into a single high-bitrate MP4/WebM video stream.
 */

import type { AspectRatioOption, Scene } from '../types/index.ts';
import {
  APP_EXPIRED_TITLE,
  APP_EXPIRED_MESSAGE,
  getAppAccessState,
} from '../services/appAccessService.ts';
import { saveExportedBlob } from '../platform/platformAdapter.ts';

export type ExportResolutionSize = 480 | 720 | 1080 | 1440 | 2160;

export interface RenderOptions {
  durationSec: number;
  fps: number;
  aspectRatio?: AspectRatioOption;
  size?: ExportResolutionSize;
  onFrame?: (elapsedSec: number, dtSec: number, rafTime: number) => void;
  onDrawOverlay?: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    elapsedSec: number
  ) => void;
  onProgress?: (percent: number, text: string) => void;
  onFinish?: (blob: Blob, filename: string) => void;
  onCancel?: () => void;
  onError?: (error: Error) => void;
}

export interface ExportDrawRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export function getExportDimensions(
  aspectRatio?: AspectRatioOption,
  size: ExportResolutionSize = 1080
): { width: number; height: number } {
  const shortSide =
    size === 480 || size === 720 || size === 1080 || size === 1440 || size === 2160
      ? size
      : 1080;
  const longSide =
    shortSide === 480
      ? 854
      : shortSide === 720
      ? 1280
      : shortSide === 1440
      ? 2560
      : shortSide === 2160
      ? 3840
      : 1920;

  switch (aspectRatio) {
    case '9:16':
      return { width: shortSide, height: longSide };
    case '1:1':
      return { width: shortSide, height: shortSide };
    case '16:9':
    default:
      return { width: longSide, height: shortSide };
  }
}

/**
 * Returns the fixed logical CSS viewport size for the offscreen export MapViewer.
 * Using a consistent 720p logical stage (or 480p for 480p exports) combined with
 * `pixelRatio = outputWidth / logicalWidth` ensures MapLibre vector tile labels,
 * road shields, and `fitBounds` geographic framing match the editor preview across
 * 1080p, 2K, and 4K exports without shrinking labels or widening the map area.
 */
export function getLogicalExportStageSize(
  aspectRatio?: AspectRatioOption,
  size: ExportResolutionSize = 1080
): { width: number; height: number } {
  const logicalSize: ExportResolutionSize = size === 480 ? 480 : 720;
  return getExportDimensions(aspectRatio, logicalSize);
}

/**
 * Returns the devicePixelRatio multiplier needed so the MapLibre WebGL canvas
 * renders at exact `getExportDimensions` output pixels from the logical stage.
 */
export function getExportPixelRatio(
  aspectRatio?: AspectRatioOption,
  size: ExportResolutionSize = 1080
): number {
  const out = getExportDimensions(aspectRatio, size);
  const logical = getLogicalExportStageSize(aspectRatio, size);
  return logical.width > 0 ? out.width / logical.width : 1;
}

export function getExportBitrateBps(size: ExportResolutionSize = 1080): number {
  switch (size) {
    case 480:
      return 4_000_000;
    case 720:
      return 8_000_000;
    case 1440:
      return 22_000_000;
    case 2160:
      return 40_000_000;
    case 1080:
    default:
      return 12_000_000;
  }
}

export function computeExportDrawRect(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number
): ExportDrawRect {
  if (srcW <= 0 || srcH <= 0) {
    return { sx: 0, sy: 0, sw: targetW, sh: targetH, dx: 0, dy: 0, dw: targetW, dh: targetH };
  }
  const targetAspect = targetW / targetH;
  const srcAspect = srcW / srcH;

  if (Math.abs(srcAspect - targetAspect) < 1e-4) {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: 0, dy: 0, dw: targetW, dh: targetH };
  }

  if (srcAspect > targetAspect) {
    const sw = srcH * targetAspect;
    const sx = (srcW - sw) / 2;
    return { sx, sy: 0, sw, sh: srcH, dx: 0, dy: 0, dw: targetW, dh: targetH };
  }

  const sh = srcW / targetAspect;
  const sy = (srcH - sh) / 2;
  return { sx: 0, sy, sw: srcW, sh, dx: 0, dy: 0, dw: targetW, dh: targetH };
}

export function resolveExportSceneAtTime(
  scenes: Pick<Scene, 'duration'>[],
  elapsedSec: number,
  renderAllScenes: boolean,
  fallbackSceneIndex: number
): { sceneIndex: number; localTime: number; sceneDuration: number; localProgress: number } {
  if (!scenes || scenes.length === 0) {
    return { sceneIndex: 0, localTime: 0, sceneDuration: 15, localProgress: 0 };
  }

  if (!renderAllScenes || scenes.length === 1) {
    const idx = Math.max(0, Math.min(scenes.length - 1, fallbackSceneIndex));
    const sceneDuration = Math.max(0.001, scenes[idx]?.duration || 15);
    const localTime = Math.max(0, Math.min(sceneDuration, elapsedSec));
    const localProgress = Math.max(0, Math.min(1, localTime / sceneDuration));
    return { sceneIndex: idx, localTime, sceneDuration, localProgress };
  }

  let accumulated = 0;
  for (let i = 0; i < scenes.length; i++) {
    const dur = Math.max(0.001, scenes[i]?.duration || 15);
    if (elapsedSec < accumulated + dur || i === scenes.length - 1) {
      const localTime = Math.max(0, Math.min(dur, elapsedSec - accumulated));
      const localProgress = Math.max(0, Math.min(1, localTime / dur));
      return { sceneIndex: i, localTime, sceneDuration: dur, localProgress };
    }
    accumulated += dur;
  }

  const lastIdx = scenes.length - 1;
  const lastDur = Math.max(0.001, scenes[lastIdx]?.duration || 15);
  return { sceneIndex: lastIdx, localTime: lastDur, sceneDuration: lastDur, localProgress: 1 };
}

export function startCanvasRecording(
  mapContainer: HTMLElement,
  projectName: string,
  options: RenderOptions
): { stop: () => void } {
  const accessState = getAppAccessState();
  if (!accessState.canExportVideo) {
    throw new Error(`${APP_EXPIRED_TITLE} ${APP_EXPIRED_MESSAGE}`);
  }

  const mapCanvas = mapContainer.querySelector('canvas') as HTMLCanvasElement | null;
  if (!mapCanvas) {
    throw new Error('No map canvas available for rendering.');
  }

  const fps = options.fps || 30;
  const durationSec = Math.max(0.1, options.durationSec || 1);
  const exportSize: ExportResolutionSize = options.size || 1080;
  const { width, height } = getExportDimensions(options.aspectRatio, exportSize);

  // Offscreen composite canvas combining WebGL map + SVG overlays
  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = width;
  compositeCanvas.height = height;
  const ctx = compositeCanvas.getContext('2d');
  if (!ctx) {
    throw new Error(
      `Your browser could not allocate a ${width}×${height} export canvas. Try closing other tabs or selecting a lower resolution.`
    );
  }

  let active = true;
  let cancelled = false;
  let errored = false;
  let cleanedUp = false;
  let latestOverlayImg: HTMLImageElement | null = null;
  let encodingSvg = false;
  let rafId = 0;

  const updateSvgSnapshot = () => {
    if (!active || encodingSvg) return;
    const svgs = Array.from(mapContainer.querySelectorAll('svg.overlay')) as SVGSVGElement[];
    if (svgs.length === 0) return;

    encodingSvg = true;
    try {
      const mergedSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const clientW = mapCanvas.clientWidth || width;
      const clientH = mapCanvas.clientHeight || height;
      mergedSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      mergedSvg.setAttribute('width', String(width));
      mergedSvg.setAttribute('height', String(height));
      mergedSvg.setAttribute('viewBox', `0 0 ${clientW} ${clientH}`);

      for (const svg of svgs) {
        const clone = svg.cloneNode(true) as SVGSVGElement;
        // Strip editor-only framing chrome & anchor handles from final exported video
        clone
          .querySelectorAll('.dim, .frame-outline, .frame-label, .anchor, [data-testid="draggable-title-hud"]')
          .forEach((el) => el.remove());
        while (clone.firstChild) {
          mergedSvg.appendChild(clone.firstChild);
        }
      }

      const xml = new XMLSerializer().serializeToString(mergedSvg);
      const svgUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
      const img = new Image();
      img.onload = () => {
        latestOverlayImg = img;
        encodingSvg = false;
      };
      img.onerror = () => {
        encodingSvg = false;
      };
      img.src = svgUrl;
    } catch {
      encodingSvg = false;
    }
  };

  const stream = compositeCanvas.captureStream(fps);

  let mimeType = 'video/mp4;codecs=avc1';
  if (!MediaRecorder.isTypeSupported(mimeType)) {
    mimeType = 'video/webm;codecs=vp9';
  }
  if (!MediaRecorder.isTypeSupported(mimeType)) {
    mimeType = 'video/webm';
  }

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: getExportBitrateBps(exportSize),
    });
  } catch (err) {
    stream.getTracks().forEach((track) => track.stop());
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Your device or browser could not initialize ${exportSize}p (${width}×${height}) video encoding (${detail}). Try 1080p Full HD or a different browser.`
    );
  }

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) {
      chunks.push(e.data);
    }
  };

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    active = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    try {
      stream.getTracks().forEach((track) => track.stop());
    } catch {
      // Ignore track stop errors during teardown
    }
  };

  recorder.onerror = (e: any) => {
    errored = true;
    cleanup();
    const err =
      e?.error instanceof Error
        ? e.error
        : new Error(e?.message || 'Video recording failed.');
    options.onError?.(err);
  };

  recorder.onstop = () => {
    cleanup();
    if (errored) return;
    if (cancelled) {
      options.onCancel?.();
      return;
    }

    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type: mimeType });
    const filename = `${projectName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'map-animation'}.${ext}`;

    // Save video (native Share Sheet with 'Save Video' on iOS, browser download on Web/Desktop)
    void saveExportedBlob(blob, filename);

    options.onFinish?.(blob, filename);
  };

  // Report 0% immediately and prepare frame 0 before starting MediaRecorder
  options.onProgress?.(0, 'Rendering frame (0%)...');
  const initPerf = performance.now();
  let startPerf: number | null = null;
  let lastPerf = initPerf;
  let lastReportedProgress = 0;
  let lastProgressReportTime = initPerf;
  const totalMs = durationSec * 1000;

  const drawCompositeFrame = (elapsedSec: number) => {
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    const rect = computeExportDrawRect(mapCanvas.width, mapCanvas.height, width, height);
    ctx.drawImage(
      mapCanvas,
      rect.sx,
      rect.sy,
      rect.sw,
      rect.sh,
      rect.dx,
      rect.dy,
      rect.dw,
      rect.dh
    );
    if (latestOverlayImg) {
      const imgW = latestOverlayImg.naturalWidth || latestOverlayImg.width || width;
      const imgH = latestOverlayImg.naturalHeight || latestOverlayImg.height || height;
      const overlayRect = computeExportDrawRect(imgW, imgH, width, height);
      ctx.drawImage(
        latestOverlayImg,
        overlayRect.sx,
        overlayRect.sy,
        overlayRect.sw,
        overlayRect.sh,
        overlayRect.dx,
        overlayRect.dy,
        overlayRect.dw,
        overlayRect.dh
      );
    }
    options.onDrawOverlay?.(ctx, width, height, elapsedSec);
  };

  try {
    options.onFrame?.(0, 0, initPerf);
  } catch (err: any) {
    errored = true;
    cleanup();
    options.onError?.(err instanceof Error ? err : new Error(String(err)));
    return { stop: () => cleanup() };
  }

  updateSvgSnapshot();
  drawCompositeFrame(0);

  const renderCompositeLoop = (now: number) => {
    if (!active) return;

    if (startPerf === null) {
      startPerf = now;
      lastPerf = now;
      lastProgressReportTime = now;
    }

    const elapsedMs = Math.max(0, now - startPerf);
    const elapsedSec = Math.min(durationSec, elapsedMs / 1000);
    const dtSec = Math.max(0, (now - lastPerf) / 1000);
    lastPerf = now;

    try {
      options.onFrame?.(elapsedSec, dtSec, now);
    } catch (err: any) {
      errored = true;
      cleanup();
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore stop errors after failure
        }
      }
      options.onError?.(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    drawCompositeFrame(elapsedSec);
    updateSvgSnapshot();

    const progress = Math.min(100, Math.round((elapsedMs / totalMs) * 100));
    if (progress !== lastReportedProgress && (now - lastProgressReportTime >= 100 || progress === 100)) {
      lastReportedProgress = progress;
      lastProgressReportTime = now;
      options.onProgress?.(progress, `Rendering frame (${progress}%)...`);
    }

    if (elapsedMs >= totalMs) {
      active = false;
      rafId = 0;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        cleanup();
      }
      return;
    }

    rafId = requestAnimationFrame(renderCompositeLoop);
  };

  recorder.onstart = () => {
    if (!active || cancelled || errored) return;
    startPerf = null;
    rafId = requestAnimationFrame(renderCompositeLoop);
  };

  recorder.start(100);

  return {
    stop: () => {
      if (cancelled || cleanedUp) return;
      cancelled = true;
      cleanup();
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        options.onCancel?.();
      }
    },
  };
}
