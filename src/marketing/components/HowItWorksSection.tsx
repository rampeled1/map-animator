import React from 'react';
import { useWebsiteConfig } from '../content';

export const HowItWorksSection: React.FC = () => {
  const content = useWebsiteConfig();
  return (
    <section id="how-it-works" className="py-20 md:py-28 relative">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Heading */}
        <div className="text-center max-w-3xl mx-auto mb-16">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[rgba(20,184,166,0.12)] border border-[rgba(20,184,166,0.25)] text-[#14B8A6] text-xs font-bold tracking-wide uppercase mb-3">
            Simple 3-Step Process
          </div>
          <h2 className="display-font text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight">
            {content.howItWorks.sectionTitle}
          </h2>
          <p className="mt-4 text-base sm:text-lg text-[var(--color-text-secondary)]">
            {content.howItWorks.subtitle}
          </p>
        </div>

        {/* 3 Step Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {content.howItWorks.steps.map((step, idx) => (
            <div
              key={step.number}
              className="marketing-card p-6 sm:p-8 flex flex-col justify-between group"
            >
              {/* Card Header & Number */}
              <div>
                <div className="flex items-center justify-between mb-4">
                  <span className="mono-font text-2xl font-extrabold text-[var(--color-brand-primary)]">
                    {step.number}
                  </span>
                  <span className="marketing-badge text-[11px]">
                    {step.badgeText}
                  </span>
                </div>

                <h3 className="display-font text-xl font-bold text-white mb-3 group-hover:text-[#14B8A6] transition-colors">
                  {step.title}
                </h3>

                <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed mb-6">
                  {step.description}
                </p>
              </div>

              {/* Step Card Visual Illustration */}
              <div className="rounded-xl bg-[#0B111A] border border-white/5 p-4 overflow-hidden relative aspect-[16/10] flex items-center justify-center">
                {idx === 0 && (
                  /* Step 1 Visual: Route & Stops illustration */
                  <div className="w-full h-full flex flex-col justify-between text-xs">
                    <div className="flex items-center gap-2 p-2 rounded bg-[#182336]/60 border border-white/5">
                      <span className="w-2 h-2 rounded-full bg-[#14B8A6]" />
                      <span className="text-white font-medium truncate">Heydar Aliyev Int'l Airport</span>
                    </div>
                    <div className="flex items-center justify-center py-2">
                      <div className="h-6 w-0.5 border-l-2 border-dashed border-[#F97316]" />
                    </div>
                    <div className="flex items-center gap-2 p-2 rounded bg-[#182336]/60 border border-white/5">
                      <span className="w-2 h-2 rounded-full bg-[#F97316]" />
                      <span className="text-white font-medium truncate">Laza Waterfall</span>
                    </div>
                  </div>
                )}

                {idx === 1 && (
                  /* Step 2 Visual: Transport modes */
                  <div className="w-full h-full flex flex-col items-center justify-center gap-4">
                    <div className="flex items-center justify-center gap-3">
                      {['✈️', '🚗', '🚆', '🚢', '🚶'].map((emoji, i) => (
                        <div
                          key={i}
                          className="w-9 h-9 rounded-lg bg-[#182336] border border-white/10 flex items-center justify-center text-lg hover:scale-110 transition-transform shadow-md"
                        >
                          {emoji}
                        </div>
                      ))}
                    </div>
                    <div className="w-full px-4">
                      <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-[#F97316] via-[#14B8A6] to-[#F97316] w-full animate-pulse" />
                      </div>
                    </div>
                  </div>
                )}

                {idx === 2 && (
                  /* Step 3 Visual: Aspect Ratios */
                  <div className="w-full h-full flex items-end justify-center gap-3 pb-2">
                    {/* 9:16 Vertical */}
                    <div className="w-10 h-18 rounded border-2 border-[#14B8A6] bg-[#14B8A6]/10 flex flex-col items-center justify-center text-[9px] font-mono text-[#14B8A6]">
                      9:16
                    </div>
                    {/* 1:1 Square */}
                    <div className="w-14 h-14 rounded border border-white/20 bg-white/5 flex flex-col items-center justify-center text-[9px] font-mono text-slate-300">
                      1:1
                    </div>
                    {/* 16:9 Landscape */}
                    <div className="w-20 h-12 rounded border border-white/20 bg-white/5 flex flex-col items-center justify-center text-[9px] font-mono text-slate-300">
                      16:9
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
