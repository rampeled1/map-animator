import React, { useState, useEffect, useCallback } from 'react';
import { MarketingPage } from './marketing/MarketingPage';
import { EditorPage } from './components/EditorPage';
import { MapProject } from './types';
import { parseRouteFile } from './utils/gpxParser';
import { projectStorage, createNewProject } from './utils/indexedDbStorage';
import { loadAppConfig, useAppConfig } from './config/appConfig';
import { getAppAccessState } from './services/appAccessService';
import { ExpirationModal } from './components/ExpirationModal';
import { AccountModal } from './components/AccountModal';
import { ToastBanner } from './components/ToastBanner';
import { notify } from './utils/notificationStore';
import { applyImportedRouteTiming } from './utils/routeTiming';
import { initializeAppCoreSession } from './services/appCoreSession';

export const App: React.FC = () => {
  const [projects, setProjects] = useState<MapProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [isStorageInitialized, setIsStorageInitialized] = useState(false);
  const [expirationModalOpen, setExpirationModalOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const appConfig = useAppConfig();

  useEffect(() => {
    void loadAppConfig();
  }, []);

  const parseProjectIdFromHash = useCallback((hash: string): string | null => {
    const clean = hash.replace(/^#\/?/, '');
    if (clean.startsWith('project/')) {
      return clean.replace('project/', '').trim() || null;
    }
    return null;
  }, []);

  // Initialize IndexedDB and perform clean-start
  useEffect(() => {
    projectStorage
      .initialize()
      .then(async () => {
        setIsStorageInitialized(true);
        void initializeAppCoreSession();
        const list = await projectStorage.listProjects();
        const loaded: MapProject[] = [];
        for (const item of list) {
          const p = await projectStorage.loadProject(item.id);
          if (p) loaded.push(p);
        }
        setProjects(loaded);

        // Check initial URL hash on page load
        const initialHashId = parseProjectIdFromHash(window.location.hash);
        if (initialHashId && loaded.some((p) => p.id === initialHashId)) {
          setActiveProjectId(initialHashId);
        } else if (initialHashId) {
          // Invalid or deleted project ID in hash: clear hash safely
          window.history.replaceState(null, '', window.location.pathname);
        }
      })
      .catch((err) => {
        console.error('Storage initialization failed:', err);
      });
  }, [parseProjectIdFromHash]);

  // Synchronize browser Back and Forward history navigation
  useEffect(() => {
    const handleHashChange = () => {
      const hashId = parseProjectIdFromHash(window.location.hash);
      if (hashId) {
        if (projects.some((p) => p.id === hashId)) {
          setActiveProjectId(hashId);
        } else {
          setActiveProjectId(null);
          window.history.replaceState(null, '', window.location.pathname);
        }
      } else {
        setActiveProjectId(null);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [projects, parseProjectIdFromHash]);

  const activeProject = projects.find((p) => p.id === activeProjectId);

  const openProject = (id: string) => {
    setActiveProjectId(id);
    const targetHash = `#project/${id}`;
    if (window.location.hash !== targetHash) {
      window.history.pushState(null, '', targetHash);
    }
  };

  const handleBackToHome = () => {
    setActiveProjectId(null);
    if (window.location.hash) {
      window.history.pushState(null, '', window.location.pathname);
    }
  };

  const handleCreateProject = async (name: string) => {
    const access = getAppAccessState(appConfig?.updateUrl);
    if (!access.canCreateProject) {
      setExpirationModalOpen(true);
      return;
    }
    const summaries = await projectStorage.listProjects();
    const newProj = createNewProject(summaries, appConfig);
    if (name.trim()) {
      newProj.name = name.trim();
    }
    await projectStorage.saveProject(newProj);
    setProjects((prev) => [newProj, ...prev]);
    openProject(newProj.id);
  };

  const handleUpdateProject = (updater: (prev: MapProject) => MapProject) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id === activeProjectId) {
          const updated = updater(p);
          projectStorage.saveProject(updated).catch(console.error);
          return updated;
        }
        return p;
      })
    );
  };

  const handleDeleteProject = async (id: string) => {
    await projectStorage.deleteProject(id);
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProjectId === id) {
      setActiveProjectId(null);
      window.history.replaceState(null, '', window.location.pathname);
    }
  };

  /**
   * Universal file importer supporting .gpx, .kml, .kmz, .igc (Oct 15 & 29 changelog)
   */
  const handleImportGPX = async (
    file: File,
    options?: { importWaypoints: boolean; createDayEndSigns: boolean },
    sceneIndex = 0
  ) => {
    if (!activeProjectId || !activeProject) return;
    try {
      const { tracks, signs } = await parseRouteFile(file, options);

      if (tracks.length === 0 && signs.length === 0) {
        notify.warning('No tracks or waypoints found in file.');
        return;
      }

      const combinedGeometry = tracks.flatMap((t) => t.points);
      if (tracks.length > 0 && combinedGeometry.length < 2) {
        notify.error('Imported track must contain at least 2 valid route points.');
        return;
      }

      const canonical = activeProject.routes?.[0];
      let nextRouteToCommit = canonical;
      let nextScenesBase = activeProject.scenes;

      if (tracks.length > 0) {
        const combinedStops = [
          {
            id: `stop-${Date.now()}-start`,
            placeName: 'Start',
            customLabel: 'Start',
            showLabel: true,
            lng: combinedGeometry[0].lng,
            lat: combinedGeometry[0].lat,
          },
          {
            id: `stop-${Date.now()}-dest`,
            placeName: 'Destination',
            customLabel: 'Destination',
            showLabel: true,
            lng: combinedGeometry[combinedGeometry.length - 1].lng,
            lat: combinedGeometry[combinedGeometry.length - 1].lat,
          },
        ];

        const candidateRoute = {
          ...canonical,
          id: canonical?.id || `route-${Date.now()}`,
          name: tracks[0]?.name || canonical?.name || 'Main Journey',
          status: 'calculated' as const,
          basePaceSecPerKm: undefined,
          stops: combinedStops,
          segments: [
            {
              id: `seg-${Date.now()}`,
              fromStopId: combinedStops[0].id,
              toStopId: combinedStops[1].id,
              transportType: 'car' as const,
              routingProfile: 'driving' as const,
              shapingPoints: [],
              use3dSymbol: true,
              status: 'calculated' as const,
              speedMultiplier: 1.0,
              geometry: combinedGeometry,
            },
          ],
          calculatedGeometry: combinedGeometry,
          stats: tracks[0]?.stats || canonical?.stats,
        };

        const timingResult = applyImportedRouteTiming({
          prevRoute: canonical,
          nextRoute: candidateRoute as any,
          scenes: activeProject.scenes,
          fps: activeProject.fps,
        });

        if (!timingResult.ok) {
          notify.error(timingResult.reason);
          return;
        }

        nextRouteToCommit = timingResult.route;
        nextScenesBase = timingResult.scenes;
      }

      handleUpdateProject((prev) => {
        const targetIdx = Math.min(Math.max(0, sceneIndex), nextScenesBase.length - 1);
        const targetScene = nextScenesBase[targetIdx];
        const mergedSigns = [...targetScene.signs, ...signs];

        return {
          ...prev,
          updatedAt: Date.now(),
          routes: nextRouteToCommit ? [nextRouteToCommit as any] : prev.routes,
          scenes: nextScenesBase.map((scene, idx) =>
            idx === targetIdx ? { ...scene, signs: mergedSigns } : scene
          ),
        };
      });
      notify.success('Route imported successfully.');
    } catch (err) {
      console.error('Failed to parse route file:', err);
      notify.error('Could not open route file. Ensure it is a valid GPX, KML, KMZ or IGC file.');
    }
  };

  const handleImportProjectFile = async (file: File) => {
    try {
      const imported = await projectStorage.importProjectFile(file);
      setProjects((prev) => [imported, ...prev]);
      openProject(imported.id);
      notify.success(`Opened project "${imported.name}".`);
    } catch (err: any) {
      notify.error(`Could not open project file: ${err?.message || 'Invalid format'}`);
    }
  };

  if (!isStorageInitialized) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-900 text-white">
        <p className="text-lg">Initializing Map Animator storage...</p>
      </div>
    );
  }

  if (activeProject) {
    return (
      <>
        <EditorPage
          project={activeProject}
          onUpdateProject={handleUpdateProject}
          onBackToHome={handleBackToHome}
          onImportGPX={handleImportGPX}
          onShowExpirationModal={() => setExpirationModalOpen(true)}
          onOpenAccountModal={() => setAccountModalOpen(true)}
        />
        <ExpirationModal
          isOpen={expirationModalOpen}
          updateUrl={appConfig?.updateUrl}
          onClose={() => setExpirationModalOpen(false)}
        />
        <AccountModal
          isOpen={accountModalOpen}
          onClose={() => setAccountModalOpen(false)}
        />
        <ToastBanner />
      </>
    );
  }

  return (
    <>
      <MarketingPage
        projects={projects}
        onCreateProject={handleCreateProject}
        onOpenProject={(proj) => openProject(proj.id)}
        onDeleteProject={handleDeleteProject}
        onImportProjectFile={handleImportProjectFile}
        onShowExpirationModal={() => setExpirationModalOpen(true)}
        onOpenAccountModal={() => setAccountModalOpen(true)}
      />
      <ExpirationModal
        isOpen={expirationModalOpen}
        updateUrl={appConfig?.updateUrl}
        onClose={() => setExpirationModalOpen(false)}
      />
      <AccountModal
        isOpen={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
      />
      <ToastBanner />
    </>
  );
};

export default App;
