import React from 'react';
import { useWebsiteConfig, FeatureCard } from '../content';

export const FeaturesGridSection: React.FC = () => {
  const content = useWebsiteConfig();
  const renderIcon = (name: FeatureCard['iconName']) => {
    switch (name) {
      case 'route':
        return (
          <svg className="w-6 h-6 text-[#F97316]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
          </svg>
        );
      case 'transport':
        return (
          <svg className="w-6 h-6 text-[#14B8A6]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
          </svg>
        );
      case 'layers':
        return (
          <svg className="w-6 h-6 text-[#14B8A6]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
          </svg>
        );
      case 'mountain':
        return (
          <svg className="w-6 h-6 text-[#F97316]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <polygon points="12 2 2 22 22 22" strokeWidth={2} />
            <polygon points="18 10 13 22 23 22" strokeWidth={2} />
          </svg>
        );
      case 'camera':
        return (
          <svg className="w-6 h-6 text-[#14B8A6]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
        );
      case 'tag':
        return (
          <svg className="w-6 h-6 text-[#14B8A6]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
          </svg>
        );
      case 'play':
        return (
          <svg className="w-6 h-6 text-[#14B8A6]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <polygon points="5 3 19 12 5 21 5 3" strokeWidth={2} />
          </svg>
        );
      case 'aspect':
        return (
          <svg className="w-6 h-6 text-[#14B8A6]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <rect x="2" y="4" width="20" height="12" rx="2" strokeWidth={2} />
            <rect x="6" y="8" width="8" height="12" rx="1" strokeWidth={2} />
          </svg>
        );
      default:
        return null;
    }
  };

  return (
    <section id="features" className="py-20 md:py-28 bg-[#0B111A] border-t border-[var(--color-border-subtle)] relative">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Heading */}
        <div className="text-center max-w-3xl mx-auto mb-16">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[rgba(20,184,166,0.12)] border border-[rgba(20,184,166,0.25)] text-[#14B8A6] text-xs font-bold tracking-wide uppercase mb-3">
            Core Features
          </div>
          <h2 className="display-font text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight">
            {content.features.sectionTitle}
          </h2>
          <p className="mt-4 text-base sm:text-lg text-[var(--color-text-secondary)]">
            {content.features.subtitle}
          </p>
        </div>

        {/* 8 Features Grid (4 cols on lg, 2 cols on md, 1 col on mobile) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {content.features.items.map((feat) => (
            <div
              key={feat.id}
              className="marketing-card p-6 flex flex-col justify-between group hover:border-[#14B8A6]/40"
            >
              <div>
                <div className="w-12 h-12 rounded-xl bg-[#182336] border border-white/5 flex items-center justify-center mb-5 group-hover:scale-110 group-hover:border-[#14B8A6]/30 transition-all">
                  {renderIcon(feat.iconName)}
                </div>

                <h3 className="display-font text-lg font-bold text-white mb-2 group-hover:text-[#14B8A6] transition-colors">
                  {feat.title}
                </h3>

                <p className="text-xs sm:text-sm text-[var(--color-text-secondary)] leading-relaxed">
                  {feat.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
