import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  ExternalLink,
  Film,
  Layers,
  MapPin,
  PenLine,
  Sparkles,
  User,
} from 'lucide-react';
import { STORY_STRUCTURE_LABELS } from '../../../../server/src/domain/story';
import type { FilmProject, VersionNode } from '../../types';
import type { ProjectSaveSnapshot } from '../../services/projectSaveState';
import type { ProjectJob } from '../activity/projectJobs';
import type { NodeState, NodeStatus } from '../canvas/graph/nodeStatus';
import { WritingTopBar, type TopWorkspaceTab } from '../writing/WritingTopBar';
import {
  buildScrollPipelineModel,
  type ScrollStageId,
} from './scrollPipelineModel';

interface ScrollPipelineWorkspaceProps {
  project: FilmProject;
  saveState: ProjectSaveSnapshot;
  projectJobs?: readonly ProjectJob[];
  onUpdateProject: (updated: FilmProject) => void;
  onSwitchWorkspace: (tab: TopWorkspaceTab) => void;
  onOpenNodeInCanvas: (nodeId: string) => void;
  onExitToProjects: () => void;
  onSelectProject: (project: FilmProject) => void;
  onSaveAs: () => void;
  onOpenProjectSettings: () => void;
  onOpenExport: () => void;
  onDeleteProject: () => void;
  onOpenNewProject: () => void;
  historyOpen: boolean;
  onHistoryChange: (open: boolean) => void;
  historyContent: React.ReactNode;
  onRetrySave: () => void;
}

const STAGE_META: Array<{ id: ScrollStageId; label: string; subtitle: string }> = [
  { id: 'idea', label: 'Idea', subtitle: 'Premise & payoff' },
  { id: 'story', label: 'Story & Look', subtitle: 'Synopsis, structure & style frames' },
  { id: 'assets', label: 'Cast & Locations', subtitle: 'Characters, sets & references' },
  { id: 'script', label: 'Script', subtitle: 'Scenes & dialogue' },
  { id: 'scenes', label: 'Scenes & Shots', subtitle: 'Previs & shot pipeline' },
  { id: 'assembly', label: 'Timeline & Export', subtitle: 'Readiness & delivery' },
];

const STATE_STYLES: Record<NodeState, { badge: string; dot: string }> = {
  empty: {
    badge: 'border-subtle bg-white/[0.03] text-text-muted',
    dot: 'bg-white/25',
  },
  draft: {
    badge: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
    dot: 'bg-sky-400',
  },
  approved: {
    badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    dot: 'bg-emerald-400',
  },
  stale: {
    badge: 'border-amber-500/35 bg-amber-500/12 text-amber-300',
    dot: 'bg-amber-400',
  },
  running: {
    badge: 'border-violet-500/35 bg-violet-500/15 text-violet-300',
    dot: 'bg-violet-400 animate-pulse',
  },
  failed: {
    badge: 'border-rose-500/35 bg-rose-500/15 text-rose-300',
    dot: 'bg-rose-400',
  },
};

function StatusBadge({ status }: { status?: NodeStatus }) {
  const resolved = status ?? { state: 'empty' as const, label: 'Empty' };
  const styles = STATE_STYLES[resolved.state];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${styles.badge}`}
    >
      <span className={`size-1.5 rounded-full ${styles.dot}`} aria-hidden="true" />
      <span>{resolved.label}</span>
    </span>
  );
}

function VariantPills({
  nodes,
  activeId,
  onSelect,
}: {
  nodes: VersionNode[];
  activeId?: string;
  onSelect: (id: string) => void;
}) {
  if (nodes.length <= 1) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Variants">
      {nodes.map((node, index) => {
        const isSelected = node.id === activeId;
        const label = node.variantLabel || node.title || `Variant ${index + 1}`;
        return (
          <button
            key={node.id}
            type="button"
            onClick={() => onSelect(node.id)}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
              isSelected
                ? 'border-white/30 bg-white/15 text-text-primary'
                : 'border-subtle bg-transparent text-text-muted hover:text-text-primary hover:bg-white/[0.05]'
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export const ScrollPipelineWorkspace: React.FC<ScrollPipelineWorkspaceProps> = ({
  project,
  saveState,
  projectJobs = [],
  onUpdateProject,
  onSwitchWorkspace,
  onOpenNodeInCanvas,
  onExitToProjects,
  onSelectProject,
  onSaveAs,
  onOpenProjectSettings,
  onOpenExport,
  onDeleteProject,
  onOpenNewProject,
  historyOpen,
  onHistoryChange,
  historyContent,
  onRetrySave,
}) => {
  const [selectedIdeaId, setSelectedIdeaId] = useState<string | null>(null);
  const [selectedTreatmentId, setSelectedTreatmentId] = useState<string | null>(null);
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(
    () => project.activeStoryId ?? null,
  );
  const [selectedScriptId, setSelectedScriptId] = useState<string | null>(
    () => project.activeScriptId ?? null,
  );
  const [stepMode, setStepMode] = useState(false);
  const [activeStage, setActiveStage] = useState<ScrollStageId>('idea');
  const [expandedScenes, setExpandedScenes] = useState<Record<string, boolean>>({});
  const [expandedScriptScenes, setExpandedScriptScenes] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (project.activeStoryId) setSelectedStoryId(project.activeStoryId);
  }, [project.activeStoryId]);

  useEffect(() => {
    if (project.activeScriptId) setSelectedScriptId(project.activeScriptId);
  }, [project.activeScriptId]);

  const model = useMemo(
    () =>
      buildScrollPipelineModel(project, projectJobs, {
        ideaId: selectedIdeaId,
        treatmentId: selectedTreatmentId,
        storyId: selectedStoryId,
        scriptId: selectedScriptId,
      }),
    [project, projectJobs, selectedIdeaId, selectedTreatmentId, selectedStoryId, selectedScriptId],
  );

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Record<ScrollStageId, HTMLElement | null>>({
    idea: null,
    story: null,
    assets: null,
    script: null,
    scenes: null,
    assembly: null,
  });

  const scrollToStage = useCallback((stageId: ScrollStageId) => {
    const el = sectionRefs.current[stageId];
    if (!el) return;
    setActiveStage(stageId);
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        const top = visible[0];
        const stageId = top?.target.getAttribute('data-scroll-stage') as ScrollStageId | null;
        if (stageId) {
          setActiveStage(stageId);
        }
      },
      {
        root,
        threshold: [0.25, 0.55],
        rootMargin: '-10% 0px -35% 0px',
      },
    );

    for (const meta of STAGE_META) {
      const el = sectionRefs.current[meta.id];
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!stepMode) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const idx = STAGE_META.findIndex((s) => s.id === activeStage);
      if (idx === -1) return;
      const nextIdx =
        event.key === 'ArrowDown'
          ? Math.min(STAGE_META.length - 1, idx + 1)
          : Math.max(0, idx - 1);
      scrollToStage(STAGE_META[nextIdx].id);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [stepMode, activeStage, scrollToStage]);

  const stageStatuses: Record<ScrollStageId, NodeStatus | undefined> = {
    idea: model.ideaStatus,
    story: model.storyStatus,
    assets: model.assetsStatus,
    script: model.scriptStatus,
    scenes: model.scenesStatus,
    assembly: model.assemblyStatus,
  };

  const stepIndex = STAGE_META.findIndex((s) => s.id === activeStage);

  const sectionCardClass = stepMode
    ? 'snap-start min-h-[calc(100vh-8rem)] flex flex-col justify-center py-6'
    : 'py-6';

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0a0a0a] text-text-primary">
      <WritingTopBar
        project={project}
        saveState={saveState}
        activeTab="scroll"
        onSwitchWorkspace={onSwitchWorkspace}
        onExitToProjects={onExitToProjects}
        onUpdateProject={onUpdateProject}
        onSelectProject={onSelectProject}
        onSaveAs={onSaveAs}
        onOpenProjectSettings={onOpenProjectSettings}
        onOpenExport={onOpenExport}
        onDeleteProject={onDeleteProject}
        onOpenNewProject={onOpenNewProject}
        historyOpen={historyOpen}
        onHistoryChange={onHistoryChange}
        historyContent={historyContent}
        onRetrySave={onRetrySave}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Sticky Left Stage Rail */}
        <aside
          aria-label="Pipeline stages"
          className="hidden w-64 shrink-0 flex-col justify-between border-r border-subtle bg-[#0d0d0d] px-4 py-6 lg:flex"
        >
          <div className="space-y-1.5">
            <div className="mb-3 flex items-center justify-between px-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Pipeline Flow
              </span>
              <span className="text-[11px] text-text-muted">
                {stepIndex + 1} / {STAGE_META.length}
              </span>
            </div>

            {STAGE_META.map((stage, index) => {
              const isCurrent = activeStage === stage.id;
              const status = stageStatuses[stage.id];
              const dotClass = STATE_STYLES[status?.state ?? 'empty'].dot;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => scrollToStage(stage.id)}
                  className={`flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left transition ${
                    isCurrent
                      ? 'bg-white/[0.08] text-text-primary'
                      : 'text-text-muted hover:bg-white/[0.04] hover:text-text-primary'
                  }`}
                >
                  <span className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border border-subtle text-[10px] font-medium">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium">{stage.label}</span>
                      <span className={`size-1.5 shrink-0 rounded-full ${dotClass}`} />
                    </div>
                    <p className="truncate text-[11px] text-text-muted">{stage.subtitle}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="space-y-2 border-t border-subtle pt-4">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs text-text-muted">Scroll Mode</span>
              <div className="flex rounded-md border border-subtle bg-white/[0.03] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setStepMode(false)}
                  className={`rounded px-2 py-0.5 transition ${
                    !stepMode ? 'bg-white/15 font-medium text-text-primary' : 'text-text-muted'
                  }`}
                >
                  Continuous
                </button>
                <button
                  type="button"
                  onClick={() => setStepMode(true)}
                  className={`rounded px-2 py-0.5 transition ${
                    stepMode ? 'bg-white/15 font-medium text-text-primary' : 'text-text-muted'
                  }`}
                >
                  Step
                </button>
              </div>
            </div>

            {stepMode && (
              <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-text-muted">
                <span>Use ↑ / ↓ keys</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous step"
                    disabled={stepIndex <= 0}
                    onClick={() => scrollToStage(STAGE_META[Math.max(0, stepIndex - 1)].id)}
                    className="rounded border border-subtle p-1 hover:bg-white/[0.06] disabled:opacity-40"
                  >
                    <ArrowUp className="size-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next step"
                    disabled={stepIndex >= STAGE_META.length - 1}
                    onClick={() =>
                      scrollToStage(STAGE_META[Math.min(STAGE_META.length - 1, stepIndex + 1)].id)
                    }
                    className="rounded border border-subtle p-1 hover:bg-white/[0.06] disabled:opacity-40"
                  >
                    <ArrowDown className="size-3" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Main Scrolled Pipeline */}
        <main
          ref={scrollContainerRef}
          className={`flex-1 overflow-y-auto px-4 sm:px-8 lg:px-12 ${
            stepMode ? 'snap-y snap-mandatory scroll-smooth' : 'scroll-smooth'
          }`}
        >
          <div className="mx-auto max-w-4xl pb-24">
            {/* Compact mobile stage bar */}
            <div className="sticky top-0 z-10 -mx-4 mb-2 flex items-center gap-1.5 overflow-x-auto border-b border-subtle bg-[#0a0a0a]/90 px-4 py-2.5 backdrop-blur lg:hidden">
              {STAGE_META.map((stage, idx) => (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => scrollToStage(stage.id)}
                  className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                    activeStage === stage.id
                      ? 'border-white/30 bg-white/15 text-text-primary'
                      : 'border-subtle text-text-muted'
                  }`}
                >
                  {idx + 1}. {stage.label}
                </button>
              ))}
            </div>

            {/* 1. IDEA */}
            <section
              ref={(el) => {
                sectionRefs.current.idea = el;
              }}
              data-scroll-stage="idea"
              className={sectionCardClass}
            >
              <div className="rounded-2xl border border-subtle bg-[#111111] p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-subtle pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        01 · Idea
                      </span>
                      <StatusBadge status={model.ideaStatus} />
                    </div>
                    <h2 className="text-lg font-semibold text-text-primary">
                      {model.idea?.title || 'Core Premise'}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <VariantPills
                      nodes={model.ideas}
                      activeId={model.idea?.id}
                      onSelect={setSelectedIdeaId}
                    />
                    <button
                      type="button"
                      onClick={() => onSwitchWorkspace('write')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-text-primary hover:bg-white/[0.08]"
                    >
                      <PenLine className="size-3.5 text-text-muted" />
                      <span>Edit in Write</span>
                    </button>
                    {model.idea && (
                      <button
                        type="button"
                        onClick={() => onOpenNodeInCanvas(model.idea!.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-text-muted hover:text-text-primary hover:bg-white/[0.08]"
                      >
                        <ExternalLink className="size-3.5" />
                        <span>Canvas</span>
                      </button>
                    )}
                  </div>
                </div>

                {model.idea ? (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted">
                        Logline / Pitch
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-text-primary">
                        {model.idea.artifacts?.logLine ||
                          model.idea.artifacts?.pitch ||
                          model.idea.prompt ||
                          'No logline written yet.'}
                      </p>
                    </div>
                    {model.idea.artifacts?.dramaticQuestion && (
                      <div>
                        <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted">
                          Dramatic Question
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-text-primary">
                          {model.idea.artifacts.dramaticQuestion}
                        </p>
                      </div>
                    )}
                    {model.idea.artifacts?.payoff && (
                      <div>
                        <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted">
                          Ending Payoff
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-text-primary">
                          {model.idea.artifacts.payoff}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-text-muted">
                    No Idea node yet. Start in Write or Canvas to define the premise.
                  </p>
                )}
              </div>
            </section>

            {/* 2. STORY & LOOK */}
            <section
              ref={(el) => {
                sectionRefs.current.story = el;
              }}
              data-scroll-stage="story"
              className={sectionCardClass}
            >
              <div className="rounded-2xl border border-subtle bg-[#111111] p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-subtle pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        02 · Story & Look
                      </span>
                      <StatusBadge status={model.storyStatus} />
                    </div>
                    <h2 className="text-lg font-semibold text-text-primary">
                      {model.story?.title || 'Narrative Spine'}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <VariantPills
                      nodes={model.stories}
                      activeId={model.story?.id}
                      onSelect={(id) => {
                        setSelectedStoryId(id);
                        onUpdateProject({ ...project, activeStoryId: id });
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => onSwitchWorkspace('write')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-text-primary hover:bg-white/[0.08]"
                    >
                      <PenLine className="size-3.5 text-text-muted" />
                      <span>Edit in Write</span>
                    </button>
                    {model.story && (
                      <button
                        type="button"
                        onClick={() => onOpenNodeInCanvas(model.story!.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-text-muted hover:text-text-primary hover:bg-white/[0.08]"
                      >
                        <ExternalLink className="size-3.5" />
                        <span>Canvas</span>
                      </button>
                    )}
                  </div>
                </div>

                {model.story ? (
                  <div className="mt-4 space-y-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                      {model.story.artifacts?.structure && (
                        <span className="rounded-md border border-subtle bg-white/[0.03] px-2 py-0.5 text-text-primary">
                          {STORY_STRUCTURE_LABELS[model.story.artifacts.structure] ??
                            model.story.artifacts.structure}
                        </span>
                      )}
                      {model.story.artifacts?.angle && (
                        <span>Angle: {model.story.artifacts.angle}</span>
                      )}
                    </div>
                    <p className="whitespace-pre-line text-sm leading-relaxed text-text-primary">
                      {model.story.artifacts?.synopsis ||
                        model.story.prompt ||
                        'No synopsis written yet.'}
                    </p>
                    {model.story.artifacts?.payoff && (
                      <div className="rounded-lg border border-subtle bg-white/[0.02] p-3">
                        <span className="text-[11px] font-medium uppercase tracking-wider text-text-muted">
                          Ending Payoff
                        </span>
                        <p className="mt-1 text-xs text-text-primary">
                          {model.story.artifacts.payoff}
                        </p>
                      </div>
                    )}

                    {/* Folded Visual Look & Style Frames (Treatment) */}
                    {model.treatment && (
                      <div className="rounded-xl border border-subtle bg-white/[0.02] p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                              Visual Look & Style Frames
                            </span>
                            <StatusBadge status={model.treatmentStatus} />
                          </div>
                          <div className="flex items-center gap-2">
                            <VariantPills
                              nodes={model.treatments}
                              activeId={model.treatment.id}
                              onSelect={setSelectedTreatmentId}
                            />
                            <button
                              type="button"
                              onClick={() => onOpenNodeInCanvas(model.treatment!.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-subtle px-2 py-1 text-[11px] text-text-muted hover:text-text-primary hover:bg-white/[0.06]"
                            >
                              <ExternalLink className="size-3" />
                              <span>Treatment</span>
                            </button>
                          </div>
                        </div>

                        {model.treatmentSummary && (
                          <p className="text-xs leading-relaxed text-text-muted">
                            {model.treatmentSummary}
                          </p>
                        )}

                        {Boolean(model.treatment.styleFrames?.length) && (
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {model.treatment.styleFrames!.slice(0, 4).map((frame) => (
                              <div
                                key={frame.id}
                                className="overflow-hidden rounded-lg border border-subtle bg-black/40"
                              >
                                {frame.path ? (
                                  <img
                                    src={frame.path}
                                    alt={frame.prompt || 'Style frame'}
                                    className="aspect-video w-full object-cover"
                                  />
                                ) : (
                                  <div className="flex aspect-video items-center justify-center text-[11px] text-text-muted">
                                    No image
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-text-muted">
                    No Story variant yet. Create one in Write or Canvas.
                  </p>
                )}
              </div>
            </section>

            {/* 3. CAST & LOCATIONS (ASSETS) */}
            <section
              ref={(el) => {
                sectionRefs.current.assets = el;
              }}
              data-scroll-stage="assets"
              className={sectionCardClass}
            >
              <div className="rounded-2xl border border-subtle bg-[#111111] p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-subtle pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        03 · Cast & Locations
                      </span>
                      <StatusBadge status={model.assetsStatus} />
                    </div>
                    <h2 className="text-lg font-semibold text-text-primary">
                      Characters, Sets & Reference Assets
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSwitchWorkspace('canvas')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-text-muted hover:text-text-primary hover:bg-white/[0.08]"
                  >
                    <Layers className="size-3.5" />
                    <span>Manage in Canvas</span>
                  </button>
                </div>

                {model.characters.length > 0 || model.locations.length > 0 || model.otherAssets.length > 0 ? (
                  <div className="mt-4 space-y-4">
                    {model.characters.length > 0 && (
                      <div>
                        <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-text-muted">
                          Cast ({model.characters.length})
                        </div>
                        <div className="grid gap-2.5 sm:grid-cols-3">
                          {model.characters.map(({ asset, previewPath, hasVoice }) => (
                            <div
                              key={asset.id}
                              className="flex items-center gap-3 rounded-xl border border-subtle bg-white/[0.02] p-3"
                            >
                              {previewPath ? (
                                <img
                                  src={previewPath}
                                  alt={asset.name}
                                  className="size-10 shrink-0 rounded-lg object-cover"
                                />
                              ) : (
                                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-subtle bg-white/[0.04]">
                                  <User className="size-4 text-text-muted" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-text-primary">
                                  {asset.name}
                                </div>
                                <div className="truncate text-[11px] text-text-muted">
                                  {hasVoice ? 'Voice set' : 'No voice'}
                                  {asset.coreDescription ? ` · ${asset.coreDescription}` : ''}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {model.locations.length > 0 && (
                      <div>
                        <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-text-muted">
                          Locations ({model.locations.length})
                        </div>
                        <div className="grid gap-2.5 sm:grid-cols-3">
                          {model.locations.map(({ asset, previewPath }) => (
                            <div
                              key={asset.id}
                              className="flex items-center gap-3 rounded-xl border border-subtle bg-white/[0.02] p-3"
                            >
                              {previewPath ? (
                                <img
                                  src={previewPath}
                                  alt={asset.name}
                                  className="size-10 shrink-0 rounded-lg object-cover"
                                />
                              ) : (
                                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-subtle bg-white/[0.04]">
                                  <MapPin className="size-4 text-text-muted" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-text-primary">
                                  {asset.name}
                                </div>
                                {asset.coreDescription && (
                                  <div className="truncate text-[11px] text-text-muted">
                                    {asset.coreDescription}
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-text-muted">
                    No characters or location assets yet. Add them from the Asset Library in Canvas or via Script speakers.
                  </p>
                )}
              </div>
            </section>

            {/* 4. SCRIPT */}
            <section
              ref={(el) => {
                sectionRefs.current.script = el;
              }}
              data-scroll-stage="script"
              className={sectionCardClass}
            >
              <div className="rounded-2xl border border-subtle bg-[#111111] p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-subtle pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        04 · Script
                      </span>
                      <StatusBadge status={model.scriptStatus} />
                    </div>
                    <h2 className="text-lg font-semibold text-text-primary">
                      {model.script?.title || 'Screenplay'} ({model.scriptScenes.length} scene
                      {model.scriptScenes.length === 1 ? '' : 's'})
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <VariantPills
                      nodes={model.scripts}
                      activeId={model.script?.id}
                      onSelect={(id) => {
                        setSelectedScriptId(id);
                        onUpdateProject({ ...project, activeScriptId: id });
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => onSwitchWorkspace('write')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-text-primary hover:bg-white/[0.08]"
                    >
                      <PenLine className="size-3.5 text-text-muted" />
                      <span>Edit Script</span>
                    </button>
                    {model.script && (
                      <button
                        type="button"
                        onClick={() => onOpenNodeInCanvas(model.script!.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-text-muted hover:text-text-primary hover:bg-white/[0.08]"
                      >
                        <ExternalLink className="size-3.5" />
                        <span>Canvas</span>
                      </button>
                    )}
                  </div>
                </div>

                {model.scriptScenes.length > 0 ? (
                  <div className="mt-4 divide-y divide-subtle rounded-xl border border-subtle bg-white/[0.02]">
                    {model.scriptScenes.map((scene, index) => {
                      const isExpanded = Boolean(expandedScriptScenes[scene.id]);
                      const beats = scene.elements ?? [];
                      return (
                        <div key={scene.id} className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedScriptScenes((prev) => ({
                                ...prev,
                                [scene.id]: !prev[scene.id],
                              }))
                            }
                            className="flex w-full items-center justify-between gap-3 text-left"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              {isExpanded ? (
                                <ChevronDown className="size-4 shrink-0 text-text-muted" />
                              ) : (
                                <ChevronRight className="size-4 shrink-0 text-text-muted" />
                              )}
                              <span className="truncate font-mono text-xs font-semibold uppercase tracking-wide text-text-primary">
                                {index + 1}. {scene.slugline || 'UNTITLED SCENE'}
                              </span>
                            </div>
                            <span className="shrink-0 text-[11px] text-text-muted">
                              {beats.length} beat{beats.length === 1 ? '' : 's'}
                            </span>
                          </button>

                          {isExpanded && beats.length > 0 && (
                            <div className="mt-3 space-y-2 border-l border-subtle pl-6 text-xs">
                              {beats.map((beat) => (
                                <div key={beat.id} className="leading-relaxed">
                                  {beat.kind === 'dialogue' ? (
                                    <div>
                                      <span className="font-semibold uppercase tracking-wider text-text-muted">
                                        {beat.speaker || 'SPEAKER'}
                                        {beat.delivery ? ` (${beat.delivery})` : ''}:{' '}
                                      </span>
                                      <span className="text-text-primary">{beat.line}</span>
                                    </div>
                                  ) : beat.kind === 'action' ? (
                                    <p className="text-text-muted">{beat.description}</p>
                                  ) : beat.kind === 'cue' ? (
                                    <p className="italic text-amber-300/80">
                                      [{beat.cueType}: {beat.description}]
                                    </p>
                                  ) : (
                                    <p className="italic text-text-muted">
                                      [Silence{beat.beatNote ? `: ${beat.beatNote}` : ''}]
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-text-muted">
                    No screenplay scenes yet. Open Write to draft scenes and dialogue.
                  </p>
                )}
              </div>
            </section>

            {/* 5. SCENES & SHOTS */}
            <section
              ref={(el) => {
                sectionRefs.current.scenes = el;
              }}
              data-scroll-stage="scenes"
              className={sectionCardClass}
            >
              <div className="rounded-2xl border border-subtle bg-[#111111] p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-subtle pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        05 · Scenes, Previs & Shots
                      </span>
                      <StatusBadge status={model.scenesStatus} />
                    </div>
                    <h2 className="text-lg font-semibold text-text-primary">
                      Production Breakdown ({model.scenes.length} scene
                      {model.scenes.length === 1 ? '' : 's'})
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSwitchWorkspace('canvas')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-text-muted hover:text-text-primary hover:bg-white/[0.08]"
                  >
                    <Layers className="size-3.5" />
                    <span>Open Canvas</span>
                  </button>
                </div>

                {model.scenes.length > 0 ? (
                  <div className="mt-4 space-y-3">
                    {model.scenes.map((item) => {
                      const isExpanded = expandedScenes[item.sceneNode.id] ?? true;
                      return (
                        <div
                          key={item.sceneNode.id}
                          className="rounded-xl border border-subtle bg-white/[0.02] p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedScenes((prev) => ({
                                  ...prev,
                                  [item.sceneNode.id]: !isExpanded,
                                }))
                              }
                              className="flex items-center gap-2 text-left"
                            >
                              {isExpanded ? (
                                <ChevronDown className="size-4 text-text-muted" />
                              ) : (
                                <ChevronRight className="size-4 text-text-muted" />
                              )}
                              <span className="text-sm font-semibold text-text-primary">
                                {item.sceneNode.title}
                              </span>
                              <StatusBadge status={item.status} />
                            </button>

                            <div className="flex items-center gap-2">
                              {item.previsNode && (
                                <button
                                  type="button"
                                  onClick={() => onOpenNodeInCanvas(item.previsNode!.id)}
                                  className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-text-primary hover:bg-white/[0.08]"
                                >
                                  <Sparkles className="size-3 text-text-muted" />
                                  <span>
                                    Previs · {item.previsStatus?.label ?? 'Open'}
                                  </span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onOpenNodeInCanvas(item.sceneNode.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-subtle px-2 py-1 text-[11px] text-text-muted hover:text-text-primary hover:bg-white/[0.06]"
                              >
                                <ExternalLink className="size-3" />
                                <span>Scene</span>
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="mt-3">
                              {item.shots.length > 0 ? (
                                <div className="grid gap-2 sm:grid-cols-2">
                                  {item.shots.map((shot) => (
                                    <button
                                      key={shot.node.id}
                                      type="button"
                                      onClick={() => onOpenNodeInCanvas(shot.node.id)}
                                      className="flex items-center justify-between gap-3 rounded-lg border border-subtle bg-[#0d0d0d] px-3 py-2 text-left transition hover:border-white/25 hover:bg-white/[0.04]"
                                    >
                                      <div className="min-w-0">
                                        <div className="truncate text-xs font-medium text-text-primary">
                                          {shot.node.title}
                                        </div>
                                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-text-muted">
                                          {shot.node.plannedDurationSec !== undefined && (
                                            <span>{shot.node.plannedDurationSec} s</span>
                                          )}
                                          <span>{shot.status.label}</span>
                                        </div>
                                      </div>

                                      {/* 4 pipeline dots: Sketch · Camera · Keyframe · Take */}
                                      <div
                                        className="flex shrink-0 items-center gap-1"
                                        title="Sketch · Camera · Keyframe · Take"
                                      >
                                        {(
                                          [
                                            ['Sketch', shot.dots.sketch],
                                            ['Camera', shot.dots.camera],
                                            ['Keyframe', shot.dots.keyframe],
                                            ['Take', shot.dots.take],
                                          ] as const
                                        ).map(([dotLabel, done]) => (
                                          <span
                                            key={dotLabel}
                                            title={`${dotLabel}: ${done ? 'Ready' : 'Missing'}`}
                                            className={`size-2 rounded-full ${
                                              done ? 'bg-emerald-400' : 'bg-white/15'
                                            }`}
                                          />
                                        ))}
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-text-muted">
                                  No shots created for this scene yet.
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-text-muted">
                    No Scene nodes yet. Scenes are created from your Script or directly on the Canvas.
                  </p>
                )}
              </div>
            </section>

            {/* 6. TIMELINE & EXPORT */}
            <section
              ref={(el) => {
                sectionRefs.current.assembly = el;
              }}
              data-scroll-stage="assembly"
              className={sectionCardClass}
            >
              <div className="rounded-2xl border border-subtle bg-[#111111] p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-subtle pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        06 · Timeline & Export
                      </span>
                      <StatusBadge status={model.assemblyStatus} />
                    </div>
                    <h2 className="text-lg font-semibold text-text-primary">
                      Assembly & Delivery
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSwitchWorkspace('edit')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-white/15"
                    >
                      <Clapperboard className="size-3.5" />
                      <span>Open in Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={onOpenExport}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-white/[0.08]"
                    >
                      <Film className="size-3.5 text-text-muted" />
                      <span>Export</span>
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-subtle bg-white/[0.02] p-4">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted">
                      Readiness Checks
                    </div>
                    <p className="mt-1 text-sm text-text-primary">
                      {model.readiness.blockerCount === 0 && model.readiness.warningCount === 0
                        ? 'All readiness checks passed.'
                        : `${model.readiness.blockerCount} blocker${
                            model.readiness.blockerCount === 1 ? '' : 's'
                          }, ${model.readiness.warningCount} warning${
                            model.readiness.warningCount === 1 ? '' : 's'
                          }`}
                    </p>
                  </div>
                  <div className="rounded-xl border border-subtle bg-white/[0.02] p-4">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted">
                      Timeline Workspace
                    </div>
                    <p className="mt-1 text-xs text-text-muted">
                      Switch to Edit to assemble takes, adjust audio stems, and render the final cut.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
};
