import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Palette, X } from 'lucide-react';
import { apiFetch, apiJson } from '../../../services/api';
import { toast } from '../../../services/toastService.js';
import type { FilmProject, TreatmentFields, VersionNode } from '../../../types';
import {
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

export function TreatmentFloatingHud({
  node,
  project,
  onUpdateProject,
}: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const initialTreatment = useMemo(() => cleanTreatmentFields(node.treatment ?? {}), [node.treatment]);
  const [draft, setDraft] = useState<TreatmentFields>(() => ({ ...(node.treatment ?? {}) }));
  const [presets, setPresets] = useState<StylePresetOption[]>(FALLBACK_LOOK_PRESETS);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDraft({ ...(node.treatment ?? {}) });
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
        </section>

        {/* Avoid */}
        <section className="space-y-2.5 border-t border-subtle pt-4">
          <h3 className={sectionHeadingClass}>Avoid</h3>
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
        </section>
      </div>
    </div>
  );
}
