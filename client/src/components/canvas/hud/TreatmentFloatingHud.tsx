import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Check, Copy, ImagePlus, Loader2, Palette, Trash2, X } from 'lucide-react';
import { apiFetch, apiJson } from '../../../services/api';
import { toast } from '../../../services/toastService.js';
import type { FilmProject, StyleFrame, TreatmentFields, VersionNode } from '../../../types';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { AiActionButton } from '../../ai/AiActionButton';
import { parseImageModelId, useAiAction } from '../../ai/useAiAction';
import { isActiveProjectJob, type ProjectJob } from '../../activity/projectJobs';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
} from '../../ui';
import { cn } from '../../ui/cn';
import { useHudDraft } from '../graph/HudDraftContext';
import { jobForNode } from '../graph/nodeStatus';
import { AvoidChipsEditor } from './AvoidChipsEditor';
import {
  LIGHTING_SUGGESTIONS,
  NEGATIVE_GUARD_SUGGESTIONS,
  TONE_SUGGESTIONS,
} from './directionSuggestions';

interface StylePresetOption {
  id: string;
  name: string;
}

const FALLBACK_LOOK_PRESETS: StylePresetOption[] = [
  { id: 'editorial_grain', name: 'Editorial Grain' },
  { id: 'kinetic_type', name: 'Kinetic Type' },
  { id: 'analog_16mm', name: 'Analog 16mm' },
  { id: 'hyper_clean', name: 'Hyper Clean' },
  { id: 'pop_bold', name: 'Pop Bold' },
];

const sectionHeadingClass = 'text-[11px] font-semibold uppercase tracking-wider text-text-muted';
const fieldLabelClass = 'block text-[10px] font-mono uppercase text-text-muted';

function SuggestionChips({
  items,
  activeValue,
  onPick,
}: {
  items: readonly string[];
  activeValue?: string;
  onPick: (item: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 pt-0.5">
      {items.map((item) => {
        const active = activeValue?.toLowerCase() === item.toLowerCase();
        return (
          <button
            key={item}
            type="button"
            onClick={() => onPick(item)}
            className={cn(
              'rounded-full border px-2 py-0.5 text-[11px] transition',
              active
                ? 'border-text-primary bg-card text-text-primary'
                : 'border-subtle text-text-muted hover:border-text-muted hover:text-text-primary',
            )}
          >
            {item}
          </button>
        );
      })}
    </div>
  );
}

function cleanTreatmentFields(fields: TreatmentFields): TreatmentFields {
  const next: TreatmentFields = {};
  const stringKeys = [
    'mood',
    'tone',
    'shotLength',
    'cutRhythm',
    'holds',
    'basePresetId',
    'look',
    'paletteAccent',
    'lighting',
  ] as const;
  for (const key of stringKeys) {
    const val = fields[key]?.trim();
    if (val) next[key] = val;
  }
  if (typeof fields.grainIntensity === 'number' && Number.isFinite(fields.grainIntensity)) {
    next.grainIntensity = fields.grainIntensity;
  }
  if (fields.hazeAtmosphere) {
    next.hazeAtmosphere = fields.hazeAtmosphere;
  }
  if (typeof fields.monochrome === 'boolean') {
    next.monochrome = fields.monochrome;
  }
  if (Array.isArray(fields.negativeGuards)) {
    const cleaned = fields.negativeGuards.map((g) => g.trim()).filter(Boolean);
    if (cleaned.length > 0) next.negativeGuards = cleaned;
  }
  return next;
}

export function shouldResetTreatmentDraft(
  prevNodeId: string,
  prevSerialized: string,
  nextNodeId: string,
  nextTreatment: TreatmentFields | undefined,
): { reset: boolean; serialized: string } {
  const serialized = JSON.stringify(cleanTreatmentFields(nextTreatment ?? {}));
  return {
    reset: prevNodeId !== nextNodeId || prevSerialized !== serialized,
    serialized,
  };
}

export function TreatmentFloatingHud({
  node,
  project,
  projectJobs = [],
  onUpdateProject,
}: {
  node: VersionNode;
  project: FilmProject;
  projectJobs?: ProjectJob[];
  onUpdateProject: (project: FilmProject) => void;
}) {
  const initialTreatment = useMemo(() => cleanTreatmentFields(node.treatment ?? {}), [node.treatment]);
  const [draft, setDraft] = useState<TreatmentFields>(() => ({ ...(node.treatment ?? {}) }));
  const [presets, setPresets] = useState<StylePresetOption[]>(FALLBACK_LOOK_PRESETS);
  const [copied, setCopied] = useState(false);
  const [uploadingMoodboard, setUploadingMoodboard] = useState(false);
  const [dragOverMoodboard, setDragOverMoodboard] = useState(false);
  const [frameCount, setFrameCount] = useState('4');
  const [startingFrames, setStartingFrames] = useState(false);
  const [busyFrameId, setBusyFrameId] = useState<string | null>(null);
  const [previewFrame, setPreviewFrame] = useState<StyleFrame | null>(null);
  const moodboardInputRef = useRef<HTMLInputElement | null>(null);

  const styleFramesAction = useAiAction(project, 'treatment.styleFrames', onUpdateProject);
  const nodeJob = jobForNode(project, projectJobs, node.id);
  const activeStyleJob = nodeJob && nodeJob.kind === 'style-frames' && isActiveProjectJob(nodeJob) ? nodeJob : undefined;
  const isGeneratingFrames = startingFrames || Boolean(activeStyleJob);

  const prevNodeIdRef = useRef(node.id);
  const prevTreatmentSerializedRef = useRef(JSON.stringify(cleanTreatmentFields(node.treatment ?? {})));

  useEffect(() => {
    const check = shouldResetTreatmentDraft(
      prevNodeIdRef.current,
      prevTreatmentSerializedRef.current,
      node.id,
      node.treatment,
    );
    prevNodeIdRef.current = node.id;
    prevTreatmentSerializedRef.current = check.serialized;
    if (check.reset) {
      setDraft({ ...(node.treatment ?? {}) });
    }
  }, [node.id, node.treatment]);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch('/api/style-presets', { signal: controller.signal, errorToast: false })
      .then(async (res) => (res.ok ? (res.json() as Promise<StylePresetOption[]>) : null))
      .then((list) => {
        if (!controller.signal.aborted && Array.isArray(list) && list.length > 0) {
          setPresets(list);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const cleanedDraft = useMemo(() => cleanTreatmentFields(draft), [draft]);
  const isDirty = useMemo(
    () => JSON.stringify(cleanedDraft) !== JSON.stringify(initialTreatment),
    [cleanedDraft, initialTreatment],
  );

  const handleSave = async () => {
    try {
      const data = await apiJson<{ success: boolean; project?: FilmProject }>(
        `/api/projects/${project.id}/nodes/${node.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ treatment: cleanedDraft }),
        },
      );
      if (data.project) {
        onUpdateProject(data.project);
        return true;
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save treatment');
    }
    return false;
  };

  useHudDraft(isDirty, handleSave);

  const guards = draft.negativeGuards ?? [];
  const moodboard = node.moodboard ?? [];
  const styleFrames = useMemo(() => [...(node.styleFrames ?? [])].reverse(), [node.styleFrames]);
  const approvedCount = useMemo(
    () => (node.styleFrames ?? []).filter((frame) => frame.approved).length,
    [node.styleFrames],
  );

  const uploadMoodboardFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((file) => file.type.startsWith('image/'));
    if (list.length === 0) {
      toast.error('Choose an image file.');
      return;
    }
    setUploadingMoodboard(true);
    let currentProject = project;
    try {
      for (const file of list) {
        const form = new FormData();
        form.append('file', file);
        form.append('revision', String(currentProject.revision ?? 0));
        const res = await apiFetch(
          `/api/projects/${project.id}/treatment/${node.id}/moodboard`,
          { method: 'POST', body: form },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || 'Failed to upload moodboard image.');
        }
        const data = (await res.json()) as { project?: FilmProject };
        if (data.project) {
          currentProject = data.project;
          onUpdateProject(data.project);
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to upload moodboard image.');
    } finally {
      setUploadingMoodboard(false);
    }
  };

  const handleRemoveMoodboard = async (imageId: string) => {
    try {
      const data = await apiJson<{ success: boolean; project?: FilmProject }>(
        `/api/projects/${project.id}/treatment/${node.id}/moodboard/${imageId}`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: project.revision ?? 0 }),
        },
      );
      if (data.project) onUpdateProject(data.project);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to remove moodboard image.');
    }
  };

  const handleMoodboardDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOverMoodboard(false);
    if (event.dataTransfer.files?.length) {
      void uploadMoodboardFiles(event.dataTransfer.files);
    }
  };

  const handleGenerateStyleFrames = async () => {
    if (!styleFramesAction.ready) return;
    const parsed = parseImageModelId(styleFramesAction.model?.id);
    setStartingFrames(true);
    try {
      await apiJson<{ success: boolean }>(
        `/api/projects/${project.id}/treatment/${node.id}/style-frames`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            count: Number(frameCount) || 4,
            ...(parsed ?? {}),
            revision: project.revision ?? 0,
          }),
        },
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to start style frame generation.');
    } finally {
      setStartingFrames(false);
    }
  };

  const handleToggleApproveFrame = async (frame: StyleFrame) => {
    setBusyFrameId(frame.id);
    try {
      const data = await apiJson<{ success: boolean; frame?: StyleFrame; project?: FilmProject }>(
        `/api/projects/${project.id}/treatment/${node.id}/style-frames/${frame.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            approved: !frame.approved,
            revision: project.revision ?? 0,
          }),
        },
      );
      if (data.project) onUpdateProject(data.project);
      if (data.frame && previewFrame?.id === frame.id) setPreviewFrame(data.frame);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update style frame.');
    } finally {
      setBusyFrameId(null);
    }
  };

  const handleDeleteFrame = async (frameId: string) => {
    setBusyFrameId(frameId);
    try {
      const data = await apiJson<{ success: boolean; project?: FilmProject }>(
        `/api/projects/${project.id}/treatment/${node.id}/style-frames/${frameId}`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: project.revision ?? 0 }),
        },
      );
      if (data.project) onUpdateProject(data.project);
      if (previewFrame?.id === frameId) setPreviewFrame(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete style frame.');
    } finally {
      setBusyFrameId(null);
    }
  };

  const handleCopy = () => {
    const lines = [
      cleanedDraft.mood && `MOOD: ${cleanedDraft.mood}`,
      cleanedDraft.tone && `TONE: ${cleanedDraft.tone}`,
      cleanedDraft.shotLength && `SHOT LENGTH: ${cleanedDraft.shotLength}`,
      cleanedDraft.cutRhythm && `CUT RHYTHM: ${cleanedDraft.cutRhythm}`,
      cleanedDraft.holds && `HOLDS: ${cleanedDraft.holds}`,
      cleanedDraft.basePresetId && `PRESET: ${cleanedDraft.basePresetId}`,
      cleanedDraft.look && `LOOK: ${cleanedDraft.look}`,
      cleanedDraft.lighting && `LIGHTING: ${cleanedDraft.lighting}`,
      cleanedDraft.paletteAccent && `PALETTE ACCENT: ${cleanedDraft.paletteAccent}`,
      cleanedDraft.hazeAtmosphere && `HAZE: ${cleanedDraft.hazeAtmosphere}`,
      typeof cleanedDraft.grainIntensity === 'number' && `GRAIN: ${cleanedDraft.grainIntensity}%`,
      typeof cleanedDraft.monochrome === 'boolean' && `COLOR: ${cleanedDraft.monochrome ? 'B&W' : 'Color'}`,
      cleanedDraft.negativeGuards?.length && `AVOID: ${cleanedDraft.negativeGuards.join(', ')}`,
    ].filter(Boolean);
    if (!lines.length) return;
    void navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface text-text-primary select-none">
      <div className="shrink-0 border-b border-subtle bg-surface">
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="flex size-6 items-center justify-center rounded-md border border-subtle bg-card text-text-primary">
              <Palette className="size-3.5" />
            </div>
            <span className="text-xs font-semibold text-text-primary">Treatment</span>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="rounded-md p-1 text-text-muted transition hover:bg-card hover:text-text-primary"
            title={copied ? 'Copied' : 'Copy Treatment'}
          >
            {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {/* Mood & pacing */}
        <section className="space-y-3">
          <h3 className={sectionHeadingClass}>Mood &amp; pacing</h3>

          <div className="space-y-1">
            <Label htmlFor={`treatment-mood-${node.id}`} className={fieldLabelClass}>
              Mood
            </Label>
            <Input
              id={`treatment-mood-${node.id}`}
              className="h-8 text-xs"
              maxLength={500}
              value={draft.mood ?? ''}
              placeholder="e.g. Melancholic, tense, intimate"
              onChange={(e) => setDraft((prev) => ({ ...prev, mood: e.target.value }))}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor={`treatment-tone-${node.id}`} className={fieldLabelClass}>
              Tone
            </Label>
            <Input
              id={`treatment-tone-${node.id}`}
              className="h-8 text-xs"
              maxLength={500}
              value={draft.tone ?? ''}
              placeholder="e.g. Grounded & restrained"
              onChange={(e) => setDraft((prev) => ({ ...prev, tone: e.target.value }))}
            />
            <SuggestionChips
              items={TONE_SUGGESTIONS}
              activeValue={draft.tone}
              onPick={(tone) => setDraft((prev) => ({ ...prev, tone }))}
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor={`treatment-shot-length-${node.id}`} className={fieldLabelClass}>
                Shot length
              </Label>
              <Input
                id={`treatment-shot-length-${node.id}`}
                className="h-8 text-xs"
                maxLength={200}
                value={draft.shotLength ?? ''}
                placeholder="e.g. 4–8s"
                onChange={(e) => setDraft((prev) => ({ ...prev, shotLength: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`treatment-cut-rhythm-${node.id}`} className={fieldLabelClass}>
                Cut rhythm
              </Label>
              <Input
                id={`treatment-cut-rhythm-${node.id}`}
                className="h-8 text-xs"
                maxLength={200}
                value={draft.cutRhythm ?? ''}
                placeholder="e.g. Measured"
                onChange={(e) => setDraft((prev) => ({ ...prev, cutRhythm: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`treatment-holds-${node.id}`} className={fieldLabelClass}>
                Holds
              </Label>
              <Input
                id={`treatment-holds-${node.id}`}
                className="h-8 text-xs"
                maxLength={200}
                value={draft.holds ?? ''}
                placeholder="e.g. 1.5s beats"
                onChange={(e) => setDraft((prev) => ({ ...prev, holds: e.target.value }))}
              />
            </div>
          </div>
        </section>

        {/* Look */}
        <section className="space-y-3 border-t border-subtle pt-4">
          <h3 className={sectionHeadingClass}>Look</h3>

          <div className="space-y-1">
            <Label htmlFor={`treatment-preset-${node.id}`} className={fieldLabelClass}>
              Look preset
            </Label>
            <Select
              value={draft.basePresetId || '__none__'}
              onValueChange={(value) =>
                setDraft((prev) => ({
                  ...prev,
                  basePresetId: value === '__none__' ? undefined : value,
                }))
              }
            >
              <SelectTrigger id={`treatment-preset-${node.id}`} className="h-8 text-xs">
                <SelectValue placeholder="Choose preset" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">None</SelectItem>
                {presets.map((preset) => (
                  <SelectItem key={preset.id} value={preset.id}>
                    {preset.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor={`treatment-look-${node.id}`} className={fieldLabelClass}>
              Look description
            </Label>
            <Textarea
              id={`treatment-look-${node.id}`}
              rows={2}
              maxLength={500}
              value={draft.look ?? ''}
              placeholder="e.g. Warm 35mm film, soft halation, muted earth tones"
              onChange={(e) => setDraft((prev) => ({ ...prev, look: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor={`treatment-accent-${node.id}`} className={fieldLabelClass}>
                Palette accent
              </Label>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  aria-label="Palette accent color"
                  value={draft.paletteAccent || '#38BDF8'}
                  onChange={(e) => setDraft((prev) => ({ ...prev, paletteAccent: e.target.value }))}
                  className={cn(
                    'h-7 w-7 shrink-0 cursor-pointer rounded-md border border-subtle bg-card p-0.5 transition',
                    !draft.paletteAccent && 'opacity-50',
                  )}
                />
                <div className="relative flex flex-1 items-center">
                  <Input
                    id={`treatment-accent-${node.id}`}
                    maxLength={50}
                    value={draft.paletteAccent ?? ''}
                    placeholder="Default"
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        paletteAccent: e.target.value || undefined,
                      }))
                    }
                    className={cn(draft.paletteAccent && 'pr-6')}
                  />
                  {draft.paletteAccent && (
                    <button
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, paletteAccent: undefined }))}
                      className="absolute right-1.5 rounded p-0.5 text-text-muted transition hover:text-text-primary"
                      title="Clear accent color"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor={`treatment-haze-${node.id}`} className={fieldLabelClass}>
                Haze
              </Label>
              <Select
                value={draft.hazeAtmosphere ?? '__default__'}
                onValueChange={(value) =>
                  setDraft((prev) => ({
                    ...prev,
                    hazeAtmosphere:
                      value === '__default__'
                        ? undefined
                        : (value as TreatmentFields['hazeAtmosphere']),
                  }))
                }
              >
                <SelectTrigger id={`treatment-haze-${node.id}`} className="h-8 text-xs">
                  <SelectValue placeholder="Default" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__default__">Default</SelectItem>
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="subtle">Subtle</SelectItem>
                  <SelectItem value="volumetric">Volumetric</SelectItem>
                  <SelectItem value="heavy">Heavy</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <label className="flex-1 space-y-1">
              <span className={fieldLabelClass}>Film grain ({draft.grainIntensity ?? 0}%)</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={draft.grainIntensity ?? 0}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, grainIntensity: Number(e.target.value) }))
                }
                className="w-full accent-accent-primary"
              />
            </label>
            <div className="flex items-center gap-2 pt-3">
              <Switch
                id={`treatment-bw-${node.id}`}
                checked={Boolean(draft.monochrome)}
                onCheckedChange={(checked) =>
                  setDraft((prev) => ({ ...prev, monochrome: checked }))
                }
              />
              <Label htmlFor={`treatment-bw-${node.id}`} className="text-xs text-text-primary cursor-pointer">
                B&amp;W
              </Label>
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor={`treatment-lighting-${node.id}`} className={fieldLabelClass}>
              Lighting style
            </Label>
            <Input
              id={`treatment-lighting-${node.id}`}
              className="h-8 text-xs"
              maxLength={500}
              value={draft.lighting ?? ''}
              placeholder="e.g. Motivated warm tungsten, overcast daylight"
              onChange={(e) => setDraft((prev) => ({ ...prev, lighting: e.target.value }))}
            />
            <SuggestionChips
              items={LIGHTING_SUGGESTIONS}
              activeValue={draft.lighting}
              onPick={(lighting) => setDraft((prev) => ({ ...prev, lighting }))}
            />
          </div>

          <div className="space-y-2 pt-1">
            <span className={fieldLabelClass}>Avoid</span>
            <AvoidChipsEditor
              value={guards}
              onChange={(next) =>
                setDraft((prev) => ({
                  ...prev,
                  negativeGuards: next.length ? next : undefined,
                }))
              }
              suggestions={NEGATIVE_GUARD_SUGGESTIONS}
            />
          </div>
        </section>

        {/* Moodboard */}
        <section className="space-y-3 border-t border-subtle pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className={sectionHeadingClass}>Moodboard</h3>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={uploadingMoodboard || moodboard.length >= 12}
              onClick={() => moodboardInputRef.current?.click()}
            >
              <ImagePlus className="size-3.5" />
              Add images
            </Button>
            <input
              ref={moodboardInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void uploadMoodboardFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverMoodboard(true);
            }}
            onDragLeave={() => setDragOverMoodboard(false)}
            onDrop={handleMoodboardDrop}
            className={cn(
              'rounded-lg border border-dashed p-2.5 transition',
              dragOverMoodboard ? 'border-focus bg-card' : 'border-subtle',
            )}
          >
            {moodboard.length === 0 ? (
              <div className="flex flex-col items-start gap-2 py-1">
                <p className="text-xs text-text-muted">
                  Drop reference images or add stills to guide style frame lookdev.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={uploadingMoodboard}
                  onClick={() => moodboardInputRef.current?.click()}
                >
                  <ImagePlus className="size-3.5" />
                  Add images
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {moodboard.map((img) => (
                  <div
                    key={img.id}
                    className="group relative aspect-square overflow-hidden rounded-md border border-subtle bg-card"
                  >
                    <img
                      src={resolveMediaPreviewSrc(project.id, img.path)}
                      alt={img.name ?? 'Moodboard image'}
                      className="size-full object-cover"
                    />
                    <button
                      type="button"
                      aria-label={`Remove ${img.name ?? 'moodboard image'}`}
                      onClick={() => void handleRemoveMoodboard(img.id)}
                      className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full border border-subtle bg-surface/90 text-text-primary opacity-0 transition hover:bg-card group-hover:opacity-100 focus:opacity-100"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Style frames */}
        <section className="space-y-3 border-t border-subtle pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className={sectionHeadingClass}>Style frames</h3>
            <span className="text-[11px] text-text-muted">
              {approvedCount} approved · sent to keyframes and takes
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Select value={frameCount} onValueChange={setFrameCount}>
              <SelectTrigger aria-label="Style frame count" className="h-8 w-16 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {['1', '2', '3', '4', '5', '6'].map((count) => (
                  <SelectItem key={count} value={count}>
                    {count}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <AiActionButton
              action={styleFramesAction}
              label="Generate style frames"
              busyLabel="Generating..."
              busy={isGeneratingFrames}
              size="sm"
              className="flex-1"
              onClick={() => void handleGenerateStyleFrames()}
            />
          </div>

          {styleFrames.length === 0 && !isGeneratingFrames && (
            <p className="text-xs text-text-muted">
              Generate 3–6 stills from this Treatment, then approve the ones that set the look.
            </p>
          )}

          {(styleFrames.length > 0 || isGeneratingFrames) && (
            <div className="grid grid-cols-2 gap-2.5">
              {isGeneratingFrames &&
                Array.from({ length: Number(frameCount) || 4 }).map((_, idx) => (
                  <div
                    key={`pending-${idx}`}
                    className="flex aspect-video items-center justify-center rounded-md border border-subtle bg-card text-text-muted"
                  >
                    <Loader2 className="size-4 animate-spin" />
                  </div>
                ))}
              {styleFrames.map((frame) => (
                <div
                  key={frame.id}
                  className={cn(
                    'overflow-hidden rounded-md border bg-card transition',
                    frame.approved ? 'border-text-primary' : 'border-subtle',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setPreviewFrame(frame)}
                    className="block w-full overflow-hidden focus:outline-none"
                    aria-label="View style frame"
                  >
                    <img
                      src={resolveMediaPreviewSrc(project.id, frame.path)}
                      alt="Style frame"
                      className="aspect-video w-full object-cover"
                    />
                  </button>
                  <div className="flex items-center justify-between gap-1 border-t border-subtle px-2 py-1.5">
                    <button
                      type="button"
                      aria-pressed={frame.approved}
                      disabled={busyFrameId === frame.id}
                      onClick={() => void handleToggleApproveFrame(frame)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition',
                        frame.approved
                          ? 'bg-text-primary text-surface'
                          : 'text-text-muted hover:bg-surface hover:text-text-primary',
                      )}
                    >
                      <Check className="size-3" />
                      {frame.approved ? 'Approved' : 'Approve style frame'}
                    </button>
                    <button
                      type="button"
                      aria-label="Delete style frame"
                      disabled={busyFrameId === frame.id}
                      onClick={() => void handleDeleteFrame(frame.id)}
                      className="rounded p-1 text-text-muted transition hover:bg-surface hover:text-text-primary"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <Dialog open={Boolean(previewFrame)} onOpenChange={(open) => !open && setPreviewFrame(null)}>
        <DialogContent className="max-w-3xl">
          <div className="space-y-1">
            <DialogTitle>Style frame</DialogTitle>
            {previewFrame?.modelId && (
              <DialogDescription className="font-mono text-xs">{previewFrame.modelId}</DialogDescription>
            )}
          </div>
          {previewFrame && (
            <div className="space-y-3">
              <img
                src={resolveMediaPreviewSrc(project.id, previewFrame.path)}
                alt="Style frame full preview"
                className="aspect-video w-full rounded-md border border-subtle bg-black object-contain"
              />
              <p className="text-xs text-text-muted">{previewFrame.prompt}</p>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={previewFrame.approved ? 'primary' : 'secondary'}
                  aria-pressed={previewFrame.approved}
                  disabled={busyFrameId === previewFrame.id}
                  onClick={() => void handleToggleApproveFrame(previewFrame)}
                >
                  <Check className="size-3.5" />
                  {previewFrame.approved ? 'Approved' : 'Approve style frame'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
