import React, { useState } from 'react';
import { MARKETING_CONTENT } from '../content';

export const ShowcaseSection: React.FC = () => {
  const [selectedRatio, setSelectedRatio] = useState<'16:9' | '9:16' | '1:1'>('16:9');

  return (
    <section id="showcase" className="py-20 md:py-28 relative">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Heading */}
        <div className="text-center max-w-3xl mx-auto mb-16">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[rgba(20,184,166,0.12)] border border-[rgba(20,184,166,0.25)] text-[#14B8A6] text-xs font-bold tracking-wide uppercase mb-3">
            Video Quality
          </div>
          <h2 className="display-font text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight">
            {MARKETING_CONTENT.showcase.sectionTitle}
          </h2>
          <p className="mt-4 text-base sm:text-lg text-[var(--color-text-secondary)]">
            {MARKETING_CONTENT.showcase.subtitle}
          </p>
        </div>

        {/* Video Showcase Card */}
        <div className="max-w-4xl mx-auto marketing-window-frame shadow-2xl mb-12">
          <div className="marketing-window-titlebar flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="marketing-window-dot close" />
              <span className="marketing-window-dot minimize" />
              <span className="marketing-window-dot maximize" />
            </div>
            <div className="text-xs font-mono text-[var(--color-text-muted)]">
              demo_flight_and_drive_1080p.mp4
            </div>
            <div className="text-[10px] font-mono text-[#14B8A6] bg-[#14B8A6]/10 px-2 py-0.5 rounded">
              Full HD 1080p
            </div>
          </div>

          <div className="relative aspect-video w-full bg-black overflow-hidden">
            <video
              className="w-full h-full object-cover"
              src={MARKETING_CONTENT.hero.demoVideoSrc}
              poster={MARKETING_CONTENT.hero.demoVideoPoster}
              controls
              playsInline
              loop
              muted
              aria-label="Map Animator genuine exported video preview"
            />
          </div>
        </div>

        {/* Aspect Ratio Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
          {MARKETING_CONTENT.showcase.aspects.map((aspect) => {
            const isSelected = selectedRatio === aspect.ratio;
            return (
              <div
                key={aspect.ratio}
                onClick={() => setSelectedRatio(aspect.ratio)}
                className={`marketing-card p-6 cursor-pointer border transition-all ${
                  isSelected
                    ? 'border-[#14B8A6] bg-[#182336] shadow-[0_0_20px_rgba(20,184,166,0.2)]'
                    : 'border-white/5 bg-[#111927]'
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="mono-font text-lg font-bold text-[#14B8A6]">
                    {aspect.ratio}
                  </span>
                  <span className="text-xs font-mono text-slate-400">
                    {aspect.resolution}
                  </span>
                </div>

                <h3 className="display-font text-lg font-bold text-white mb-2">
                  {aspect.name}
                </h3>

                <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                  {aspect.intendedFor}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
