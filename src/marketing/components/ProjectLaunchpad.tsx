import React, { useState, useRef } from 'react';
import { MapProject } from '../../types';
import { projectStorage } from '../../utils/indexedDbStorage';
import { useAppAccessState } from '../../services/useAppAccessState';
import { createPortal } from 'react-dom';

interface ProjectLaunchpadProps {
  projects: MapProject[];
  onCreateProject: (name: string) => void;
  onOpenProject: (project: MapProject) => void;
  onImportProjectFile: (file: File) => void;
  onDeleteProject: (id: string) => void;
  onShowExpirationModal?: () => void;
}

export const ProjectLaunchpad: React.FC<ProjectLaunchpadProps> = ({
  projects,
  onCreateProject,
  onOpenProject,
  onImportProjectFile,
  onDeleteProject,
  onShowExpirationModal,
}) => {
  const [projectName, setProjectName] = useState('');
  const [faqOpen, setFaqOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const accessState = useAppAccessState();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessState.canCreateProject) {
      onShowExpirationModal?.();
      return;
    }
    const name = projectName.trim() || 'Alps by motorcycle';
    onCreateProject(name);
  };

  const handlePageDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onImportProjectFile(file);
    }
  };

  return (
    <section
      id="launchpad"
      className="py-16 md:py-24 bg-[#0B111A] border-t border-[var(--color-border-subtle)] relative"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handlePageDrop}
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[rgba(20,184,166,0.12)] border border-[rgba(20,184,166,0.25)] text-[#14B8A6] text-xs font-bold tracking-wide uppercase mb-3">
            Get Started
          </div>
          <h2 className="display-font text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
            Start Your Next Map Journey
          </h2>
          <p className="mt-3 text-base text-[var(--color-text-secondary)]">
            Create a new animated map or open an existing project stored in your browser.
          </p>
        </div>

        {/* Project Creation Card */}
        <div className="marketing-card p-6 sm:p-8 max-w-2xl mx-auto text-center shadow-xl">
          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
            <input
              id="project-name-input"
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="Name your project, e.g. Alps by motorcycle"
              aria-label="Project name"
              className="flex-1 bg-[#0B111A] text-white border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-[#14B8A6] focus:ring-1 focus:ring-[#14B8A6] transition-all placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={!accessState.canCreateProject}
              aria-disabled={!accessState.canCreateProject}
              className="marketing-btn-primary px-6 py-3 text-sm font-bold whitespace-nowrap shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Create Project
            </button>
          </form>

          {/* Import / Drop area */}
          <div className="mt-5 text-xs text-[var(--color-text-secondary)] flex flex-wrap items-center justify-center gap-1.5">
            <span>Have a saved project file?</span>
            <button
              type="button"
              className="text-[#14B8A6] font-semibold hover:underline focus:outline-none"
              onClick={() => fileInputRef.current?.click()}
            >
              Open it
            </button>
            <span>or drop a <code className="bg-white/5 px-1.5 py-0.5 rounded text-slate-300">.mapanim</code> file on this page.</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".mapanim,.mapanimator,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImportProjectFile(f);
              }}
            />
          </div>

          {/* Support links */}
          <div className="mt-6 pt-5 border-t border-white/5 flex flex-wrap items-center justify-center gap-5 text-xs text-slate-400">
            <button
              type="button"
              onClick={() => setFaqOpen(true)}
              className="hover:text-white transition-colors"
            >
              Frequently Asked Questions
            </button>
            <span className="text-slate-700">·</span>
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="hover:text-white transition-colors"
            >
              Help & Documentation
            </button>
            <span className="text-slate-700">·</span>
            <button
              type="button"
              onClick={() => setChangelogOpen(true)}
              className="hover:text-white transition-colors"
            >
              Changelog
            </button>
          </div>
        </div>

        {/* Saved Projects Section */}
        {projects.length > 0 && (
          <div className="mt-14">
            <div className="flex items-center justify-between mb-6 pb-2 border-b border-white/5">
              <h3 className="display-font text-xl font-bold text-white flex items-center gap-2">
                <span>Your Projects</span>
                <span className="text-xs font-normal text-slate-400">
                  ({projects.length} saved in this browser)
                </span>
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
              {projects.map((p) => (
                <div
                  key={p.id}
                  onClick={() => onOpenProject(p)}
                  className="marketing-card p-4 cursor-pointer group flex flex-col justify-between hover:border-[#14B8A6]/40 transition-all"
                >
                  <div className="aspect-[16/9] w-full rounded-lg bg-[#182336] border border-white/5 mb-3 flex items-center justify-center text-slate-500 overflow-hidden relative group-hover:border-[#14B8A6]/30">
                    <span className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
                      <svg className="w-4 h-4 text-[#14B8A6]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <polygon points="12 2 2 7 12 12 22 7 12 2" />
                        <polyline points="2 17 12 22 22 17" />
                        <polyline points="2 12 12 17 22 12" />
                      </svg>
                      {p.routes?.[0]?.name || 'Journey Map'}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-white group-hover:text-[#14B8A6] transition-colors truncate">
                        {p.name}
                      </h4>

                      <div className="flex items-center space-x-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="p-1 text-slate-400 hover:text-white transition-colors"
                          title="Download project backup (.mapanim)"
                          onClick={async (e) => {
                            e.stopPropagation();
                            const blob = await projectStorage.exportProjectFile(p.id);
                            const url = URL.createObjectURL(blob);
                            const safeName = p.name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'project';
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `${safeName}.mapanim`;
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                            URL.revokeObjectURL(url);
                          }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                          </svg>
                        </button>

                        <button
                          type="button"
                          className="p-1 text-slate-500 hover:text-red-400 transition-colors"
                          title="Delete project"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm(`Delete "${p.name}"?`)) onDeleteProject(p.id);
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500 mt-1">
                      Edited {new Date(p.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* FAQ Modal */}
      {faqOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
            onClick={(e) => e.target === e.currentTarget && setFaqOpen(false)}
          >
            <div className="bg-[#111927] border border-white/10 rounded-2xl p-6 max-w-2xl max-h-[85vh] overflow-y-auto space-y-4 text-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-lg font-bold">Frequently Asked Questions</h3>
                <button onClick={() => setFaqOpen(false)} className="text-slate-400 hover:text-white p-1">
                  ✕
                </button>
              </div>
              <div className="space-y-4 text-xs text-slate-300 leading-relaxed">
                <div>
                  <h4 className="font-bold text-sm text-white mb-1">Where are my projects saved?</h4>
                  <p className="text-slate-400">
                    In your browser, on this computer, inside IndexedDB storage. Nothing is uploaded to a remote server. You can download a backup file (.mapanim) anytime to move it to another computer.
                  </p>
                </div>
                <div>
                  <h4 className="font-bold text-sm text-white mb-1">What formats can I export?</h4>
                  <p className="text-slate-400">
                    High quality 1080p Full HD video streams in standard aspect ratios: 16:9 Landscape, 9:16 Vertical, and 1:1 Square at 24, 25, 30, 50, or 60 fps.
                  </p>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Help Modal */}
      {helpOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
            onClick={(e) => e.target === e.currentTarget && setHelpOpen(false)}
          >
            <div className="bg-[#111927] border border-white/10 rounded-2xl p-6 max-w-2xl max-h-[85vh] overflow-y-auto space-y-4 text-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-lg font-bold">Help & Quick Guide</h3>
                <button onClick={() => setHelpOpen(false)} className="text-slate-400 hover:text-white p-1">
                  ✕
                </button>
              </div>
              <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
                <p>1. <strong>Route:</strong> Enter your starting point, destinations, and intermediate stops. Use Auto mode for road network routing or Free Mode to draw custom paths.</p>
                <p>2. <strong>Style:</strong> Choose transportation mode (Car, Walk, Boat, Train, Airplane) and adjust speed multipliers.</p>
                <p>3. <strong>Photos & Signs:</strong> Drop in photos with EXIF GPS to place them automatically along your route.</p>
                <p>4. <strong>Export:</strong> Preview your video with the timeline scrubber and export your video.</p>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Changelog Modal */}
      {changelogOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
            onClick={(e) => e.target === e.currentTarget && setChangelogOpen(false)}
          >
            <div className="bg-[#111927] border border-white/10 rounded-2xl p-6 max-w-2xl max-h-[85vh] overflow-y-auto space-y-4 text-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-lg font-bold">Changelog & Updates</h3>
                <button onClick={() => setChangelogOpen(false)} className="text-slate-400 hover:text-white p-1">
                  ✕
                </button>
              </div>
              <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
                <div>
                  <span className="font-mono text-[#14B8A6] font-bold">Version 1.2.0</span>
                  <ul className="list-disc list-inside mt-1 text-slate-400 space-y-1">
                    <li>Added Free Mode drawing on Start and intermediate stops.</li>
                    <li>Added automatic two-line wrapping for long stop name pills.</li>
                    <li>Added selectable photo location markers in the Photos tab.</li>
                    <li>Added pre-recording map tile readiness check to prevent opening blur.</li>
                    <li>Accurate multi-segment total distance calculation.</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
};
