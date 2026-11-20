import React, { useState, useEffect } from 'react';
import { formatDurationDisplay } from '../utils/routeTiming';
import { useAppConfig, clampCustomDuration } from '../config/appConfig';
import {
  FLY_ALONG_MIN_ZOOM,
  FLY_ALONG_MAX_ZOOM,
  clampFlyAlongZoom,
} from '../utils/cameraPresetMapper';
import type {
  CameraBlock,
  CameraMode,
  CameraModePreset,
  AspectRatioOption,
  DurationPreset,
} from '../types';

interface CameraEditorPanelProps {
  // Simplified Presets
  cameraPreset?: CameraModePreset;
  onSetCameraPreset: (preset: CameraModePreset) => void;

  // Aspect Ratio & Duration
  aspectRatio: AspectRatioOption;
  onSetAspectRatio: (aspect: AspectRatioOption) => void;
  durationPreset?: DurationPreset;
  duration: number;
  onSetDuration: (duration: number, preset?: DurationPreset) => void;

  // Advanced Camera Controls
  cameraMode: CameraMode;
  onSetCameraMode: (mode: CameraMode) => void;
  followOrient: 'north' | 'heading';
  onSetFollowOrient: (orient: 'north' | 'heading') => void;
  rotateOffset?: number;
  onSetRotateOffset?: (deg: number) => void;
  followZoom: number;
  onSetFollowZoom: (zoom: number) => void;
  wholeTourZoomOffset?: number;
  onSetWholeTourZoomOffset?: (offset: number) => void;
  tilt: number;
  onSetTilt: (tilt: number) => void;
  distanceKm?: number;
  onSetDistanceKm?: (km: number) => void;
  heightKm?: number;
  onSetHeightKm?: (km: number) => void;
  orbitDirection?: 'clockwise' | 'anticlockwise';
  onSetOrbitDirection?: (dir: 'clockwise' | 'anticlockwise') => void;
  smoothness?: number;
  onSetSmoothness?: (s: number) => void;

  // Keyframe Block & Navigation
  currentTime?: number;
  activeCameraBlock?: CameraBlock | null;
  onNext?: () => void;
}

const DURATION_PRESET_META: Record<number, { title: string; subtitle: string; testId?: string }> = {
  20: { title: 'Short', subtitle: 'Fast overview', testId: 'duration-preset-short' },
  40: { title: 'Normal (Recommended)', subtitle: 'Standard pace', testId: 'duration-preset-normal' },
  60: { title: 'Long', subtitle: 'Cinematic detailed', testId: 'duration-preset-long' },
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

export const CameraEditorPanel: React.FC<CameraEditorPanelProps> = React.memo(({
  cameraPreset = 'whole_tour',
  onSetCameraPreset,
  aspectRatio = '16:9',
  onSetAspectRatio,
  durationPreset = 40,
  duration = 40,
  onSetDuration,
  cameraMode: _cameraMode,
  onSetCameraMode: _onSetCameraMode,
  followOrient: _followOrient,
  onSetFollowOrient: _onSetFollowOrient,
  rotateOffset: _rotateOffset = 0,
  onSetRotateOffset: _onSetRotateOffset,
  followZoom,
  onSetFollowZoom,
  wholeTourZoomOffset = 0,
  onSetWholeTourZoomOffset,
  tilt,
  onSetTilt,
  distanceKm: _distanceKm = 2.3,
  onSetDistanceKm: _onSetDistanceKm,
  heightKm: _heightKm = 2.9,
  onSetHeightKm: _onSetHeightKm,
  orbitDirection: _orbitDirection = 'clockwise',
  onSetOrbitDirection: _onSetOrbitDirection,
  smoothness = 0.5,
  onSetSmoothness,
  onNext,
}) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const appConfig = useAppConfig();
  const presets = appConfig?.editorOptions?.durationPresetsSec || [20, 40, 60];
  const minDurationSec = appConfig?.limits?.duration?.minSec ?? 5;
  const maxDurationSec = appConfig?.limits?.duration?.maxSec ?? 300;
  const availableAspects = Array.from(new Set([
    ...(appConfig?.editorOptions?.aspectRatios || ['16:9', '9:16', '1:1']),
    ...(aspectRatio ? [aspectRatio] : []),
  ]));

  const [customDurationInput, setCustomDurationInput] = useState<number>(() =>
    clampCustomDuration(duration, minDurationSec, maxDurationSec)
  );

  useEffect(() => {
    setCustomDurationInput(clampCustomDuration(duration, minDurationSec, maxDurationSec));
  }, [duration, minDurationSec, maxDurationSec]);

  return (
    <aside className="panel w-85 h-full overflow-y-auto p-5 flex flex-col space-y-5 text-xs bg-[#0f172a] border-r border-slate-800 text-slate-100 font-sans">
      {/* 1. Header */}
      <div>
        <span className="text-[11px] font-bold tracking-wider text-teal-400 uppercase">
          STEP 2 · CAMERA
        </span>
        <h2 className="text-2xl font-extrabold text-slate-100 mt-1 mb-1 tracking-tight">
          How does the camera fly?
        </h2>
        <p className="text-xs text-slate-400 leading-relaxed">
          How the camera flies, how high, which format and how long the video is.
        </p>
      </div>

      {/* 2. Camera Preset Selector */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase">
            CAMERA ?
          </span>
          <span className="text-[11px] font-mono text-slate-500 capitalize">
            {cameraPreset.replace(/_/g, ' ')}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {/* Preset A: Fly Along */}
          <button
            type="button"
            onClick={() => {
              onSetCameraPreset('fly_along');
            }}
            className={`flex flex-col items-center justify-center p-3.5 rounded-xl border text-center transition-all duration-200 cursor-pointer ${
              cameraPreset === 'fly_along'
                ? 'bg-teal-500/10 border-teal-500 ring-2 ring-teal-500'
                : 'bg-[#1e293b] border-slate-700 hover:border-teal-400'
            }`}
          >
            {/* SVG Thumbnail: Forward perspective curve */}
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

          {/* Preset B: Whole Tour */}
          <button
            type="button"
            onClick={() => {
              onSetCameraPreset('whole_tour');
            }}
            className={`flex flex-col items-center justify-center p-3.5 rounded-xl border text-center transition-all duration-200 cursor-pointer ${
              cameraPreset === 'whole_tour'
                ? 'bg-teal-500/10 border-teal-500 ring-2 ring-teal-500'
                : 'bg-[#1e293b] border-slate-700 hover:border-teal-400'
            }`}
          >
            {/* SVG Thumbnail: Wide map bounds frame */}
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

        {/* Direct Zoom Slider under both Whole Route and Fly Along */}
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
                onChange={(e) => onSetFollowZoom(clampFlyAlongZoom(parseFloat(e.target.value)))}
                className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>Wide</span>
                <span>Close</span>
              </div>
            </>
          )}
        </div>

        {/* ▾ Advanced Controls Disclosure */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setAdvancedOpen(!advancedOpen)}
            className="flex items-center space-x-1.5 text-xs font-semibold text-slate-400 hover:text-teal-400 transition-colors"
          >
            <span>{advancedOpen ? '▾' : '▸'} Advanced camera settings</span>
          </button>

          {advancedOpen && (
            <div className="mt-3 p-3.5 bg-[#1e293b]/70 border border-slate-700 rounded-xl space-y-3.5 text-xs">
              {cameraPreset === 'whole_tour' ? (
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center text-slate-300">
                    <span>Framing Bounds</span>
                    <span className="font-mono text-teal-400 bg-teal-500/10 px-2 py-0.5 rounded text-[10px]">
                      Protected (No Crop)
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Whole Route computes the safe bounding box so all stops and route segments stay visible inside the video frame.
                  </p>
                </div>
              ) : (
                <>
                  {/* Pitch / Tilt Slider */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-slate-300">
                      <span>Pitch (Tilt)</span>
                      <span className="font-mono text-teal-400">{tilt}°</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="80"
                      step="1"
                      value={tilt}
                      onChange={(e) => onSetTilt(parseInt(e.target.value, 10))}
                      className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>Flat (0°)</span>
                      <span>High Flyover (80°)</span>
                    </div>
                  </div>

                  {/* Smoothness Slider (Fly Along) */}
                  {cameraPreset === 'fly_along' && onSetSmoothness && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-slate-300">
                        <span>Turn Smoothness</span>
                        <span className="font-mono text-teal-400">{(smoothness * 100).toFixed(0)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={smoothness}
                        onChange={(e) => onSetSmoothness(parseFloat(e.target.value))}
                        className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
                      />
                    </div>
                  )}
                </>
              )}


            </div>
          )}
        </div>
      </div>

      {/* 3. Video Format Selector */}
      <div className="space-y-3">
        <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase">
          FORMAT ?
        </span>
        <div className="grid grid-cols-3 gap-2.5">
          {availableAspects.map((ratio) => {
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
                onClick={() => onSetAspectRatio(ratio as any)}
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

      {/* 4. Animation Duration */}
      <div className="space-y-3">
        <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase">
          LENGTH ?
        </span>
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
                onClick={() => onSetDuration(presetSec, presetSec)}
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
            onClick={() => onSetDuration(customDurationInput, 'custom')}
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
                  min={minDurationSec}
                  max={maxDurationSec}
                  value={customDurationInput}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    const val = clampCustomDuration(
                      Number.isFinite(parsed) ? parsed : minDurationSec,
                      minDurationSec,
                      maxDurationSec
                    );
                    setCustomDurationInput(val);
                    onSetDuration(val, 'custom');
                  }}
                  className="w-16 bg-slate-800 border border-slate-600 rounded px-2 py-0.5 text-center text-teal-400 font-bold"
                />
                <span>sec</span>
              </div>
            </div>
            <input
              type="range"
              min={minDurationSec}
              max={maxDurationSec}
              step="1"
              value={customDurationInput}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                if (Number.isFinite(val)) {
                  const clamped = clampCustomDuration(val, minDurationSec, maxDurationSec);
                  setCustomDurationInput(clamped);
                  onSetDuration(clamped, 'custom');
                }
              }}
              className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
            />
            <div className="flex justify-between text-[10px] text-slate-500">
              <span>{minDurationSec}s</span>
              <span>{Math.round((minDurationSec + maxDurationSec) / 2)}s</span>
              <span>{maxDurationSec}s ({Math.round(maxDurationSec / 60)} min)</span>
            </div>
          </div>
        )}
      </div>

      {/* 5. Footer: Next: Map → */}
      <div className="pt-6 mt-auto border-t border-slate-800 flex justify-end">
        <button
          type="button"
          onClick={onNext}
          className="px-6 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-sm shadow-lg shadow-teal-500/20 transition-all flex items-center space-x-2 cursor-pointer"
        >
          <span>Next: Map</span>
          <span>→</span>
        </button>
      </div>
    </aside>
  );
});
