import { useHudDraft } from '../graph/HudDraftContext';
import { findSceneScript, useScreenplayNavigation } from './ScreenplayNavigation';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  Square,
  Loader2,
  Play,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { TableReadControls } from './TableReadControls';
import { isCurrentLineTake, resolveLineVoiceSettings, selectedLineTake } from '../../../../../server/src/domain/voiceContracts';
import { playClip, startAudition } from '../../../services/audioAudition';
import { apiJson, projectRevision } from '../../../services/api';
import { toast } from '../../../services/toastService';
import type {
  FilmProject,
  ProjectAsset,
  VersionNode,
  VoiceLineCue,
} from '../../../types';
import { VoiceTakeStatus, voiceTakeStatus } from './VoiceTakeStatus';
import { Button, IconButton } from '../../ui/button';
import { OutputRating, TraceLink } from '../../ui/generation-feedback';
import { cn } from '../../ui/cn';

export interface VoiceFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  focusBeatId?: string;
}

export function VoiceFloatingHud(props: VoiceFloatingHudProps) {
  const controller = props.node.voiceController;
  if (!controller || controller.source.mode !== 'linked-scene') {
    return <section className="space-y-2 rounded-xl border border-subtle bg-surface p-4 text-sm">
      <p>Open Voice from a Scene to work on its dialogue.</p>
      <Button size="sm" variant="secondary" onClick={props.onClose}>Close</Button>
    </section>;
  }
  return <SceneVoiceEditor {...props} controller={controller} />;
}

function SceneVoiceEditor({
  node,
  project,
  onUpdateProject,
  onClose,
  focusBeatId,
  controller,
}: VoiceFloatingHudProps & { controller: NonNullable<VersionNode['voiceController']> }) {
  const navigation = useScreenplayNavigation();
  const voiceBody = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!focusBeatId) return;
    const line = voiceBody.current?.querySelector<HTMLElement>(`[data-voice-beat="${CSS.escape(focusBeatId)}"]`);
    line?.scrollIntoView({ block: 'nearest' });
    line?.focus({ preventScroll: true });
  }, [focusBeatId]);
  const [generatingLineId, setGeneratingLineId] = useState<string | null>(null);
  const [newTakeId, setNewTakeId] = useState<string>();
  useLayoutEffect(() => {
    if (!newTakeId) return;
    const take = voiceBody.current?.querySelector<HTMLElement>(`[data-voice-take="${CSS.escape(newTakeId)}"]`);
    take?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [newTakeId]);
  type LinePatch = { characterAssetId?: string | null; selectedTakeId?: string; settingsOverride?: { directionText: string } | null };
  const [drafts, setDrafts] = useState<Record<string, LinePatch>>({});
  const [applying, setApplying] = useState(false);
  const hasDraft = Object.keys(drafts).length > 0;
  const stageLine = (id: string, patch: LinePatch) => {
    setDrafts((previous) => ({ ...previous, [id]: { ...previous[id], ...patch } }));
  };
  const [playingTakeId, setPlayingTakeId] = useState<string | null>(null);
  const audition = useRef<AbortController | undefined>(undefined);

  const characterAssets = useMemo<ProjectAsset[]>(
    () =>
      Object.values(project.assets ?? {}).filter((a) => a.category === 'character'),
    [project.assets],
  );

  useEffect(() => () => audition.current?.abort(), []);
  const handlePlaySingleTake = async (takeId: string, audioUrl: string) => {
    const run = startAudition();
    audition.current = run;
    setPlayingTakeId(takeId);
    try {
      await playClip(`/api/projects/${project.id}/media/${audioUrl.split('/').map(encodeURIComponent).join('/')}`, run.signal);
    } catch {
      if (!run.signal.aborted) toast.error('Could not audition this take.');
    } finally {
      if (audition.current === run) setPlayingTakeId(null);
    }
  };

  const applyDrafts = async () => {
    if (applying || generatingLineId) return false;
    setApplying(true);
    try {
      for (const [lineId, patch] of Object.entries(drafts)) {
        const directionText = patch.settingsOverride?.directionText.trim();
        const res = await apiJson<{ project: FilmProject }>(
          `/api/projects/${project.id}/voice-nodes/${node.id}/lines/${lineId}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              revision: projectRevision(project.id) || project.revision || 0,
              ...patch,
              ...(patch.settingsOverride !== undefined && { settingsOverride: directionText ? { directionText } : null }),
            }),
          },
        );
        onUpdateProject(res.project);
        setDrafts((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => id !== lineId)));
      }
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update dialogue lines');
      return false;
    } finally {
      setApplying(false);
    }
  };

  useHudDraft(hasDraft, applyDrafts);

  const generateLine = async (lineId: string) => {
    setGeneratingLineId(lineId);
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}/lines/${lineId}/generate`,
        {
          method: 'POST',
          errorToast: false,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: projectRevision(project.id) || project.revision || 0 }),
        },
      );
      onUpdateProject(res.project);
      const take = res.project.nodes[node.id]?.voiceController?.lines?.find((line) => line.id === lineId)?.takes.at(-1);
      setNewTakeId(take?.id);
    } finally {
      setGeneratingLineId(null);
    }
  };

  const handleGenerateLine = async (lineId: string) => {
    try {
      await generateLine(lineId);
      toast.success('Generated voice take');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Voice synthesis failed');
    }
  };

  const handleDeleteLineTake = async (lineId: string, takeId: string) => {
    try {
      const res = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/${node.id}/lines/${lineId}/takes/${takeId}`,
        { method: 'DELETE' },
      );
      onUpdateProject(res.project);
      toast.success('Deleted voice take');
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to delete take');
    }
  };

  const lines: VoiceLineCue[] = controller.lines ?? [];
  const dialogueLines = lines.filter((l) => l.kind === 'dialogue');
  const currentTake = (line: VoiceLineCue) => isCurrentLineTake(
    line, resolveLineVoiceSettings(controller.settings, line, project.assets),
  );
  const readyCount = dialogueLines.filter(currentTake).length;
  const source = controller.source;
  const scene = source.mode === 'linked-scene' ? project.nodes[source.sceneNodeId] : undefined;
  const script = findSceneScript(project, scene);
  const screenplayScene = script?.artifacts.scenes?.find((entry) => entry.id === scene?.artifacts.scriptSceneId);
  const readScenes = screenplayScene ? [screenplayScene] : [];

  return (
    <div
      data-testid="voice-floating-hud"
      className="w-[460px] max-w-[calc(100vw-2rem)] max-h-[82vh] flex flex-col overflow-hidden rounded-2xl border border-subtle bg-surface text-text-primary shadow-dialog z-40"
    >
      {/* Sticky Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 border-b border-subtle bg-surface/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-subtle bg-card text-text-primary">
            <AudioLines className="size-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{node.title}</p>
            <p className="font-mono text-[11px] text-text-muted">
              Scene Dialogue · {readyCount}/{dialogueLines.length} lines ready
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <IconButton label="Close voice HUD" size="icon-sm" variant="quiet" onClick={onClose}>
            <X className="size-3.5" />
          </IconButton>
        </div>
      </div>

      {!screenplayScene && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-2.5">
          <p role="status" className="text-xs text-text-muted">The linked screenplay scene is unavailable.</p>
          {navigation && scene && <Button size="sm" variant="quiet"
            onClick={() => navigation.openEditor(scene.id)}>Open Scene</Button>}
        </div>
      )}

      <div ref={voiceBody} data-inspector-scroll className="min-h-0 flex-1 overflow-y-auto px-4">
        {lines.length === 0 ? (
          <p className="py-6 text-sm text-text-muted">Add dialogue in Script to create voice takes.</p>
        ) : (
          <ol aria-label="Dialogue in screenplay order" className="divide-y divide-subtle">
            {lines.map((line) => {
              if (line.kind === 'silence') {
                return <li key={line.id} className="flex items-center gap-2 py-2 text-xs text-text-muted">
                  <VoiceTakeStatus state="pause" />
                  <span>Pause</span>
                  <span className="ml-auto tabular-nums">{(line.pauseSec ?? 1.5).toFixed(1)}s</span>
                </li>;
              }

              const activeTake = selectedLineTake(line);
              const effective = resolveLineVoiceSettings(controller.settings, line, project.assets);
              const state = voiceTakeStatus(line, effective);
              const isGenerating = generatingLineId === line.id;
              const canEditScript = navigation && script && screenplayScene && screenplayScene.elements.some(
                (beat) => beat.id === line.elementId && beat.kind === 'dialogue',
              );
              return (
                <li key={line.id} data-voice-beat={line.elementId}
                  tabIndex={focusBeatId === line.elementId ? -1 : undefined}
                  className="space-y-2.5 py-3.5 focus-visible:outline focus-visible:outline-focus">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <VoiceTakeStatus state={state} />
                        <span className="break-words text-xs font-semibold">{line.characterName ?? 'Speaker'}</span>
                      </div>
                      {line.parenthetical && <p className="mt-1 text-xs italic text-text-muted">{line.parenthetical}</p>}
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{line.text}</p>
                    </div>
                    {canEditScript && <Button size="sm" variant="quiet" className="shrink-0"
                      onClick={() => navigation.openScript({
                        scriptNodeId: script.id, sceneId: screenplayScene.id, beatId: line.elementId, edit: true,
                      })}>Edit in Script</Button>}
                  </div>

                  <div className="flex flex-wrap items-end gap-2">
                    <label className="grid min-w-0 flex-[2_1_8rem] gap-1 text-xs text-text-muted">
                      Delivery override
                      <input placeholder="e.g. Softly"
                        value={drafts[line.id]?.settingsOverride !== undefined
                          ? drafts[line.id].settingsOverride?.directionText ?? '' : line.settingsOverride?.directionText ?? ''}
                        disabled={applying || !!generatingLineId} maxLength={1000}
                        onChange={(event) => stageLine(line.id, { settingsOverride: { directionText: event.target.value } })}
                        className="h-7 w-full min-w-0 rounded-md border border-subtle bg-surface px-2 text-text-primary" />
                    </label>
                    <label className="grid min-w-0 flex-[1_1_6.5rem] gap-1 text-xs text-text-muted">
                      Character voice
                      <select value={(drafts[line.id]?.characterAssetId !== undefined ? drafts[line.id].characterAssetId : line.characterAssetId) ?? ''}
                        title={effective.voiceId} disabled={characterAssets.length === 0 || applying || !!generatingLineId}
                        onChange={(event) => stageLine(line.id, { characterAssetId: event.target.value || null })}
                        className="h-7 w-full min-w-0 truncate rounded-md border border-subtle bg-surface px-2 text-text-primary disabled:text-text-muted">
                        <option value="">Default voice</option>
                        {characterAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
                      </select>
                    </label>
                    <Button size="sm" variant="secondary" className="ml-auto shrink-0"
                      disabled={!screenplayScene || !!generatingLineId || applying || hasDraft}
                      onClick={() => void handleGenerateLine(line.id)}>
                      {isGenerating ? <Loader2 className="animate-spin" /> : <Sparkles />}
                      {isGenerating ? 'Generating…' : line.takes.length ? 'New take' : 'Generate take'}
                    </Button>
                  </div>

                  {line.takes.length > 0 && (
                    <ul aria-label="Takes" className="divide-y divide-subtle rounded-lg bg-card px-2">
                      {line.takes.map((take) => {
                        const isSelected = (drafts[line.id]?.selectedTakeId ?? activeTake?.id) === take.id;
                        const isPlaying = playingTakeId === take.id;
                        return (
                          <li key={take.id} data-voice-take={take.id}
                            className={cn('flex min-w-0 items-center gap-2 py-1 text-xs', isPlaying && 'text-primary')}>
                            <IconButton size="icon-sm" variant="quiet" label={`${isPlaying ? 'Stop' : 'Play'} ${take.label}`}
                              onClick={() => isPlaying ? audition.current?.abort() : void handlePlaySingleTake(take.id, take.audioUrl)}>
                              {isPlaying ? <Square /> : <Play />}
                            </IconButton>
                            <div className="min-w-0 flex-1">
                              <span className="block truncate font-medium" title={take.label}>{take.label}</span>
                              <span className="text-text-muted tabular-nums">
                                {take.durationSec.toFixed(1)}s
                                {!isCurrentLineTake(line, effective, take) && ' · Outdated'}
                                {take.id === newTakeId && <span role="status"> · New</span>}
                              </span>
                            </div>
                            {take.traceId && (
                              <span className="flex items-center gap-1 shrink-0">
                                <OutputRating
                                  projectId={project.id}
                                  output={{ kind: 'voiceTake', id: take.id, traceId: take.traceId }}
                                  compact
                                />
                                <TraceLink traceId={take.traceId} projectId={project.id} />
                              </span>
                            )}
                            {isSelected ? <span className="flex items-center gap-1 text-text-muted">
                              <Check className="size-3" aria-hidden="true" /> Selected
                            </span> : <Button size="sm" variant="quiet" aria-label={`Select ${take.label}`} disabled={applying || !!generatingLineId}
                              onClick={() => stageLine(line.id, { selectedTakeId: take.id })}>Select</Button>}
                            <IconButton size="icon-sm" variant="quiet" label={`Delete ${take.label}`} disabled={hasDraft || applying || !!generatingLineId}
                              onClick={() => void handleDeleteLineTake(line.id, take.id)}>
                              <Trash2 />
                            </IconButton>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <footer aria-label="Voice playback" className="shrink-0 space-y-2 border-t border-subtle bg-surface px-4 py-2.5">
        {screenplayScene && <TableReadControls project={project} scenes={readScenes} scriptId={script?.id ?? ''} voice={node} />}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span role="status" className="text-xs text-text-muted">{hasDraft ? 'Unsaved changes' : ''}</span>
          <div className="ml-auto flex gap-1.5">
            <Button size="sm" variant="quiet" disabled={!hasDraft || applying} onClick={() => setDrafts({})}>Cancel</Button>
            <Button size="sm" disabled={!hasDraft || applying || !!generatingLineId}
              onClick={() => void applyDrafts()}>{applying ? 'Applying…' : 'Apply'}</Button>
          </div>
        </div>
      </footer>
    </div>
  );
}
