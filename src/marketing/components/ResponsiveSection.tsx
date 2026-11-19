import React from 'react';
import { useWebsiteConfig } from '../content';

export const ResponsiveSection: React.FC = () => {
  const content = useWebsiteConfig();
  return (
    <section className="py-20 md:py-28 relative">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-16">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[rgba(20,184,166,0.12)] border border-[rgba(20,184,166,0.25)] text-[#14B8A6] text-xs font-bold tracking-wide uppercase mb-3">
            Responsive Design
          </div>
          <h2 className="display-font text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight">
            {content.responsive.sectionTitle}
          </h2>
          <p className="mt-4 text-base sm:text-lg text-[var(--color-text-secondary)]">
            {content.responsive.subtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {content.responsive.devices.map((device, idx) => (
            <div key={idx} className="marketing-card p-6 flex flex-col justify-between">
              <div>
                <div className="text-xs font-mono font-bold text-[#14B8A6] uppercase tracking-wider mb-2">
                  Screen Mode
                </div>
                <h3 className="display-font text-lg font-bold text-white mb-3">
                  {device.name}
                </h3>
                <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
                  {device.highlight}
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-white/5 flex items-center justify-between text-xs text-slate-400">
                <span>Verified Layout</span>
                <span className="text-[#10B981] font-mono">✓ Supported</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
