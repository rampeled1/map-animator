import React, { useState } from 'react';
import { useWebsiteConfig } from '../content';
import { useAppCoreState } from '../../services/appCoreSession';

interface MarketingNavProps {
  onStartCreating: () => void;
  onOpenAccountModal?: () => void;
}

export const MarketingNav: React.FC<MarketingNavProps> = ({
  onStartCreating,
  onOpenAccountModal,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const content = useWebsiteConfig();
  const appCore = useAppCoreState();

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    e.preventDefault();
    setMobileMenuOpen(false);

    if (href === '#launchpad') {
      onStartCreating();
      return;
    }

    const target = document.querySelector(href);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <header className="sticky top-0 z-50 marketing-nav-sticky">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-18 flex items-center justify-between">
        {/* Brand Logo */}
        <a
          href="/"
          className="flex flex-row flex-nowrap items-center gap-3 shrink-0 text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] rounded-lg py-1 px-2"
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        >
          <div className="w-9 h-9 rounded-xl overflow-hidden flex items-center justify-center hover:shadow-[0_0_12px_rgba(20,184,166,0.3)] transition-all shrink-0">
            <img src="/brand/logos/map-animator-icon.svg" alt="Map Animator logo" className="w-9 h-9 object-contain" />
          </div>
          <span className="display-font text-lg font-bold tracking-tight whitespace-nowrap text-[var(--color-text-primary)]">
            {content.brand.name}
          </span>
        </a>

        {/* Desktop Navigation Links */}
        <nav className="hidden md:flex items-center gap-8" aria-label="Marketing Navigation">
          {content.navigation.links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={(e) => handleLinkClick(e, link.href)}
              className="text-sm font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors py-1 relative after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-[var(--color-brand-primary)] after:scale-x-0 hover:after:scale-x-100 after:transition-transform"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Desktop CTA Action */}
        <div className="hidden md:flex items-center gap-3">
          {appCore.configured && onOpenAccountModal && (
            <button
              type="button"
              onClick={onOpenAccountModal}
              data-testid="nav-account-btn"
              className="text-sm font-medium text-[var(--color-text-secondary)] hover:text-white px-3 py-2 rounded-lg border border-[var(--color-border-subtle)] hover:bg-[var(--color-surface-elevated)] transition-colors max-w-[160px] truncate"
            >
              {appCore.customer?.email || 'Sign In'}
            </button>
          )}
          <button
            type="button"
            onClick={onStartCreating}
            className="marketing-btn-primary text-sm font-bold shadow-md"
          >
            {content.navigation.primaryCta}
          </button>
        </div>

        {/* Mobile Hamburger Button */}
        <div className="flex md:hidden items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 rounded-lg text-[var(--color-text-secondary)] hover:text-white hover:bg-[var(--color-surface-elevated)] transition-colors"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              {mobileMenuOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-b border-[var(--color-border-subtle)] bg-[#0B111A]/95 backdrop-blur-xl px-4 pt-3 pb-6 space-y-3">
          <div className="flex flex-col space-y-2">
            {content.navigation.links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={(e) => handleLinkClick(e, link.href)}
                className="text-base font-medium text-[var(--color-text-secondary)] hover:text-white px-3 py-2 rounded-lg hover:bg-[var(--color-surface-elevated)] transition-colors"
              >
                {link.label}
              </a>
            ))}
          </div>
          <div className="pt-2 space-y-2">
            {appCore.configured && onOpenAccountModal && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAccountModal();
                }}
                className="w-full text-center text-sm font-medium text-[var(--color-text-secondary)] hover:text-white py-2.5 rounded-lg border border-[var(--color-border-subtle)] hover:bg-[var(--color-surface-elevated)] transition-colors truncate px-3"
              >
                {appCore.customer?.email || 'Sign In'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onStartCreating();
              }}
              className="marketing-btn-primary w-full text-center text-sm font-bold py-3"
            >
              {content.navigation.primaryCta}
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
