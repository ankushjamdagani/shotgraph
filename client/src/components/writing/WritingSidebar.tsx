import React, { useEffect } from 'react';
import { BookOpen, FileText, Lightbulb, PanelLeftClose, Plus } from 'lucide-react';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { WritingVariant } from './writingBranches';

export type OutlineSectionId = 'idea' | 'story' | 'script';

export interface WritingSidebarProps {
  open: boolean;
  onClose: () => void;
  docked?: boolean;
  outlineTitle: string;
  activeSection: OutlineSectionId;
  onSelectSection: (section: OutlineSectionId) => void;
  onSelectBrief: () => void;
  stories: WritingVariant[];
  selectedStoryId?: string;
  selectedScriptId?: string;
  scenes: ScreenplayScene[];
  activeSceneIndex: number;
  onPickStory: (story: WritingVariant) => void;
  onPickScript: (script: WritingVariant) => void;
  onPickScene: (script: WritingVariant | undefined, sceneIndex: number) => void;
  onStartStory: () => void;
  onStartScript: (story: WritingVariant) => void;
  storyVariantControl?: React.ReactNode;
  scriptVariantControl?: React.ReactNode;
  isScriptStale?: boolean;
}

const stickyHeaderClass =
  'sticky top-0 z-10 border-b border-subtle bg-surface/95 px-3.5 py-2.5';

const sectionButtonClass = (active: boolean) =>
  `flex w-full items-center justify-between gap-2 rounded-md px-1 py-0.5 text-left text-[13px] font-semibold tracking-[-0.01em] transition-colors duration-fast ease-studio focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus ${
    active ? 'text-text-primary' : 'text-text-muted hover:text-text-primary'
  }`;

const itemButtonClass = (active: boolean) =>
  `flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors duration-fast ease-studio focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus ${
    active
      ? 'bg-card font-medium text-text-primary'
      : 'text-text-muted hover:bg-row-hover hover:text-text-primary'
  }`;

const OutlineContent: React.FC<
  Omit<WritingSidebarProps, 'open' | 'docked'> & { onNavigate?: () => void }
> = ({
  onClose,
  onNavigate,
  outlineTitle,
  activeSection,
  onSelectSection,
  onSelectBrief,
  stories,
  selectedStoryId,
  selectedScriptId,
  scenes,
  activeSceneIndex,
  onPickScene,
  onStartStory,
  onStartScript,
  storyVariantControl,
  scriptVariantControl,
  isScriptStale,
}) => {
  const selectedStory = stories.find((s) => s.id === selectedStoryId) ?? stories[0];
  const scripts = selectedStory?.scripts ?? [];
  const selectedScript = scripts.find((s) => s.id === selectedScriptId) ?? scripts[0];

  const handleNav = (fn: () => void) => {
    fn();
    onNavigate?.();
  };

  return (
    <>
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-subtle px-3.5">
        <span
          className="min-w-0 truncate text-xs font-medium text-text-muted"
          title={outlineTitle}
        >
          {outlineTitle}
        </span>
        {onNavigate && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close outline"
            title="Close outline"
            className="flex size-7 items-center justify-center rounded-md text-text-muted transition-colors duration-fast ease-studio hover:bg-row-hover hover:text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            <PanelLeftClose className="size-4" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-8">
        {/* Idea Section */}
        <section aria-label="Idea outline">
          <div className={stickyHeaderClass}>
            <button
              type="button"
              onClick={() => handleNav(() => onSelectSection('idea'))}
              className={sectionButtonClass(activeSection === 'idea')}
            >
              <span className="flex items-center gap-2">
                <Lightbulb className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Idea</span>
              </span>
              {activeSection === 'idea' && (
                <span className="size-1.5 rounded-full bg-text-primary" aria-hidden="true" />
              )}
            </button>
          </div>
          <div className="space-y-0.5 px-2.5 py-2">
            <button
              type="button"
              onClick={() => handleNav(() => onSelectSection('idea'))}
              className={itemButtonClass(activeSection === 'idea')}
            >
              <span className="truncate">Premise & notes</span>
            </button>
            <button
              type="button"
              onClick={() => handleNav(onSelectBrief)}
              className={itemButtonClass(false)}
            >
              <span className="truncate">Creative brief</span>
            </button>
          </div>
        </section>

        {/* Story Section */}
        <section aria-label="Story outline" className="border-t border-subtle">
          <div className={stickyHeaderClass}>
            <button
              type="button"
              onClick={() => handleNav(() => onSelectSection('story'))}
              className={sectionButtonClass(activeSection === 'story')}
            >
              <span className="flex items-center gap-2">
                <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Story</span>
              </span>
              {activeSection === 'story' && (
                <span className="size-1.5 rounded-full bg-text-primary" aria-hidden="true" />
              )}
            </button>
            {storyVariantControl && <div className="mt-2">{storyVariantControl}</div>}
          </div>
          {stories.length === 0 ? (
            <div className="px-2.5 py-2">
              <button
                type="button"
                onClick={() => handleNav(onStartStory)}
                className={itemButtonClass(false)}
              >
                <span className="flex items-center gap-2">
                  <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Start story</span>
                </span>
              </button>
            </div>
          ) : (
            selectedStory?.summary && (
              <div className="px-3.5 py-2">
                <p className="line-clamp-2 text-xs leading-relaxed text-text-muted">
                  {selectedStory.summary}
                </p>
              </div>
            )
          )}
        </section>

        {/* Screenplay Section */}
        <section aria-label="Screenplay outline" className="border-t border-subtle">
          <div className={stickyHeaderClass}>
            <button
              type="button"
              onClick={() => handleNav(() => onSelectSection('script'))}
              className={sectionButtonClass(activeSection === 'script')}
            >
              <span className="flex items-center gap-2">
                <FileText className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Screenplay</span>
                {isScriptStale && (
                  <span
                    className="rounded-md bg-warning/12 px-1.5 py-0.5 text-[11px] font-medium text-warning"
                    title="Story changed since this screenplay was drafted"
                  >
                    Stale
                  </span>
                )}
              </span>
              {activeSection === 'script' && (
                <span className="size-1.5 rounded-full bg-text-primary" aria-hidden="true" />
              )}
            </button>
            {scriptVariantControl && <div className="mt-2">{scriptVariantControl}</div>}
          </div>
          <div className="px-2.5 py-2">
            {!selectedStory ? (
              <p className="px-2 py-1 text-xs text-text-muted">
                Start a story to draft a screenplay.
              </p>
            ) : scripts.length === 0 ? (
              <button
                type="button"
                onClick={() => handleNav(() => onStartScript(selectedStory))}
                className={itemButtonClass(false)}
              >
                <span className="flex items-center gap-2">
                  <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Start screenplay</span>
                </span>
              </button>
            ) : scenes.length > 0 ? (
              <ul className="space-y-0.5" aria-label="Screenplay scenes">
                {scenes.map((scene, i) => {
                  const isCurrentScene = activeSection === 'script' && i === activeSceneIndex;
                  const indexLabel = String(i + 1).padStart(2, '0');
                  return (
                    <li key={scene.id}>
                      <button
                        type="button"
                        aria-current={isCurrentScene ? 'true' : undefined}
                        onClick={() => handleNav(() => onPickScene(selectedScript, i))}
                        className={itemButtonClass(isCurrentScene)}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="w-5 shrink-0 font-mono text-[11px] tabular-nums text-text-muted">
                            {indexLabel}
                          </span>
                          <span
                            className="truncate"
                            title={scene.slugline || 'Untitled scene'}
                          >
                            {scene.slugline || 'Untitled scene'}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-2 py-1 text-xs text-text-muted">No scenes yet.</p>
            )}
          </div>
        </section>
      </div>
    </>
  );
};

export const WritingSidebar: React.FC<WritingSidebarProps> = ({
  open,
  onClose,
  docked = false,
  ...rest
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <>
      {/* Persistent quiet editorial rail on desktop (xl+) when not in focus mode */}
      {docked && (
        <aside
          data-art-exclusion
          aria-label="Writing outline and variants"
          className="hidden xl:flex h-full w-[256px] shrink-0 flex-col border-r border-subtle bg-surface/90 text-text-primary"
        >
          <OutlineContent {...rest} onClose={onClose} />
        </aside>
      )}

      {/* Slide-over drawer for smaller viewports or focus mode */}
      {open && (
        <div className={`fixed inset-0 z-40 flex ${docked ? 'xl:hidden' : ''}`}>
          <button
            type="button"
            aria-label="Close outline drawer"
            onClick={onClose}
            className="fixed inset-0 bg-app/85 backdrop-blur-[2px] transition-opacity duration-fast"
          />
          <aside
            data-art-exclusion
            aria-label="Writing outline and variants"
            className="relative z-10 flex h-full w-[300px] max-w-[85vw] flex-col border-r border-subtle bg-surface text-text-primary shadow-dialog"
          >
            <OutlineContent {...rest} onClose={onClose} onNavigate={onClose} />
          </aside>
        </div>
      )}
    </>
  );
};
