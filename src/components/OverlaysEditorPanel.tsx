import React, { useEffect, useState } from 'react';
import { OverlayConfig } from '../types';
import { Gauge, Mountain, Compass, Navigation } from 'lucide-react';
import {
  TITLE_COLOR_PALETTE,
  TITLE_MIN_SCALE,
  TITLE_MAX_SCALE,
  INFO_CARD_MIN_SCALE,
  INFO_CARD_MAX_SCALE,
  scaleToSliderPos,
  sliderPosToScale,
  clampOverlayOpacity,
  clampOverlayScale,
  resolveTitleColor,
  resolveTitleFontSpec,
} from '../utils/overlayVisuals';
import {
  getEnabledTitleFontOptions,
  loadTitleFontsConfig,
  subscribeTitleFontsConfig,
  ensureTitleFontOptionLoaded,
  type TitleFontOption,
} from '../utils/titleFonts';

interface OverlaysEditorPanelProps {
  overlays: OverlayConfig;
  mode?: 'title' | 'info';
  onUpdateOverlays: (overlays: OverlayConfig) => void;
  onNext?: () => void;
}

export const OverlaysEditorPanel: React.FC<OverlaysEditorPanelProps> = React.memo(({
  overlays,
  mode = 'info',
  onUpdateOverlays,
  onNext,
}) => {
  const [enabledFonts, setEnabledFonts] = useState<TitleFontOption[]>(() =>
    getEnabledTitleFontOptions()
  );

  useEffect(() => {
    const unsubscribe = subscribeTitleFontsConfig((cfg) => {
      setEnabledFonts(getEnabledTitleFontOptions(cfg));
    });
    void loadTitleFontsConfig();
    return unsubscribe;
  }, []);

  if (mode === 'title') {
    const savedFontId = overlays.titleFont || 'jakarta';
    const isSavedFontInEnabledList = enabledFonts.some((f) => f.id === savedFontId);
    const savedFontSpec = !isSavedFontInEnabledList
      ? resolveTitleFontSpec(savedFontId)
      : null;
    return (
      <aside className="panel w-85 h-full overflow-y-auto p-5 flex flex-col space-y-5 text-xs bg-[#0f172a] border-r border-slate-800 text-slate-100">
        <div>
          <span className="text-[11px] font-bold tracking-wider text-teal-400 uppercase">
            STEP 4 · TITLE
          </span>
          <h2 className="text-2xl font-extrabold text-slate-100 mt-1 mb-1 tracking-tight">
            What is the video called?
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Add a title and subtitle that appear at the top of your travel video.
          </p>
        </div>

        <div className="space-y-4 bg-[#1e293b]/80 p-4 rounded-xl border border-slate-700/80">
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-teal-400 uppercase tracking-wider block">
              VIDEO TITLE
            </label>
            <input
              type="text"
              value={overlays.title || ''}
              onChange={(e) => onUpdateOverlays({ ...overlays, title: e.target.value })}
              placeholder="e.g. Summer Roadtrip to Laza"
              className="w-full px-3 py-2.5 rounded-lg bg-[#0f172a] border border-slate-700 focus:border-teal-400 focus:outline-none text-sm font-semibold text-slate-100 placeholder-slate-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-teal-400 uppercase tracking-wider block">
              SUBTITLE (OPTIONAL)
            </label>
            <input
              type="text"
              value={overlays.subtitle || ''}
              onChange={(e) => onUpdateOverlays({ ...overlays, subtitle: e.target.value })}
              placeholder="e.g. August 2026 · 210 km"
              className="w-full px-3 py-2 rounded-lg bg-[#0f172a] border border-slate-700 focus:border-teal-400 focus:outline-none text-xs text-slate-200 placeholder-slate-500"
            />
          </div>
        </div>

        {/* Title Size Slider (60% to 2000%) */}
        <div className="space-y-2 bg-[#1e293b]/80 p-4 rounded-xl border border-slate-700/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase">
              TITLE SIZE
            </span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={Math.round(TITLE_MIN_SCALE * 100)}
                max={Math.round(TITLE_MAX_SCALE * 100)}
                step={5}
                aria-label="Title size percentage"
                value={Math.round(clampOverlayScale(overlays.titleScale, TITLE_MIN_SCALE, TITLE_MAX_SCALE, 1.0) * 100)}
                onChange={(e) => {
                  const pct = parseFloat(e.target.value);
                  if (!Number.isFinite(pct)) return;
                  onUpdateOverlays({
                    ...overlays,
                    titleScale: clampOverlayScale(pct / 100, TITLE_MIN_SCALE, TITLE_MAX_SCALE, 1.0),
                  });
                }}
                className="w-16 px-1.5 py-0.5 rounded bg-[#0f172a] border border-slate-700 font-mono text-xs text-teal-400 text-right focus:border-teal-400 focus:outline-none"
              />
              <span className="font-mono text-xs text-slate-400">%</span>
            </div>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.005"
            aria-label="Title size"
            value={scaleToSliderPos(
              clampOverlayScale(overlays.titleScale, TITLE_MIN_SCALE, TITLE_MAX_SCALE, 1.0),
              TITLE_MIN_SCALE,
              2.0,
              TITLE_MAX_SCALE
            )}
            onChange={(e) =>
              onUpdateOverlays({
                ...overlays,
                titleScale: sliderPosToScale(
                  parseFloat(e.target.value),
                  TITLE_MIN_SCALE,
                  2.0,
                  TITLE_MAX_SCALE
                ),
              })
            }
            className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
          />
          <div className="flex justify-between text-[10px] text-slate-500">
            <span>60%</span>
            <span>200%</span>
            <span>2000%</span>
          </div>
        </div>

        {/* Title Font Picker (Runtime Configurable Video Fonts) */}
        <div className="space-y-2">
          <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
            TITLE FONT
          </span>
          <div className="grid grid-cols-2 gap-2">
            {enabledFonts.map((fontOpt) => {
              const active = savedFontId === fontOpt.id;
              return (
                <button
                  key={fontOpt.id}
                  type="button"
                  onClick={() => {
                    void ensureTitleFontOptionLoaded(fontOpt.id);
                    onUpdateOverlays({ ...overlays, titleFont: fontOpt.id });
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-teal-500/15 border-teal-500 ring-1 ring-teal-500'
                      : 'bg-[#1e293b] border-slate-700 hover:border-teal-400'
                  }`}
                >
                  <strong
                    className={`text-sm block truncate ${
                      active ? 'text-teal-400' : 'text-slate-100'
                    }`}
                    style={{ fontFamily: fontOpt.fontFamily, fontWeight: fontOpt.weight }}
                  >
                    {fontOpt.label}
                  </strong>
                  <span className="text-[10px] text-slate-400 truncate block">
                    {fontOpt.sample}
                  </span>
                </button>
              );
            })}
          </div>
          {!isSavedFontInEnabledList && savedFontSpec && (
            <p className="text-[10px] text-slate-400">
              Saved font <span className="text-slate-200 font-semibold">{savedFontSpec.label}</span> is preserved for this project.
            </p>
          )}
        </div>

        {/* Title Text Color Palette */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase">
              TEXT COLOR
            </span>
            <span className="font-mono text-[10px] text-slate-400 uppercase">
              {resolveTitleColor(overlays.titleColor)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {TITLE_COLOR_PALETTE.map((swatch) => {
              const currentHex = resolveTitleColor(overlays.titleColor).toUpperCase();
              const active = currentHex === swatch.hex.toUpperCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={swatch.label}
                  aria-label={`Title color ${swatch.label}`}
                  onClick={() => onUpdateOverlays({ ...overlays, titleColor: swatch.hex })}
                  className={`w-7 h-7 rounded-full border transition-all cursor-pointer ${
                    active
                      ? 'ring-2 ring-teal-400 ring-offset-2 ring-offset-[#0f172a] scale-110 border-white'
                      : 'border-white/25 hover:scale-105'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              );
            })}
            <label
              title="Custom color"
              className="w-7 h-7 rounded-full border border-dashed border-slate-500 hover:border-teal-400 flex items-center justify-center cursor-pointer overflow-hidden bg-[#1e293b]"
            >
              <input
                type="color"
                aria-label="Custom title color"
                value={resolveTitleColor(overlays.titleColor)}
                onChange={(e) => onUpdateOverlays({ ...overlays, titleColor: e.target.value })}
                className="opacity-0 w-0 h-0 absolute"
              />
              <span className="text-[10px] font-bold text-slate-300">+</span>
            </label>
          </div>
        </div>

        {/* Visual Card Style Picker */}
        <div className="space-y-2.5">
          <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
            CARD LOOK & STYLE
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'dark', label: 'Dark Glass', desc: 'Sleek dark badge' },
                { id: 'light', label: 'Crisp Light', desc: 'Bright white card' },
                { id: 'bold', label: 'Bold Sport', desc: 'High-contrast punchy' },
                { id: 'vintage', label: 'Vintage Paper', desc: 'Warm journal look' },
              ] as const
            ).map((style) => {
              const active = overlays.theme === style.id;
              return (
                <button
                  key={style.id}
                  type="button"
                  onClick={() => onUpdateOverlays({ ...overlays, theme: style.id })}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-teal-500/15 border-teal-500 ring-2 ring-teal-500'
                      : 'bg-[#1e293b] border-slate-700 hover:border-teal-400'
                  }`}
                >
                  <strong
                    className={`text-xs block ${
                      active ? 'text-teal-400' : 'text-slate-200'
                    }`}
                  >
                    {style.label}
                  </strong>
                  <span className="text-[10px] text-slate-400">{style.desc}</span>
                </button>
              );
            })}
          </div>
        </div>

        {onNext && (
          <div className="pt-4 mt-auto border-t border-slate-800 flex justify-end">
            <button
              type="button"
              onClick={onNext}
              className="px-6 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-sm shadow-lg shadow-teal-500/20 transition-all flex items-center space-x-2 cursor-pointer"
            >
              <span>Next: Photos</span>
              <span>→</span>
            </button>
          </div>
        )}
      </aside>
    );
  }

  // Step 7: Info ("What information should appear?")
  const infoCards = [
    {
      key: 'showDistance' as const,
      label: 'Distance',
      desc: 'Shows how far we travelled',
      icon: <Navigation className="w-4 h-4 text-teal-400" />,
      checked: overlays.showDistance,
    },
    {
      key: 'showSpeed' as const,
      label: 'Speed',
      desc: 'Shows how fast we are moving',
      icon: <Gauge className="w-4 h-4 text-teal-400" />,
      checked: overlays.showSpeed,
    },
    {
      key: 'showAltitude' as const,
      label: 'Height / Altitude',
      desc: 'Shows mountain elevation',
      icon: <Mountain className="w-4 h-4 text-teal-400" />,
      checked: overlays.showAltitude,
    },
    {
      key: 'showCompass' as const,
      label: 'Compass',
      desc: 'Shows which way is North',
      icon: <Compass className="w-4 h-4 text-teal-400" />,
      checked: overlays.showCompass,
    },
  ];

  return (
    <aside className="panel w-85 h-full overflow-y-auto p-5 flex flex-col space-y-5 text-xs bg-[#0f172a] border-r border-slate-800 text-slate-100">
      <div>
        <span className="text-[11px] font-bold tracking-wider text-teal-400 uppercase">
          STEP 6 · INFO
        </span>
        <h2 className="text-2xl font-extrabold text-slate-100 mt-1 mb-1 tracking-tight">
          What information should appear?
        </h2>
        <p className="text-xs text-slate-400 leading-relaxed">
          Tap the counters you want to show on screen during the journey.
        </p>
      </div>

      {/* Visual Toggle Cards */}
      <div className="space-y-2">
        {infoCards.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() =>
              onUpdateOverlays({ ...overlays, [item.key]: !item.checked })
            }
            className={`w-full p-3 rounded-xl border flex items-center justify-between transition-all cursor-pointer ${
              item.checked
                ? 'bg-teal-500/15 border-teal-500 ring-1 ring-teal-500'
                : 'bg-[#1e293b] border-slate-700 hover:border-teal-400'
            }`}
          >
            <div className="flex items-center space-x-3 text-left">
              <div className="p-2 rounded-lg bg-[#0f172a]">{item.icon}</div>
              <div>
                <strong className="text-xs text-slate-100 block">{item.label}</strong>
                <span className="text-[10px] text-slate-400">{item.desc}</span>
              </div>
            </div>
            <div
              className={`w-5 h-5 rounded-md flex items-center justify-center border text-xs font-bold ${
                item.checked
                  ? 'bg-teal-500 border-teal-500 text-slate-950'
                  : 'border-slate-600 bg-slate-800 text-transparent'
              }`}
            >
              ✓
            </div>
          </button>
        ))}
      </div>

      {/* Info Card Appearance (Independent Transparency & Size) */}
      <div className="space-y-3 bg-[#1e293b]/80 p-3.5 rounded-xl border border-slate-700/80">
        <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
          INFO CARD APPEARANCE
        </span>

        <div className="space-y-1">
          <div className="flex justify-between text-slate-300">
            <span>Transparency</span>
            <span className="font-mono text-teal-400">
              {Math.round(clampOverlayOpacity(overlays.infoCardOpacity, 1.0) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min="0.1"
            max="1.0"
            step="0.05"
            aria-label="Info card transparency"
            value={clampOverlayOpacity(overlays.infoCardOpacity, 1.0)}
            onChange={(e) =>
              onUpdateOverlays({ ...overlays, infoCardOpacity: parseFloat(e.target.value) })
            }
            className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between items-center text-slate-300">
            <span>Size</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={Math.round(INFO_CARD_MIN_SCALE * 100)}
                max={Math.round(INFO_CARD_MAX_SCALE * 100)}
                step={5}
                aria-label="Info card size percentage"
                value={Math.round(
                  clampOverlayScale(overlays.infoCardScale, INFO_CARD_MIN_SCALE, INFO_CARD_MAX_SCALE, 1.0) * 100
                )}
                onChange={(e) => {
                  const pct = parseFloat(e.target.value);
                  if (!Number.isFinite(pct)) return;
                  onUpdateOverlays({
                    ...overlays,
                    infoCardScale: clampOverlayScale(pct / 100, INFO_CARD_MIN_SCALE, INFO_CARD_MAX_SCALE, 1.0),
                  });
                }}
                className="w-16 px-1.5 py-0.5 rounded bg-[#0f172a] border border-slate-700 font-mono text-xs text-teal-400 text-right focus:border-teal-400 focus:outline-none"
              />
              <span className="font-mono text-xs text-slate-400">%</span>
            </div>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.005"
            aria-label="Info card size"
            value={scaleToSliderPos(
              clampOverlayScale(overlays.infoCardScale, INFO_CARD_MIN_SCALE, INFO_CARD_MAX_SCALE, 1.0),
              INFO_CARD_MIN_SCALE,
              1.6,
              INFO_CARD_MAX_SCALE
            )}
            onChange={(e) =>
              onUpdateOverlays({
                ...overlays,
                infoCardScale: sliderPosToScale(
                  parseFloat(e.target.value),
                  INFO_CARD_MIN_SCALE,
                  1.6,
                  INFO_CARD_MAX_SCALE
                ),
              })
            }
            className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
          />
          <div className="flex justify-between text-[10px] text-slate-500">
            <span>60%</span>
            <span>160%</span>
            <span>1600%</span>
          </div>
        </div>
      </div>

      {/* Stop Labels Appearance (Independent Transparency & Size) */}
      <div className="space-y-3 bg-[#1e293b]/80 p-3.5 rounded-xl border border-slate-700/80">
        <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
          STOP LABELS APPEARANCE
        </span>

        <div className="space-y-1">
          <div className="flex justify-between text-slate-300">
            <span>Transparency</span>
            <span className="font-mono text-teal-400">
              {Math.round(clampOverlayOpacity(overlays.stopLabelOpacity, 1.0) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min="0.1"
            max="1.0"
            step="0.05"
            aria-label="Stop labels transparency"
            value={clampOverlayOpacity(overlays.stopLabelOpacity, 1.0)}
            onChange={(e) =>
              onUpdateOverlays({ ...overlays, stopLabelOpacity: parseFloat(e.target.value) })
            }
            className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
          />
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-slate-300">
            <span>Size</span>
            <span className="font-mono text-teal-400">
              {Math.round(clampOverlayScale(overlays.stopLabelScale, 0.6, 1.6, 1.0) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min="0.6"
            max="1.6"
            step="0.05"
            aria-label="Stop labels size"
            value={clampOverlayScale(overlays.stopLabelScale, 0.6, 1.6, 1.0)}
            onChange={(e) =>
              onUpdateOverlays({ ...overlays, stopLabelScale: parseFloat(e.target.value) })
            }
            className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
          />
        </div>
      </div>

      {/* Units */}
      <div className="space-y-2">
        <span className="text-[11px] font-bold text-teal-400 tracking-wider uppercase block">
          UNITS ?
        </span>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onUpdateOverlays({ ...overlays, unit: 'metric' })}
            className={`p-2.5 rounded-xl border text-center font-semibold transition-all cursor-pointer ${
              overlays.unit === 'metric'
                ? 'bg-teal-500/15 border-teal-500 text-teal-400'
                : 'bg-[#1e293b] border-slate-700 text-slate-300'
            }`}
          >
            Kilometers (km)
          </button>
          <button
            type="button"
            onClick={() => onUpdateOverlays({ ...overlays, unit: 'imperial' })}
            className={`p-2.5 rounded-xl border text-center font-semibold transition-all cursor-pointer ${
              overlays.unit === 'imperial'
                ? 'bg-teal-500/15 border-teal-500 text-teal-400'
                : 'bg-[#1e293b] border-slate-700 text-slate-300'
            }`}
          >
            Miles (mi)
          </button>
        </div>
      </div>

      {onNext && (
        <div className="pt-4 mt-auto border-t border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onNext}
            className="px-6 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-sm shadow-lg shadow-teal-500/20 transition-all flex items-center space-x-2 cursor-pointer"
          >
            <span>Next: Video</span>
            <span>→</span>
          </button>
        </div>
      )}
    </aside>
  );
});
