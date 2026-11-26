import { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  Palette,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { apiJson } from '../../../services/api';
import { toast } from '../../../services/toastService.js';
import { useSkillGeneration } from '../../../services/useSkillGeneration';
import type { FilmProject, NodeDirection, VersionNode } from '../../../types';
import { LookThumbnail } from '../../ui/look-picker';
import { MoodThumbnail } from '../../ui/mood-visuals';
import { GenerationFeedback } from '../../ui/generation-feedback';
import { cn } from '../../ui/cn';
import { useHudDraft } from '../graph/HudDraftContext';
import {
  LIGHTING_SUGGESTIONS,
  NEGATIVE_GUARD_SUGGESTIONS,
  PACING_SUGGESTIONS,
  TONE_SUGGESTIONS,
} from './directionSuggestions';

export type DirectionOption = { title: string; description: string };

const fieldLabelClass = 'block text-[10px] font-mono uppercase text-text-muted';
const inputClass =
  'w-full px-2.5 py-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition';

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

export function DirectionChoiceHud({
  node,
  project,
  onUpdateProject,
  onClose,
}: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
}) {
  const isLook = node.type === 'direction.look';
  const kind = isLook ? 'Visual Look' : 'Mood & Tone';
  const options = (node.artifacts.metadata?.options ?? []) as DirectionOption[];
  const [selected, setSelected] = useState<string>(node.artifacts.metadata?.selected ?? '');
  const [direction, setDirection] = useState<NodeDirection>(() => ({ ...(node.direction ?? {}) }));
  const [guardsDraft, setGuardsDraft] = useState<string>(() =>
    (node.direction?.negativeGuards ?? []).join(', '),
  );
  const [activeTab, setActiveTab] = useState<'primary' | 'secondary'>('primary');
  const [optionIdx, setOptionIdx] = useState(() => {
    const idx = options.findIndex((o) => o.title === (node.artifacts.metadata?.selected ?? ''));
    return idx >= 0 ? idx : 0;
  });
  const [steerPrompt, setSteerPrompt] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const generation = useSkillGeneration(node.modelEngine, 'story');
  const isRefining = generation.running;

  useEffect(() => {
    const idx = options.findIndex((o) => o.title === selected);
    if (idx >= 0) setOptionIdx(idx);
  }, [selected, options]);

  const normalizedDirection: NodeDirection = {
    ...direction,
    ...(isLook
      ? {
          negativeGuards: guardsDraft
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }
      : {}),
  };

  const dirty =
    selected !== (node.artifacts.metadata?.selected ?? '') ||
    JSON.stringify(normalizedDirection) !== JSON.stringify(node.direction ?? {});

  const targets = Object.values(project.edges ?? {}).filter(
    (edge) => edge.sourceNodeId === node.id && edge.type?.startsWith('direction_'),
  );

  const toggleGuardSuggestion = (guard: string) => {
    const current = guardsDraft
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = current.some((g) => g.toLowerCase() === guard.toLowerCase());
    const next = exists
      ? current.filter((g) => g.toLowerCase() !== guard.toLowerCase())
      : [...current, guard];
    setGuardsDraft(next.join(', '));
  };

  const save = async () => {
    setBusy(true);
    try {
      const result = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/direction/${node.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: project.revision ?? 0,
            selected: selected.trim() || undefined,
            notes: normalizedDirection.notes ?? '',
            direction: normalizedDirection,
          }),
        },
      );
      onUpdateProject(result.project);
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = () => {
    setSelected(node.artifacts.metadata?.selected ?? '');
    setDirection({ ...(node.direction ?? {}) });
    setGuardsDraft((node.direction?.negativeGuards ?? []).join(', '));
  };

  useHudDraft(dirty, save);

  const handleCopy = () => {
    const lines = [
      `${kind.toUpperCase()}: ${selected || (isLook ? direction.look : direction.mood) || 'Custom'}`,
      !isLook && direction.tone && `TONE: ${direction.tone}`,
      !isLook && direction.pacing && `PACING: ${direction.pacing}`,
      isLook && direction.lighting && `LIGHTING: ${direction.lighting}`,
      isLook && direction.paletteAccent && `ACCENT COLOR: ${direction.paletteAccent}`,
      isLook && direction.hazeAtmosphere && `HAZE: ${direction.hazeAtmosphere}`,
      isLook && direction.grainIntensity ? `FILM GRAIN: ${direction.grainIntensity}%` : '',
      isLook && direction.monochrome ? 'COLOR MODE: B&W' : '',
      isLook && guardsDraft.trim() && `NEGATIVE GUARDS: ${guardsDraft.trim()}`,
      normalizedDirection.notes && `NOTES: ${normalizedDirection.notes}`,
    ].filter(Boolean);
    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    toast.success(`${kind} copied to clipboard`);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRefine = async () => {
    if (!steerPrompt.trim()) return;
    if (dirty && !(await save())) return;
    const ideaNode = Object.values(project.nodes).find((n) => n.stage === 'ideation');
    const res = await generation.run<{
      result?: { selected?: string; direction?: NodeDirection };
      project?: FilmProject;
    }>({
      skillId: 'skill-direction-refine',
      projectId: project.id,
      targetNodeId: node.id,
      modelEngine: node.modelEngine,
      modelName: node.modelName?.trim() || undefined,
      input: {
        kind: isLook ? 'look' : 'mood',
        steer: steerPrompt.trim(),
        ...(selected ? { selected } : {}),
        direction: normalizedDirection,
        ...(ideaNode?.artifacts?.logLine || ideaNode?.prompt
          ? { premise: ideaNode.artifacts?.logLine || ideaNode.prompt }
          : {}),
      },
    });
    if (res?.result?.direction) {
      if (res.project) onUpdateProject(res.project);
      if (res.result.selected) setSelected(res.result.selected);
      setDirection((prev) => ({ ...prev, ...res.result!.direction }));
      if (Array.isArray(res.result.direction.negativeGuards)) {
        setGuardsDraft(res.result.direction.negativeGuards.join(', '));
      }
      setSteerPrompt('');
      toast.success(`Refined ${kind}`);
    }
  };

  const safeOptionIdx = Math.min(optionIdx, Math.max(0, options.length - 1));
  const currentOption = options[safeOptionIdx];

  return (
    <div className="w-[400px] max-h-[82vh] flex flex-col overflow-hidden rounded-2xl bg-surface border border-subtle shadow-2xl text-text-primary z-30 select-none animate-in fade-in zoom-in-95 duration-150">
      {/* Sticky HUD Header & Tabs */}
      <div className="shrink-0 bg-surface border-b border-subtle">
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b border-subtle">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-card border border-subtle text-text-primary">
              {isLook ? <Palette className="size-3.5" /> : <SlidersHorizontal className="size-3.5" />}
            </div>
            <div className="min-w-0 flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-text-primary">
                {node.title || kind}
              </span>
              {node.artifacts.metadata?.projectDefault && (
                <span className="shrink-0 rounded-md bg-card border border-subtle px-1.5 py-0.5 text-[10px] font-mono text-text-muted">
                  Project default
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
              title={copied ? 'Copied' : `Copy ${kind}`}
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
              title="Close HUD"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Clean Underline Tabs */}
        <div className="grid grid-cols-2">
          {(
            [
              { id: 'primary', label: isLook ? 'Look' : 'Mood' },
              { id: 'secondary', label: isLook ? 'Color & Texture' : 'Notes' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'py-2 text-xs font-medium border-b-2 -mb-px transition',
                activeTab === tab.id
                  ? 'border-text-primary text-text-primary'
                  : 'border-transparent text-text-muted hover:text-text-primary',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
        <GenerationFeedback {...generation} onStop={generation.stop} />

        {activeTab === 'primary' ? (
          <div className="space-y-3">
            {/* Horizontal Option Selector with Full-Height Edge Controls */}
            {currentOption && (
              <div
                aria-label={`${kind} options`}
                className={cn(
                  'flex items-stretch rounded-xl border overflow-hidden transition',
                  selected === currentOption.title
                    ? 'border-text-primary bg-card'
                    : 'border-subtle bg-card/70 hover:border-text-muted/70 hover:bg-card',
                )}
              >
                <button
                  type="button"
                  disabled={options.length <= 1}
                  onClick={() => setOptionIdx((prev) => (prev - 1 + options.length) % options.length)}
                  className="w-7 shrink-0 flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface/60 transition disabled:opacity-30"
                  title="Previous option"
                >
                  <ChevronLeft className="size-3.5" />
                </button>

                <button
                  type="button"
                  aria-pressed={selected === currentOption.title}
                  onClick={() => {
                    setSelected(currentOption.title);
                    setDirection((prev) => ({
                      ...prev,
                      ...(isLook ? { look: currentOption.title } : { mood: currentOption.title }),
                    }));
                  }}
                  className="flex-1 min-w-0 py-2.5 px-1.5 text-left flex items-center gap-2.5 cursor-pointer"
                >
                  {isLook ? (
                    <LookThumbnail value={currentOption.title} className="h-10 w-14 shrink-0 rounded-md" />
                  ) : (
                    <MoodThumbnail
                      title={currentOption.title}
                      description={currentOption.description}
                      className="h-10 w-14 shrink-0 rounded-md"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <p className="text-sm font-medium text-text-primary leading-snug truncate">
                        {currentOption.title}
                      </p>
                      {selected === currentOption.title && (
                        <Check className="size-3.5 shrink-0 text-text-primary" />
                      )}
                    </div>
                    {currentOption.description && (
                      <p className="text-xs text-text-muted leading-snug line-clamp-2">
                        {currentOption.description}
                      </p>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  disabled={options.length <= 1}
                  onClick={() => setOptionIdx((prev) => (prev + 1) % options.length)}
                  className="w-7 shrink-0 flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface/60 transition disabled:opacity-30"
                  title="Next option"
                >
                  <ChevronRight className="size-3.5" />
                </button>
              </div>
            )}

            {/* Custom Mood / Look */}
            <div>
              <label className={cn(fieldLabelClass, 'mb-1')}>
                {isLook ? 'Custom Look' : 'Custom Mood'}
              </label>
              <input
                type="text"
                maxLength={500}
                value={isLook ? (direction.look ?? selected) : (direction.mood ?? selected)}
                placeholder={isLook ? 'Or describe a custom visual look…' : 'Or describe a custom mood…'}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelected(val);
                  setDirection((prev) => ({
                    ...prev,
                    ...(isLook ? { look: val } : { mood: val }),
                  }));
                }}
                className={inputClass}
              />
            </div>

            {!isLook ? (
              <>
                <div className="space-y-1.5">
                  <label className={fieldLabelClass} htmlFor={`dir-tone-${node.id}`}>
                    Tone / Feel
                  </label>
                  <input
                    id={`dir-tone-${node.id}`}
                    type="text"
                    maxLength={500}
                    value={direction.tone ?? ''}
                    placeholder="e.g. Grounded, restrained, unsentimental"
                    onChange={(e) => setDirection({ ...direction, tone: e.target.value })}
                    className={inputClass}
                  />
                  <SuggestionChips
                    items={TONE_SUGGESTIONS}
                    activeValue={direction.tone}
                    onPick={(tone) => setDirection({ ...direction, tone })}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className={fieldLabelClass} htmlFor={`dir-pacing-${node.id}`}>
                    Scene Rhythm
                  </label>
                  <input
                    id={`dir-pacing-${node.id}`}
                    type="text"
                    maxLength={300}
                    value={direction.pacing ?? ''}
                    placeholder="e.g. Unhurried & contemplative, kinetic"
                    onChange={(e) => setDirection({ ...direction, pacing: e.target.value })}
                    className={inputClass}
                  />
                  <SuggestionChips
                    items={PACING_SUGGESTIONS}
                    activeValue={direction.pacing}
                    onPick={(pacing) => setDirection({ ...direction, pacing })}
                  />
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <label className={fieldLabelClass} htmlFor={`dir-lighting-${node.id}`}>
                  Lighting &amp; Atmosphere
                </label>
                <input
                  id={`dir-lighting-${node.id}`}
                  type="text"
                  maxLength={500}
                  value={direction.lighting ?? ''}
                  placeholder="e.g. Motivated warm tungsten, overcast daylight"
                  onChange={(e) => setDirection({ ...direction, lighting: e.target.value })}
                  className={inputClass}
                />
                <SuggestionChips
                  items={LIGHTING_SUGGESTIONS}
                  activeValue={direction.lighting}
                  onPick={(lighting) => setDirection({ ...direction, lighting })}
                />
              </div>
            )}
          </div>
        ) : isLook ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={cn(fieldLabelClass, 'mb-1')}>Accent Color</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={direction.paletteAccent || '#38BDF8'}
                    onChange={(e) => setDirection({ ...direction, paletteAccent: e.target.value })}
                    className={cn(
                      'h-8 w-8 shrink-0 cursor-pointer rounded-lg border border-subtle bg-card p-0.5 transition',
                      !direction.paletteAccent && 'opacity-50',
                    )}
                  />
                  <div className="relative flex-1 flex items-center">
                    <input
                      type="text"
                      maxLength={50}
                      value={direction.paletteAccent ?? ''}
                      placeholder="Default"
                      onChange={(e) =>
                        setDirection({ ...direction, paletteAccent: e.target.value || undefined })
                      }
                      className={cn(inputClass, direction.paletteAccent && 'pr-7')}
                    />
                    {direction.paletteAccent && (
                      <button
                        type="button"
                        onClick={() => setDirection({ ...direction, paletteAccent: undefined })}
                        className="absolute right-1.5 p-0.5 rounded text-text-muted hover:text-text-primary transition"
                        title="Clear accent color"
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div>
                <label className={cn(fieldLabelClass, 'mb-1')}>Haze</label>
                <select
                  value={direction.hazeAtmosphere ?? ''}
                  onChange={(e) =>
                    setDirection({
                      ...direction,
                      hazeAtmosphere: (e.target.value || undefined) as NodeDirection['hazeAtmosphere'],
                    })
                  }
                  className="w-full h-8 rounded-lg border border-subtle bg-card px-2 text-xs text-text-primary focus:border-text-primary focus:outline-none cursor-pointer"
                >
                  <option value="">Default</option>
                  <option value="none">None</option>
                  <option value="subtle">Subtle</option>
                  <option value="volumetric">Volumetric</option>
                  <option value="heavy">Heavy</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="flex-1 space-y-1">
                <span className={fieldLabelClass}>
                  Film Grain ({direction.grainIntensity ?? 0}%)
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={direction.grainIntensity ?? 0}
                  onChange={(e) =>
                    setDirection({ ...direction, grainIntensity: Number(e.target.value) })
                  }
                  className="w-full accent-accent-primary"
                />
              </label>
              <label className="flex items-center gap-1.5 pt-3 text-xs text-text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(direction.monochrome)}
                  onChange={(e) => setDirection({ ...direction, monochrome: e.target.checked })}
                />
                <span>B&amp;W</span>
              </label>
            </div>

            <div className="space-y-1.5">
              <label className={fieldLabelClass} htmlFor={`dir-guards-${node.id}`}>
                Visual Negative Guards
              </label>
              <input
                id={`dir-guards-${node.id}`}
                type="text"
                value={guardsDraft}
                placeholder="no 3D cartoon, no oversaturated bloom"
                onChange={(e) => setGuardsDraft(e.target.value)}
                className={inputClass}
              />
              <div className="flex flex-wrap gap-1 pt-0.5">
                {NEGATIVE_GUARD_SUGGESTIONS.map((guard) => {
                  const active = guardsDraft
                    .split(',')
                    .map((s) => s.trim().toLowerCase())
                    .includes(guard.toLowerCase());
                  return (
                    <button
                      key={guard}
                      type="button"
                      onClick={() => toggleGuardSuggestion(guard)}
                      className={cn(
                        'rounded-full border px-2 py-0.5 text-[11px] transition',
                        active
                          ? 'border-text-primary bg-card text-text-primary'
                          : 'border-subtle text-text-muted hover:border-text-muted hover:text-text-primary',
                      )}
                    >
                      {guard}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className={cn(fieldLabelClass, 'mb-1')}>Palette, lighting &amp; texture notes</label>
              <textarea
                rows={3}
                value={direction.notes ?? ''}
                placeholder="Additional visual texture or lens notes..."
                onChange={(e) => setDirection({ ...direction, notes: e.target.value })}
                className="w-full p-2.5 rounded-xl bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted leading-relaxed focus:border-text-primary focus:outline-none resize-none transition"
              />
            </div>

            {targets.length > 0 && (
              <p className="text-xs text-text-muted">
                Connected to{' '}
                {targets
                  .map((edge) => project.nodes[edge.targetNodeId]?.title)
                  .filter(Boolean)
                  .join(', ')}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className={cn(fieldLabelClass, 'mb-1')}>Mood &amp; direction notes</label>
              <textarea
                rows={4}
                value={direction.notes ?? ''}
                placeholder="Emotional tone, pacing, or performance notes..."
                onChange={(e) => setDirection({ ...direction, notes: e.target.value })}
                className="w-full p-2.5 rounded-xl bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted leading-relaxed focus:border-text-primary focus:outline-none resize-none transition"
              />
            </div>

            {targets.length > 0 && (
              <p className="text-xs text-text-muted">
                Connected to{' '}
                {targets
                  .map((edge) => project.nodes[edge.targetNodeId]?.title)
                  .filter(Boolean)
                  .join(', ')}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Sticky Footer Bar */}
      <div className="shrink-0 px-4 py-3 border-t border-subtle bg-surface space-y-2">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            disabled={isRefining}
            value={steerPrompt}
            onChange={(e) => setSteerPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isRefining && steerPrompt.trim()) {
                e.preventDefault();
                void handleRefine();
              }
            }}
            placeholder={
              isLook
                ? 'Steer look (e.g. "Harsher sodium-vapor night")...'
                : 'Steer mood (e.g. "Warmer 90s nostalgia")...'
            }
            className="flex-1 px-2.5 py-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition"
          />
          <button
            type="button"
            onClick={() => void handleRefine()}
            disabled={isRefining || !steerPrompt.trim()}
            className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-primary transition disabled:opacity-50"
          >
            {isRefining ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <Sparkles className="size-3" />
            )}
            <span>{isRefining ? 'Refining…' : 'Refine'}</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-text-muted">
          <span>{dirty ? 'Unsaved changes' : isSaved ? '✓ Applied' : 'Up to date'}</span>
          {dirty && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={handleCancel}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save()}
                className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-primary transition disabled:opacity-50"
              >
                {busy ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                <span>{busy ? 'Applying…' : 'Apply'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
