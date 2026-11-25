import { useState } from 'react';
import { apiJson } from '../../../services/api';
import type { FilmProject, NodeDirection, VersionNode } from '../../../types';
import { Button } from '../../ui/button';
import { Input, Textarea } from '../../ui/input';
import { LookThumbnail } from '../../ui/look-picker';
import { MoodThumbnail } from '../../ui/mood-visuals';
import { useHudDraft } from '../graph/HudDraftContext';
import {
  LIGHTING_SUGGESTIONS,
  NEGATIVE_GUARD_SUGGESTIONS,
  PACING_SUGGESTIONS,
  TONE_SUGGESTIONS,
} from './directionSuggestions';

export type DirectionOption = { title: string; description: string };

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
            className={`rounded-full border px-2 py-0.5 text-[11px] transition ${
              active
                ? 'border-focus bg-hover text-text-primary'
                : 'border-subtle text-text-muted hover:border-focus/60 hover:text-text-primary'
            }`}
          >
            {item}
          </button>
        );
      })}
    </div>
  );
}

export function DirectionChoiceHud({ node, project, onUpdateProject, onClose }: {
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
  const [guardsDraft, setGuardsDraft] = useState<string>(() => (node.direction?.negativeGuards ?? []).join(', '));
  const [busy, setBusy] = useState(false);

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
    const current = guardsDraft.split(',').map((s) => s.trim()).filter(Boolean);
    const exists = current.some((g) => g.toLowerCase() === guard.toLowerCase());
    const next = exists
      ? current.filter((g) => g.toLowerCase() !== guard.toLowerCase())
      : [...current, guard];
    setGuardsDraft(next.join(', '));
  };

  const save = async () => {
    setBusy(true);
    try {
      const result = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/direction/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: project.revision ?? 0,
          selected: selected.trim() || undefined,
          notes: normalizedDirection.notes ?? '',
          direction: normalizedDirection,
        }),
      });
      onUpdateProject(result.project);
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  };

  useHudDraft(dirty, save, { signature: JSON.stringify({ selected, normalizedDirection }) });

  return (
    <section className="space-y-3 rounded-2xl bg-surface p-4 text-text-primary">
      <header className="sticky top-0 z-20 -mx-4 -mt-4 flex items-start justify-between gap-2 rounded-t-2xl border-b border-subtle bg-surface/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
        <div>
          <h2 className="font-semibold">{node.title}</h2>
          <p className="text-xs text-text-muted">{node.artifacts.metadata?.projectDefault ? 'Inherited by project' : kind}</p>
        </div>
        <Button size="sm" variant="quiet" onClick={onClose}>Close</Button>
      </header>

      {options.length > 0 && (
        <div className="grid gap-1" aria-label={`${kind} options`}>
          {options.map((option, i) => (
            <button
              key={option.title + i}
              type="button"
              aria-pressed={selected === option.title}
              className="flex w-full items-center gap-2 rounded-md border border-subtle p-2 text-left text-xs hover:bg-hover aria-pressed:border-focus"
              onClick={() => {
                setSelected(option.title);
                setDirection((prev) => ({
                  ...prev,
                  ...(isLook ? { look: option.title } : { mood: option.title }),
                }));
              }}
            >
              {isLook
                ? <LookThumbnail value={option.title} className="h-8 w-12 shrink-0" />
                : <MoodThumbnail title={option.title} description={option.description} className="h-8 w-12 shrink-0" />}
              <span>
                <strong className="block">{option.title}</strong>
                {option.description && <span className="text-text-muted">{option.description}</span>}
              </span>
            </button>
          ))}
        </div>
      )}

      <label className="grid gap-1 text-xs">
        <span className="text-text-muted">{isLook ? 'Custom Look' : 'Custom Mood'}</span>
        <Input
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
        />
      </label>

      {!isLook ? (
        <div className="grid gap-2.5 text-xs">
          <div className="grid gap-1">
            <label className="text-text-muted" htmlFor={`dir-tone-${node.id}`}>Tone / Feel</label>
            <Input
              id={`dir-tone-${node.id}`}
              maxLength={500}
              value={direction.tone ?? ''}
              placeholder="e.g. Grounded, restrained, unsentimental"
              onChange={(e) => setDirection({ ...direction, tone: e.target.value })}
            />
            <SuggestionChips
              items={TONE_SUGGESTIONS}
              activeValue={direction.tone}
              onPick={(tone) => setDirection({ ...direction, tone })}
            />
          </div>
          <div className="grid gap-1">
            <label className="text-text-muted" htmlFor={`dir-pacing-${node.id}`}>Pacing / Rhythm</label>
            <Input
              id={`dir-pacing-${node.id}`}
              maxLength={300}
              value={direction.pacing ?? ''}
              placeholder="e.g. Unhurried & contemplative, kinetic"
              onChange={(e) => setDirection({ ...direction, pacing: e.target.value })}
            />
            <SuggestionChips
              items={PACING_SUGGESTIONS}
              activeValue={direction.pacing}
              onPick={(pacing) => setDirection({ ...direction, pacing })}
            />
          </div>
        </div>
      ) : (
        <div className="grid gap-2.5 text-xs">
          <div className="grid gap-1">
            <label className="text-text-muted" htmlFor={`dir-lighting-${node.id}`}>Lighting &amp; Atmosphere</label>
            <Input
              id={`dir-lighting-${node.id}`}
              maxLength={500}
              value={direction.lighting ?? ''}
              placeholder="e.g. Motivated warm tungsten, overcast daylight"
              onChange={(e) => setDirection({ ...direction, lighting: e.target.value })}
            />
            <SuggestionChips
              items={LIGHTING_SUGGESTIONS}
              activeValue={direction.lighting}
              onPick={(lighting) => setDirection({ ...direction, lighting })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1">
              <span className="text-text-muted">Accent Color</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={direction.paletteAccent || '#38BDF8'}
                  onChange={(e) => setDirection({ ...direction, paletteAccent: e.target.value })}
                  className="h-8 w-8 shrink-0 cursor-pointer rounded border border-subtle bg-card p-0.5"
                />
                <Input
                  maxLength={50}
                  value={direction.paletteAccent ?? ''}
                  placeholder="#38BDF8"
                  onChange={(e) => setDirection({ ...direction, paletteAccent: e.target.value })}
                />
              </div>
            </label>
            <label className="grid gap-1">
              <span className="text-text-muted">Haze</span>
              <select
                value={direction.hazeAtmosphere ?? ''}
                onChange={(e) =>
                  setDirection({
                    ...direction,
                    hazeAtmosphere: (e.target.value || undefined) as NodeDirection['hazeAtmosphere'],
                  })
                }
                className="h-8 rounded-md border border-subtle bg-surface px-2 text-xs text-text-primary"
              >
                <option value="">Default</option>
                <option value="none">None</option>
                <option value="subtle">Subtle</option>
                <option value="volumetric">Volumetric</option>
                <option value="heavy">Heavy</option>
              </select>
            </label>
          </div>
          <div className="flex items-center justify-between gap-3">
            <label className="flex-1 grid gap-1">
              <span className="text-text-muted">Film Grain ({direction.grainIntensity ?? 0}%)</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={direction.grainIntensity ?? 0}
                onChange={(e) => setDirection({ ...direction, grainIntensity: Number(e.target.value) })}
                className="w-full accent-accent-primary"
              />
            </label>
            <label className="flex items-center gap-1.5 pt-4 text-text-primary cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(direction.monochrome)}
                onChange={(e) => setDirection({ ...direction, monochrome: e.target.checked })}
              />
              <span>B&amp;W</span>
            </label>
          </div>
          <div className="grid gap-1">
            <label className="text-text-muted" htmlFor={`dir-guards-${node.id}`}>Visual Negative Guards</label>
            <Input
              id={`dir-guards-${node.id}`}
              value={guardsDraft}
              placeholder="no 3D cartoon, no oversaturated bloom"
              onChange={(e) => setGuardsDraft(e.target.value)}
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
                    className={`rounded-full border px-2 py-0.5 text-[11px] transition ${
                      active
                        ? 'border-focus bg-hover text-text-primary'
                        : 'border-subtle text-text-muted hover:border-focus/60 hover:text-text-primary'
                    }`}
                  >
                    {guard}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <label className="grid gap-1 text-xs">
        <span className="text-text-muted">{isLook ? 'Palette, lighting & texture notes' : 'Mood & direction notes'}</span>
        <Textarea
          value={direction.notes ?? ''}
          onChange={(e) => setDirection({ ...direction, notes: e.target.value })}
        />
      </label>

      {targets.length > 0 && (
        <p className="text-xs text-text-muted">
          Connected to {targets.map((edge) => project.nodes[edge.targetNodeId]?.title).filter(Boolean).join(', ')}
        </p>
      )}
      <p className="text-xs text-text-muted">{busy ? 'Saving…' : 'Changes save automatically'}</p>
    </section>
  );
}
