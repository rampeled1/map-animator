import React from 'react';
import { MARKETING_CONTENT } from '../content';

interface MarketingHeroProps {
  onStartCreating: () => void;
  onWatchDemo: () => void;
}

export const MarketingHero: React.FC<MarketingHeroProps> = ({
  onStartCreating,
  onWatchDemo,
}) => {
  return (
    <section className="relative pt-12 pb-20 md:pt-20 md:pb-28 overflow-hidden">
      {/* Background radial glow */}
      <div className="absolute inset-0 pointer-events-none marketing-ambient-teal" />
      <div className="absolute inset-0 pointer-events-none marketing-ambient-orange" />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10">
        {/* Headline */}
        <h1 className="display-font text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-extrabold tracking-tight text-white max-w-4xl mx-auto leading-[1.12]">
          {MARKETING_CONTENT.hero.headlinePrefix}{' '}
          <span className="text-[#14B8A6] block sm:inline">
            {MARKETING_CONTENT.hero.headlineHighlight}
          </span>
        </h1>

        {/* Subtitle */}
        <p className="mt-6 text-base sm:text-lg md:text-xl text-[var(--color-text-secondary)] max-w-2xl mx-auto font-normal leading-relaxed">
          {MARKETING_CONTENT.hero.subtitle}
        </p>

        {/* Action Buttons */}
        <div className="mt-8 sm:mt-10 flex flex-col sm:flex-row items-center justify-center gap-4 max-w-md mx-auto sm:max-w-none">
          <button
            type="button"
            onClick={onStartCreating}
            className="marketing-btn-primary w-full sm:w-auto px-8 py-3.5 text-base font-bold tracking-wide"
          >
            {MARKETING_CONTENT.hero.primaryCta}
            <svg className="w-4 h-4 ml-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
          </button>

          <button
            type="button"
            onClick={onWatchDemo}
            className="marketing-btn-secondary w-full sm:w-auto px-7 py-3.5 text-base font-semibold"
          >
            <svg className="w-5 h-5 text-[var(--color-brand-primary)] mr-1" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
            {MARKETING_CONTENT.hero.secondaryCta}
          </button>
        </div>

        {/* Application Showcase Window Frame */}
        <div className="mt-14 sm:mt-18 max-w-5xl mx-auto">
          <div className="marketing-window-frame shadow-2xl transition-all duration-300 hover:border-[rgba(20,184,166,0.25)]">
            {/* Titlebar */}
            <div className="marketing-window-titlebar flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="marketing-window-dot close" />
                <span className="marketing-window-dot minimize" />
                <span className="marketing-window-dot maximize" />
              </div>

              <div className="hidden sm:flex items-center gap-2 px-4 py-1 rounded-md bg-[#0B111A]/80 border border-white/5 text-xs text-[var(--color-text-muted)] font-mono max-w-xs truncate">
                <svg className="w-3.5 h-3.5 text-[var(--color-text-muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                <span>mapanimator.app/workspace</span>
              </div>

              <div className="w-12 text-right">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--color-brand-primary)] bg-[rgba(20,184,166,0.15)] px-2 py-0.5 rounded">
                  1080p
                </span>
              </div>
            </div>

            {/* Application Workspace Simulation / High-Res Preview */}
            <div className="relative aspect-[16/9] w-full bg-[#0e1013] overflow-hidden select-none group">
              {/* Top editor stage pill bar */}
              <div className="absolute top-0 left-0 right-0 h-11 bg-[#16191ef2] backdrop-blur-md border-b border-[#2a2f38] px-4 flex items-center justify-between z-20">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-white tracking-tight flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[var(--color-brand-primary)]" />
                    Map Animator
                  </span>
                  <div className="hidden lg:flex items-center gap-1.5 ml-4">
                    {['1 Route', '2 Map', '3 Line', '4 Title', '5 Photos', '6 Info', '7 Video'].map((step, idx) => (
                      <span
                        key={step}
                        className={`text-[11px] px-2.5 py-0.5 rounded-full font-medium ${
                          idx === 0
                            ? 'bg-[var(--color-brand-primary)] text-slate-900 font-bold'
                            : 'bg-white/5 text-slate-400'
                        }`}
                      >
                        {step}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded font-mono border border-slate-700">
                    16:9 Landscape
                  </span>
                </div>
              </div>

              {/* Side drawer simulation (Journey stops) */}
              <div className="hidden sm:block absolute top-11 bottom-14 left-0 w-64 md:w-72 bg-[#16191ef0] backdrop-blur-md border-r border-[#2a2f38] p-4 text-left z-10">
                <div className="text-xs font-bold text-slate-200 uppercase tracking-wider mb-3">Journey</div>
                <div className="space-y-3">
                  <div className="bg-[#111927] p-2.5 rounded-lg border border-white/5">
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-brand-primary)] font-semibold mb-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-brand-primary)]" />
                      Starting point
                    </div>
                    <div className="text-xs font-medium text-white truncate">Heydar Aliyev Airport (GYD)</div>
                  </div>

                  <div className="bg-[#111927] p-2.5 rounded-lg border border-white/5">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#F97316] font-semibold mb-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#F97316]" />
                      Destination
                    </div>
                    <div className="text-xs font-medium text-white truncate">Laza Waterfall</div>
                  </div>

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={onStartCreating}
                      className="w-full py-2 bg-[var(--color-brand-primary)] text-slate-900 rounded-lg text-xs font-bold hover:brightness-110 transition-all text-center block"
                    >
                      Calculate Route
                    </button>
                  </div>
                </div>
              </div>

              {/* Interactive 3D Terrain & Route Map Viewport */}
              <div
                className="absolute inset-0 cursor-pointer"
                onClick={onStartCreating}
                title="Click to launch Map Animator workspace"
              >
                {/* Genuine visual terrain background with route */}
                <div
                  className="w-full h-full bg-cover bg-center transition-transform duration-700 group-hover:scale-[1.02]"
                  style={{
                    backgroundImage: `url(${MARKETING_CONTENT.hero.demoVideoPoster})`,
                  }}
                />

                {/* Animated Route Glow SVG Overlay */}
                <svg
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  viewBox="0 0 1000 562"
                  preserveAspectRatio="xMidYMid slice"
                >
                  <defs>
                    <filter id="routeGlow" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="3" result="blur" />
                      <feComposite in="SourceGraphic" in2="blur" operator="over" />
                    </filter>
                  </defs>

                  {/* Route path curve */}
                  <path
                    d="M 280 380 Q 420 340 540 280 T 820 180"
                    fill="none"
                    stroke="#F97316"
                    strokeWidth="6"
                    strokeLinecap="round"
                    filter="url(#routeGlow)"
                    className="opacity-95"
                  />

                  {/* Moving 3D Car Marker Indicator */}
                  <circle cx="540" cy="280" r="7" fill="#F8FAFC" stroke="#F97316" strokeWidth="3">
                    <animate attributeName="r" values="6;8;6" dur="2s" repeatCount="indefinite" />
                  </circle>
                </svg>

                {/* Stop Label 1 (Baku Airport) */}
                <div className="absolute top-[32%] right-[14%] sm:right-[18%] bg-[#111927]/95 border border-white/20 text-white rounded-lg shadow-xl px-2.5 py-1.5 text-left pointer-events-none">
                  <div className="text-[10px] sm:text-xs font-bold text-white leading-tight">Heydar Aliyev Int'l</div>
                  <div className="text-[9px] sm:text-[10px] text-slate-400">Airport (GYD)</div>
                </div>

                {/* Stop Label 2 (Laza Waterfall) */}
                <div className="absolute bottom-[28%] left-[32%] sm:left-[36%] bg-[#111927]/95 border border-white/20 text-white rounded-lg shadow-xl px-2.5 py-1.5 text-left pointer-events-none">
                  <div className="text-[10px] sm:text-xs font-bold text-white leading-tight">Laza Waterfall</div>
                  <div className="text-[9px] sm:text-[10px] text-[#14B8A6] font-semibold">Destination</div>
                </div>
              </div>

              {/* Bottom Video Playback Timeline simulation */}
              <div className="absolute bottom-0 left-0 right-0 h-14 bg-[#111927f5] backdrop-blur-md border-t border-[#2a2f38] px-4 flex items-center justify-between z-20">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={onWatchDemo}
                    className="w-8 h-8 rounded-full bg-[#F97316] text-white flex items-center justify-center hover:scale-105 transition-transform"
                    aria-label="Play demo"
                  >
                    <svg className="w-4 h-4 ml-0.5 fill-current" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </button>
                  <span className="text-[11px] font-mono text-slate-400">0:14 / 0:40</span>
                </div>

                {/* Scrubber bar */}
                <div className="flex-1 mx-4 sm:mx-8 relative">
                  <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-[#F97316] to-[#14B8A6] w-[35%] rounded-full" />
                  </div>
                </div>

                <div className="hidden sm:flex items-center gap-2 text-[10px] text-slate-400 font-mono">
                  <span>30 FPS</span>
                  <span className="w-1 h-1 rounded-full bg-slate-600" />
                  <span>1080p</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
