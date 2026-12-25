import React from 'react';
import { useWebsiteConfig } from '../content';

interface MarketingHeroProps {
  onStartCreating: () => void;
  onWatchDemo: () => void;
}

export const MarketingHero: React.FC<MarketingHeroProps> = ({
  onStartCreating,
  onWatchDemo,
}) => {
  const content = useWebsiteConfig();
  return (
    <section className="relative pt-12 pb-20 md:pt-20 md:pb-28 overflow-hidden">
      {/* Background radial glow */}
      <div className="absolute inset-0 pointer-events-none marketing-ambient-teal" />
      <div className="absolute inset-0 pointer-events-none marketing-ambient-orange" />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10">
        {/* Headline */}
        <h1 className="display-font text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-extrabold tracking-tight text-white max-w-4xl mx-auto leading-[1.12]">
          {content.hero.headlinePrefix}{' '}
          <span className="text-[#14B8A6] block sm:inline">
            {content.hero.headlineHighlight}
          </span>
        </h1>

        {/* Subtitle */}
        <p className="mt-6 text-base sm:text-lg md:text-xl text-[var(--color-text-secondary)] max-w-2xl mx-auto font-normal leading-relaxed">
          {content.hero.subtitle}
        </p>

        {/* Action Buttons */}
        <div className="mt-8 sm:mt-10 flex flex-col sm:flex-row items-center justify-center gap-4 max-w-md mx-auto sm:max-w-none">
          <button
            type="button"
            onClick={onStartCreating}
            className="marketing-btn-primary w-full sm:w-auto px-8 py-3.5 text-base font-bold tracking-wide"
          >
            {content.hero.primaryCta}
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
            {content.hero.secondaryCta}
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

              <div className="flex items-center justify-end">
                <img
                  src="/brand/logos/map-animator-icon.svg"
                  alt="Map Animator by Vuqelio"
                  className="h-7 w-7 sm:h-8 sm:w-8 object-contain rounded-full shadow-sm hover:scale-105 transition-transform"
                />
              </div>
            </div>

            {/* Clean Video Preview / Hero Thumbnail */}
            <div
              role="button"
              tabIndex={0}
              onClick={onWatchDemo}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onWatchDemo();
                }
              }}
              className="relative aspect-[16/9] w-full bg-[#0e1013] overflow-hidden select-none group cursor-pointer block text-left"
              aria-label="Watch demo video"
            >
              {/* Demo poster image */}
              <div
                className="absolute inset-0 w-full h-full bg-cover bg-center transition-transform duration-700 group-hover:scale-[1.02]"
                style={{
                  backgroundImage: `url(${content.hero.demoVideoPoster})`,
                }}
              />

              {/* Subtle ambient overlay */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-black/30 group-hover:via-black/10 transition-colors duration-300" />

              {/* Centered Play Button & "Watch Demo" Label */}
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 z-10 pointer-events-none">
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[var(--color-brand-primary)] text-slate-950 flex items-center justify-center shadow-2xl transition-all duration-300 group-hover:scale-110 group-hover:shadow-[0_0_30px_rgba(20,184,166,0.6)]">
                  <svg className="w-7 h-7 sm:w-9 sm:h-9 ml-1 fill-current" viewBox="0 0 24 24">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </div>
                <span className="text-sm sm:text-base font-bold text-white tracking-wide drop-shadow-md bg-black/50 px-4 py-1.5 rounded-full border border-white/15 group-hover:border-[var(--color-brand-primary)] group-hover:bg-black/70 transition-all">
                  Watch Demo
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
