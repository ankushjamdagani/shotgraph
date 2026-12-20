import { PrevisViewport3D, type PrevisViewport3DProps } from '../graph/PrevisViewport3D';
import { effectiveOptics } from '../../../../../server/src/domain/previs/camera';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Check, Image as ImageIcon, Loader2, RefreshCw, Sparkles, Upload } from 'lucide-react';
import type { StoryboardFrame, StoryboardFrameStyle } from '../../../../../server/src/domain/storyboard';
import type { StyleConflict, StyleConflictSource } from '../../../../../server/src/domain/styleConflicts';
import type { FilmProject, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { AiActionButton } from '../../ai/AiActionButton';
import { parseImageModelId, useAiAction } from '../../ai/useAiAction';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '../../ui/dropdown-menu';
import { DebugBundleLink, OutputRating, TraceLink } from '../../ui/generation-feedback';
import { FRAME_STYLE_OPTIONS } from './FrameProviderPicker';
import { StyleConflictDialog } from './StyleConflictDialog';

type KeyframeEnd = 'start' | 'end';

export interface KeyframesStatusResponse {
  approval: {
    status: 'none' | 'approved' | 'invalid' | 'incomplete' | 'stale' | 'reconfirm';
    reasons: string[];
  };
  takes: Record<string, 'fresh' | 'stale' | 'imported'>;
  composition: { start?: string; end?: string };
  rehearsal: {
    kind: 'unrehearsed' | 'adopted' | 'update_available' | 'outdated';
    rehearsalId?: string;
    previsId?: string;
  };
}

export interface ShotFramesPanelProps {
  project: FilmProject;
  node: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  active?: KeyframeEnd;
  choose: (which?: KeyframeEnd) => void;
  screen: HTMLElement | null;
  rail: HTMLElement | null;
  actions: HTMLElement | null;
  approvePreview: boolean;
  showResult: boolean;
  compare: boolean;
  onStatus: (status: KeyframesStatusResponse) => void;
  onReference: (url?: string) => void;
}

const APPROVAL_STATUS_LABELS: Record<KeyframesStatusResponse['approval']['status'], string> = {
  none: 'Not approved',
  approved: 'Approved',
  invalid: 'Approval invalid',
  incomplete: 'Approval incomplete',
  stale: 'Stale',
  reconfirm: 'Needs reconfirmation',
};

export function ShotFramesPanel({
  project,
  node,
  onUpdateProject,
  active,
  choose,
  screen,
  rail,
  actions,
  approvePreview,
  showResult,
  compare,
  onStatus,
  onReference,
}: ShotFramesPanelProps) {
  const [status, setStatus] = useState<KeyframesStatusResponse>();
  type Refinement = NonNullable<StoryboardFrame['refinement']>;
  const [edits, setEdits] = useState<Record<string, Refinement>>({});
  const editKey = (which: KeyframeEnd, take?: StoryboardFrame) => which + ':' + (take?.id ?? 'new');
  const settings = (which: KeyframeEnd, take?: StoryboardFrame) => edits[editKey(which, take)] ?? take?.refinement ?? {};
  const choices = Object.values(project.assets ?? {}).flatMap((asset) =>
    asset.variants.flatMap((v) =>
      v.media?.mediaUrl && /\.(png|jpe?g|webp)$/i.test(v.media.mediaUrl)
        ? [{ assetId: asset.id, variantId: v.id, name: asset.name + ' · ' + v.label, url: v.media.mediaUrl }]
        : [],
    ),
  );

  const [reference, setReference] = useState(false);
  useEffect(() => {
    setReference(false);
  }, [active]);
  useEffect(() => {
    if (status) onStatus(status);
  }, [status, onStatus]);
  const [statusError, setStatusError] = useState('');
  const [generating, setGenerating] = useState<Partial<Record<KeyframeEnd, boolean>>>({});
  const [importing, setImporting] = useState<Partial<Record<KeyframeEnd, boolean>>>({});
  const [selecting, setSelecting] = useState(false);
  const [togglingEndIntent, setTogglingEndIntent] = useState(false);
  const [approving, setApproving] = useState(false);
  const [localErrors, setLocalErrors] = useState<Partial<Record<KeyframeEnd, string>>>({});
  const [styleConflict, setStyleConflict] = useState<{
    startFrameId: string;
    endFrameId?: string;
    conflicts: StyleConflict[];
    source: StyleConflictSource;
  } | null>(null);

  const startKeyframeAction = useAiAction(project, 'keyframe.generate', onUpdateProject, {
    requireReference: Boolean(status?.composition?.start),
  });
  const endKeyframeAction = useAiAction(project, 'keyframe.generate', onUpdateProject, {
    requireReference: Boolean(status?.composition?.end),
  });
  const [frameStyles, setFrameStyles] = useState<Partial<Record<KeyframeEnd, StoryboardFrameStyle>>>({});
  const styleFor = (which: KeyframeEnd, workingTake?: StoryboardFrame): StoryboardFrameStyle =>
    frameStyles[which] ?? workingTake?.style ?? 'storyboard_sketch';
  const statusAbortRef = useRef<AbortController | null>(null);

  const fetchStatus = useCallback(async () => {
    statusAbortRef.current?.abort();
    const controller = new AbortController();
    statusAbortRef.current = controller;
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframes/status`, {
        signal: controller.signal,
        errorToast: false,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'Could not load frame status.');
      }
      const data = (await response.json()) as KeyframesStatusResponse;
      if (!controller.signal.aborted) {
        setStatus(data);
        setStatusError('');
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setStatusError(err instanceof Error ? err.message : 'Could not load frame status.');
    }
  }, [project.id, node.id]);

  // Refetch status when project changes (debounced).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchStatus();
    }, 200);
    return () => {
      window.clearTimeout(timer);
      statusAbortRef.current?.abort();
    };
  }, [fetchStatus, project]);

  const keyframes = node.keyframes;
  const takes = keyframes?.takes ?? [];
  const endWanted = keyframes?.endFrame === 'wanted';
  const startTakes = takes.filter((t) => (t.which ?? 'start') === 'start');
  const endTakes = takes.filter((t) => t.which === 'end');

  const startWorkingTake = startTakes.find((t) => t.id === keyframes?.selection?.startFrameId) ?? startTakes.at(-1);
  const endWorkingTake = endTakes.find((t) => t.id === keyframes?.selection?.endFrameId) ?? endTakes.at(-1);

  const handleToggleEndIntent = async () => {
    setTogglingEndIntent(true);
    try {
      const nextIntent = endWanted ? 'none' : 'wanted';
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframes/end-intent`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endFrame: nextIntent }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not update end frame setting.');
      choose(endWanted ? undefined : 'end');
      if (result.project) onUpdateProject(result.project);
      await fetchStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update end frame setting.');
    } finally {
      setTogglingEndIntent(false);
    }
  };

  // Generation runs as a job (202); poll it until it finishes, then the response carries the saved project.
  const pollKeyframeJob = async (jobId: string) => {
    for (let attempt = 0; attempt < 240; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 300 : 1200));
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/plan-jobs/${jobId}`, {
        errorToast: false,
        signal: AbortSignal.timeout(15_000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not check frame generation.');
      if (data.job?.status === 'complete') return data;
      if (data.job?.status === 'failed' || data.job?.status === 'cancelled') {
        const fresh = await apiFetch(`/api/projects/${project.id}`, { errorToast: false });
        return { ...data, project: fresh.ok ? await fresh.json() : undefined };
      }
    }
    throw new Error('Generation timed out.');
  };

  const handleGenerate = async (which: KeyframeEnd) => {
    const workingTake = which === 'start' ? startWorkingTake : endWorkingTake;
    const action = which === 'end' ? endKeyframeAction : startKeyframeAction;
    if (!action.ready) {
      toast.error(action.unavailableReason || 'Choose a model first.');
      return;
    }
    const parsed = parseImageModelId(action.model?.id);
    if (!parsed) return;
    if (which === 'end' && !status?.composition?.end) return;

    setGenerating((prev) => ({ ...prev, [which]: true }));
    setLocalErrors((prev) => ({ ...prev, [which]: undefined }));
    try {
      const hasComposition = Boolean(status?.composition?.[which]);
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframes`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          which,
          refinement: settings(which, workingTake),
          providerId: parsed.providerId,
          modelId: parsed.modelId,
          workflowId: parsed.workflowId,
          ...(hasComposition ? {} : { style: styleFor(which, workingTake) }),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = result.error || `Could not generate ${which} frame.`;
        setLocalErrors((prev) => ({ ...prev, [which]: message }));
        toast.error(message);
        return;
      }
      const final = result.job?.id ? await pollKeyframeJob(result.job.id) : result;
      if (final.project) onUpdateProject(final.project);
      if (final.job?.status === 'failed') {
        const message = final.job.error || `Could not generate ${which} frame.`;
        setLocalErrors((prev) => ({ ...prev, [which]: message }));
        toast.error(message);
      } else if (final.stale || final.job?.stale) {
        toast.warning('The shot changed while this frame was drawn. It is kept in history but not picked.');
      }
      await fetchStatus();
    } catch (err) {
      const message = err instanceof Error ? err.message : `Could not generate ${which} frame.`;
      setLocalErrors((prev) => ({ ...prev, [which]: message }));
      toast.error(message);
    } finally {
      setGenerating((prev) => ({ ...prev, [which]: false }));
    }
  };

  const handleImport = async (which: KeyframeEnd, file: File) => {
    if (file.size > 12 * 1024 * 1024) {
      const msg = 'Frame image must be under 12 MB.';
      setLocalErrors((prev) => ({ ...prev, [which]: msg }));
      toast.error(msg);
      return;
    }
    setImporting((prev) => ({ ...prev, [which]: true }));
    setLocalErrors((prev) => ({ ...prev, [which]: undefined }));
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframes/import`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64, which }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = result.error || `Could not import ${which} frame.`;
        setLocalErrors((prev) => ({ ...prev, [which]: message }));
        toast.error(message);
        return;
      }
      if (result.project) onUpdateProject(result.project);
      await fetchStatus();
    } catch (err) {
      const message = err instanceof Error ? err.message : `Could not import ${which} frame.`;
      setLocalErrors((prev) => ({ ...prev, [which]: message }));
      toast.error(message);
    } finally {
      setImporting((prev) => ({ ...prev, [which]: false }));
    }
  };

  const handleSelectTake = async (which: KeyframeEnd, frameId: string) => {
    setSelecting(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframes/select`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ which, frameId }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not select frame.');
      if (result.project) onUpdateProject(result.project);
      await fetchStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not select frame.');
    } finally {
      setSelecting(false);
    }
  };

  const handleApproval = async (approved: boolean, acknowledged?: { startFrameId: string; endFrameId?: string }) => {
    const startFrameId = acknowledged?.startFrameId ?? startWorkingTake?.id;
    const endFrameId = acknowledged ? acknowledged.endFrameId : endWanted ? endWorkingTake?.id : undefined;

    if (approved && !startFrameId) {
      toast.error('Generate or import a start frame before approving.');
      return;
    }

    setApproving(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/keyframe-approval`, {
        method: 'POST',
        errorToast: false,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          approved
            ? {
                startFrameId,
                ...(endFrameId ? { endFrameId } : {}),
                approved: true,
                ...(acknowledged ? { acknowledgeStyleConflict: true } : {}),
              }
            : {
                startFrameId: keyframes?.approval?.startFrameId ?? startFrameId ?? '',
                approved: false,
              },
        ),
      });
      const result = await response.json().catch(() => ({}));
      if (response.status === 409 && result.code === 'style_conflict') {
        setStyleConflict({
          startFrameId: startFrameId!,
          endFrameId,
          conflicts: result.conflicts ?? [],
          source: result.source,
        });
        return;
      }
      if (!response.ok) throw new Error(result.error || 'Could not update frame approval.');
      if (approved) choose();
      if (result.project) onUpdateProject(result.project);
      await fetchStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update frame approval.');
    } finally {
      setApproving(false);
    }
  };

  const renderColumn = (which: KeyframeEnd) => {
    const isEnd = which === 'end';
    const greyed = isEnd && !endWanted;
    const columnTakes = isEnd ? endTakes : startTakes;
    const workingTake = isEnd ? endWorkingTake : startWorkingTake;
    const approvedId = isEnd ? keyframes?.approval?.endFrameId : keyframes?.approval?.startFrameId;
    const previsRelUrl = status?.composition?.[which];
    const previsSrc = resolveMediaPreviewSrc(project.id, previsRelUrl);
    const workingSrc = resolveMediaPreviewSrc(project.id, workingTake?.mediaUrl);
    const hasComposition = Boolean(previsRelUrl);
    const busy = Boolean(generating[which] || importing[which]);
    const noEndComposition = isEnd && !hasComposition;
    const generateDisabled = greyed || busy || noEndComposition;
    const currentStyle = styleFor(which, workingTake);
    const errorText = localErrors[which] || keyframes?.errors?.[which];

    const refinement = settings(which, workingTake);
    const update = (patch: Partial<Refinement>) =>
      setEdits((old) => ({ ...old, [editKey(which, workingTake)]: { ...refinement, ...patch } }));
    const refs = refinement.references ?? [];
    const showReference = Boolean(previsSrc && (!workingSrc || (active && reference)));
    const snapshot = !isEnd ? node.sourceRehearsal : undefined;
    const camera = snapshot?.camera;
    const image = showReference ? previsSrc : workingSrc;
    return (
      <div className="space-y-3">
        {!showResult &&
          screen &&
          createPortal(
            <div className="relative flex h-full min-h-0 w-full items-center justify-center bg-black">
              {image ? (
                <img
                  src={image}
                  alt={showReference ? '3D camera reference' : which + ' working frame'}
                  className="size-full min-w-0 flex-1 object-contain"
                />
              ) : snapshot && camera ? (
                <PrevisViewport3D
                  fill
                  showOverlay={false}
                  names="hidden"
                  viewMode="viewfinder"
                  blocking={snapshot.blocking}
                  detailLevel={snapshot.detailLevel}
                  durationSec={snapshot.durationSec}
                  path={camera.path}
                  cameraOffset={camera.cameraOffset}
                  targetOffset={camera.targetOffset}
                  moveType={camera.cameraMovement as PrevisViewport3DProps['moveType']}
                  shotType={camera.shotType}
                  optics={effectiveOptics(
                    project.camera,
                    camera.cameraBody,
                    snapshot.aspectRatio,
                    camera.lensFocalLength || '35mm Prime',
                  )}
                  aspectRatio={snapshot.aspectRatio}
                />
              ) : (
                <div className="grid justify-items-center gap-2 text-text-muted">
                  <ImageIcon />
                  <span>Generate or import a {which} frame</span>
                </div>
              )}
              {compare && workingSrc && previsSrc && (
                <img
                  className="size-full min-w-0 flex-1 border-l border-subtle object-contain"
                  src={showReference ? workingSrc : previsSrc}
                  alt="Compare composition"
                />
              )}
              <span className="absolute bottom-2 left-2 rounded bg-black/75 px-2 py-1 text-xs text-white">
                {!image && snapshot
                  ? '3D preview · no captured guide'
                  : showReference
                    ? '3D rehearsal'
                    : isEnd
                      ? 'End frame'
                      : 'Start frame'}
              </span>
              {!showReference && workingTake && workingTake.id === approvedId && (
                <span className="absolute left-1.5 top-1.5 rounded bg-emerald-400 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-black">
                  Approved
                </span>
              )}
              {workingTake && status?.takes?.[workingTake.id] === 'stale' && (
                <span className="absolute right-1.5 top-1.5 rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-black">
                  Stale
                </span>
              )}
              {workingTake?.traceId && (
                <span className="absolute bottom-1 right-1 flex items-center gap-1 rounded bg-surface/90 px-1 py-0.5">
                  <OutputRating
                    projectId={project.id}
                    output={{ kind: 'frame', id: workingTake.id, traceId: workingTake.traceId }}
                    compact
                  />
                  <TraceLink traceId={workingTake.traceId} projectId={project.id} />
                  <DebugBundleLink projectId={project.id} output={{ kind: 'frame', id: workingTake.id }} compact />
                </span>
              )}
              {busy && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                  <span className="inline-flex items-center gap-1.5 rounded bg-surface/95 px-2 py-1 text-[10px] font-mono">
                    <Loader2 className="size-3 animate-spin" />
                    {importing[which] ? 'Importing…' : 'Generating…'}
                  </span>
                </div>
              )}
            </div>,
            screen,
          )}
        {active && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {workingSrc && previsSrc && (
                <button className="text-text-secondary hover:text-text-primary" onClick={() => setReference(!reference)}>
                  {reference ? 'Show generated frame' : 'Show 3D reference'}
                </button>
              )}
              {isEnd && (
                <button disabled={togglingEndIntent} className="ml-auto" onClick={() => void handleToggleEndIntent()}>
                  Remove end frame
                </button>
              )}
            </div>
            <label className="grid gap-2 font-medium">
              Frame direction
              <textarea
                className="min-h-20 rounded-md border border-subtle bg-canvas p-2 font-normal"
                maxLength={1000}
                value={refinement.direction ?? ''}
                placeholder="Describe changes for the next variation…"
                onChange={(e) => update({ direction: e.target.value })}
              />
            </label>
            {!!choices.length && (
              <div className="space-y-2">
                <label className="grid gap-1">
                  Priority references · {refs.length}/2
                  <select
                    className="min-w-0 rounded bg-card p-2"
                    value=""
                    disabled={refs.length === 2}
                    onChange={(e) => {
                      const choice = choices[Number(e.target.value)];
                      if (choice)
                        update({ references: [...refs, { assetId: choice.assetId, variantId: choice.variantId }] });
                    }}
                  >
                    <option value="" disabled>
                      Choose a project image
                    </option>
                    {choices.map((c, i) => (
                      <option
                        key={i}
                        value={i}
                        disabled={refs.some((r) => r.assetId === c.assetId && r.variantId === c.variantId)}
                      >
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                {refs.map((r, i) => {
                  const asset = choices.find((c) => c.assetId === r.assetId && c.variantId === r.variantId);
                  return (
                    <div className="flex items-center gap-2" key={i}>
                      {asset && (
                        <button onClick={() => onReference(resolveMediaPreviewSrc(project.id, asset.url))}>
                          <img
                            className="size-10 rounded object-cover"
                            src={resolveMediaPreviewSrc(project.id, asset.url)}
                            alt={asset.name}
                          />
                        </button>
                      )}
                      <span className="flex-1 truncate">{asset?.name ?? 'Reference missing'}</span>
                      <button onClick={() => update({ references: refs.filter((_, j) => i !== j) })}>Remove</button>
                    </div>
                  );
                })}
              </div>
            )}
            <details>
              <summary className="cursor-pointer">Advanced</summary>
              <label className="mt-2 grid gap-1">
                Negative prompt
                <textarea
                  className="rounded bg-card p-2"
                  maxLength={500}
                  value={refinement.negative ?? ''}
                  onChange={(e) => update({ negative: e.target.value })}
                />
              </label>
              {workingTake?.prompt && (
                <p className="mt-2 whitespace-pre-wrap break-words text-text-muted">{workingTake.prompt}</p>
              )}
            </details>
            {noEndComposition && <p>Capture an end view in Previs or import an image.</p>}
          </>
        )}
        {!showResult &&
          actions &&
          active &&
          createPortal(
            <div className="flex flex-wrap items-center gap-1.5">
              <AiActionButton
                className="max-w-full [&_.truncate.font-normal]:hidden"
                action={isEnd ? endKeyframeAction : startKeyframeAction}
                label={workingTake ? 'Regenerate' : 'Generate ' + which + ' frame'}
                busyLabel="Generating…"
                busy={Boolean(generating[which])}
                disabled={generateDisabled}
                icon={workingTake ? <RefreshCw aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
                size="sm"
                onClick={() => void handleGenerate(which)}
                menuExtra={
                  hasComposition ? (
                    <DropdownMenuItem disabled>Drawn in the film&apos;s look over the approved previs</DropdownMenuItem>
                  ) : (
                    <DropdownMenuRadioGroup
                      aria-label="Frame style"
                      value={currentStyle}
                      onValueChange={(nextStyle) =>
                        setFrameStyles((prev) => ({ ...prev, [which]: nextStyle as StoryboardFrameStyle }))
                      }
                    >
                      <div className="px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-text-muted">
                        Frame style
                      </div>
                      {FRAME_STYLE_OPTIONS.map(({ id, label }) => (
                        <DropdownMenuRadioItem key={id} value={id}>
                          {label}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  )
                }
              />
              <label
                className={cn(
                  'inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded-md border border-subtle bg-surface px-2 text-xs text-text-secondary hover:bg-canvas',
                  (greyed || busy) && 'pointer-events-none opacity-40',
                )}
              >
                <Upload aria-hidden className="size-3" />
                <span>Import</span>
                <input
                  type="file"
                  aria-label={`Import ${which} frame`}
                  accept="image/png,image/jpeg,image/webp"
                  disabled={greyed || busy}
                  className="sr-only"
                  onChange={(event: ChangeEvent<HTMLInputElement>) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void handleImport(which, file);
                  }}
                />
              </label>
            </div>,
            actions,
          )}

        {errorText && (
          <p role="alert" className="text-xs text-danger break-words">
            {errorText}
          </p>
        )}

        {/* Horizontal history strip */}
        {active &&
          rail &&
          columnTakes.length > 0 &&
          createPortal(
            <div className="flex gap-1.5 overflow-x-auto pb-1" aria-label={`${isEnd ? 'End' : 'Start'} frame history`}>
              {columnTakes.map((take: StoryboardFrame, index: number) => {
                const src = resolveMediaPreviewSrc(project.id, take.mediaUrl);
                const isSelected = workingTake?.id === take.id;
                const isApproved = approvedId === take.id;
                const isStale = status?.takes?.[take.id] === 'stale';
                return (
                  <button
                    key={take.id}
                    type="button"
                    disabled={selecting || greyed}
                    aria-pressed={isSelected}
                    title={`Take ${index + 1}${isApproved ? ' · Approved' : ''}${isStale ? ' · Stale' : ''}`}
                    onClick={() => void handleSelectTake(which, take.id)}
                    className={cn(
                      'relative w-16 shrink-0 overflow-hidden rounded border bg-black text-left transition',
                      isSelected ? 'border-focus ring-1 ring-focus' : 'border-subtle opacity-80 hover:opacity-100',
                    )}
                  >
                    <div className="aspect-video w-full">
                      {src && <img src={src} alt={`Take ${index + 1}`} className="size-full object-cover" />}
                    </div>
                    {(isApproved || isStale) && (
                      <div className="flex flex-wrap gap-0.5 bg-surface/90 px-1 py-0.5">
                        {isApproved && (
                          <span className="rounded bg-emerald-400 px-1 text-[8px] font-semibold text-black">Approved</span>
                        )}
                        {isStale && (
                          <span className="rounded bg-amber-400 px-1 text-[8px] font-semibold text-black">Stale</span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>,
            rail,
          )}
      </div>
    );
  };

  const approvalStatus = status?.approval.status ?? 'none';

  return (
    <div className="space-y-3 text-xs">
      {styleConflict && (
        <StyleConflictDialog
          open
          conflicts={styleConflict.conflicts}
          source={styleConflict.source}
          onCancel={() => setStyleConflict(null)}
          onOpenStyle={() => {
            setStyleConflict(null);
            window.dispatchEvent(new CustomEvent('studio:open-settings'));
          }}
          onApproveAnyway={() => {
            const pending = styleConflict;
            setStyleConflict(null);
            void handleApproval(true, {
              startFrameId: pending.startFrameId,
              endFrameId: pending.endFrameId,
            });
          }}
        />
      )}

      {!active && (
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold">Keyframes</h3>
          {status && approvalStatus !== 'none' && (
            <span className={approvalStatus === 'approved' ? 'text-success' : 'text-warning'}>
              {APPROVAL_STATUS_LABELS[approvalStatus]}
            </span>
          )}
        </div>
      )}
      {approvePreview &&
        actions &&
        createPortal(
          <Button size="sm" disabled={approving} onClick={() => void handleApproval(true)}>
            Approve frame
          </Button>,
          actions,
        )}
      {statusError && <p role="alert">{statusError}</p>}
      {!active && (
        <div className="grid grid-cols-2 gap-2">
          {(['start', 'end'] as const).map((which) => {
            const take = which === 'start' ? startWorkingTake : endWorkingTake;
            const src = resolveMediaPreviewSrc(project.id, take?.mediaUrl ?? status?.composition?.[which]);
            const add = which === 'end' && !endWanted;
            if (add)
              return (
                <button
                  key={which}
                  className="text-left text-text-secondary hover:text-text-primary"
                  disabled={togglingEndIntent}
                  onClick={() => {
                    onReference();
                    void handleToggleEndIntent();
                  }}
                >
                  + End frame
                </button>
              );
            return (
              <button
                key={which}
                type="button"
                disabled={togglingEndIntent}
                onClick={() => {
                  onReference();
                  choose(which);
                }}
                aria-label={which === 'start' ? 'Start frame' : 'End frame'}
                className="group flex min-w-0 items-center gap-2 rounded-md text-left hover:bg-card focus-visible:outline-focus disabled:opacity-50"
              >
                <span className="grid h-10 w-[34%] max-w-20 shrink-0 place-items-center overflow-hidden rounded border border-subtle bg-card group-hover:border-text-secondary">
                  {src ? (
                    <img alt="" className="size-full object-cover" src={src} />
                  ) : (
                    <ImageIcon className="size-4 text-text-muted" />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium">{which === 'start' ? 'Start frame' : 'End frame'}</span>
                  <span className="block truncate text-text-secondary">
                    {take ? 'Edit frame' : src ? '3D guide' : 'Create'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
      {(active || !showResult) && renderColumn(active ?? 'start')}
      <div className="flex flex-wrap items-center gap-2 text-text-secondary empty:hidden">
        {active && <Badge>{APPROVAL_STATUS_LABELS[approvalStatus]}</Badge>}
        {status?.approval.reasons?.length ? <span>{status.approval.reasons.join(' · ')}</span> : null}
        {active && endWanted && (
          <button onClick={() => choose(active === 'start' ? 'end' : 'start')}>
            Edit {active === 'start' ? 'end' : 'start'} frame
          </button>
        )}
        {active && (
          <>
            {keyframes?.approval && (
              <Button size="sm" variant="quiet" disabled={approving} onClick={() => void handleApproval(false)}>
                Unapprove
              </Button>
            )}
            {!showResult &&
              actions &&
              startWorkingTake &&
              (!endWanted || endWorkingTake) &&
              createPortal(
                <Button
                  size="sm"
                  variant="primary"
                  disabled={approving || !startWorkingTake || (endWanted && !endWorkingTake)}
                  onClick={() => void handleApproval(true)}
                >
                  <Check className="size-3" />
                  <span>Approve frames</span>
                </Button>,
                actions,
              )}
          </>
        )}
      </div>
    </div>
  );
}
