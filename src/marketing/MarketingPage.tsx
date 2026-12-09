import React, { useEffect } from 'react';
import { MapProject } from '../types';
import { ensureWebsiteConfigLoaded } from './content';
import { MarketingNav } from './components/MarketingNav';
import { MarketingHero } from './components/MarketingHero';
import { ProjectLaunchpad } from './components/ProjectLaunchpad';
import { HowItWorksSection } from './components/HowItWorksSection';
import { FeaturesGridSection } from './components/FeaturesGridSection';
import { ShowcaseSection } from './components/ShowcaseSection';
import { WhyMapAnimatorSection } from './components/WhyMapAnimatorSection';
import { ResponsiveSection } from './components/ResponsiveSection';
import { FinalCtaSection } from './components/FinalCtaSection';
import { MarketingFooter } from './components/MarketingFooter';
import './marketing.css';

interface MarketingPageProps {
  projects: MapProject[];
  onCreateProject: (name: string) => void;
  onOpenProject: (project: MapProject) => void;
  onImportProjectFile: (file: File) => void;
  onDeleteProject: (id: string) => void;
  onShowExpirationModal?: () => void;
  onOpenAccountModal?: () => void;
}

export const MarketingPage: React.FC<MarketingPageProps> = ({
  projects,
  onCreateProject,
  onOpenProject,
  onImportProjectFile,
  onDeleteProject,
  onShowExpirationModal,
  onOpenAccountModal,
}) => {
  useEffect(() => {
    void ensureWebsiteConfigLoaded();
  }, []);

  const handleScrollToLaunchpad = () => {
    const el = document.getElementById('launchpad');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
      setTimeout(() => {
        const input = document.getElementById('project-name-input');
        input?.focus();
      }, 400);
    }
  };

  const handleScrollToShowcase = () => {
    const el = document.getElementById('showcase');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className="marketing-root marketing-grid-bg">
      <MarketingNav
        onStartCreating={handleScrollToLaunchpad}
        onOpenAccountModal={onOpenAccountModal}
      />

      <main>
        <MarketingHero
          onStartCreating={handleScrollToLaunchpad}
          onWatchDemo={handleScrollToShowcase}
        />

        <HowItWorksSection />

        <FeaturesGridSection />

        <ShowcaseSection />

        <WhyMapAnimatorSection />

        <ResponsiveSection />

        <ProjectLaunchpad
          projects={projects}
          onCreateProject={onCreateProject}
          onOpenProject={onOpenProject}
          onImportProjectFile={onImportProjectFile}
          onDeleteProject={onDeleteProject}
          onShowExpirationModal={onShowExpirationModal}
        />

        <FinalCtaSection onStartCreating={handleScrollToLaunchpad} />
      </main>

      <MarketingFooter />
    </div>
  );
};
