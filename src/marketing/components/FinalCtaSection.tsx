import React from 'react';
import { useWebsiteConfig } from '../content';

interface FinalCtaSectionProps {
  onStartCreating: () => void;
}

export const FinalCtaSection: React.FC<FinalCtaSectionProps> = ({ onStartCreating }) => {
  const content = useWebsiteConfig();
  return (
    <section className="py-20 md:py-28 bg-gradient-to-b from-[#0B111A] to-[#111927] border-t border-[var(--color-border-subtle)] relative overflow-hidden text-center">
      <div className="absolute inset-0 pointer-events-none marketing-ambient-teal" />

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <h2 className="display-font text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight">
          {content.finalCta.headline}
        </h2>

        <p className="mt-4 text-base sm:text-lg text-[var(--color-text-secondary)] max-w-xl mx-auto">
          {content.finalCta.subtitle}
        </p>

        <div className="mt-8 flex justify-center">
          <button
            type="button"
            onClick={onStartCreating}
            className="marketing-btn-primary px-8 py-3.5 text-base font-bold shadow-xl"
          >
            {content.finalCta.buttonText}
            <svg className="w-4 h-4 ml-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
          </button>
        </div>
      </div>
    </section>
  );
};
