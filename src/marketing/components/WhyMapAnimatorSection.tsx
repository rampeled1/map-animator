import React from 'react';
import { useWebsiteConfig } from '../content';

export const WhyMapAnimatorSection: React.FC = () => {
  const content = useWebsiteConfig();
  return (
    <section className="py-20 md:py-28 bg-[#0B111A] border-t border-[var(--color-border-subtle)] relative">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-16">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[rgba(20,184,166,0.12)] border border-[rgba(20,184,166,0.25)] text-[#14B8A6] text-xs font-bold tracking-wide uppercase mb-3">
            Built for Creators
          </div>
          <h2 className="display-font text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight">
            {content.whyUs.sectionTitle}
          </h2>
          <p className="mt-4 text-base sm:text-lg text-[var(--color-text-secondary)]">
            {content.whyUs.subtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {content.whyUs.reasons.map((reason, idx) => (
            <div key={idx} className="marketing-card p-8 flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-[rgba(20,184,166,0.15)] text-[#14B8A6] flex items-center justify-center font-bold font-mono text-sm mb-6">
                  0{idx + 1}
                </div>

                <h3 className="display-font text-xl font-bold text-white mb-3">
                  {reason.title}
                </h3>

                <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
                  {reason.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
