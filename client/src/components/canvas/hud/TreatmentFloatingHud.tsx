import { useState } from 'react';
import { Check, Copy, Palette } from 'lucide-react';
import { LOOK_PRESETS } from '../../../../../server/src/domain/lookPresets';
import { describeTreatment } from '../../../../../server/src/domain/treatmentPrompt';
import type { FilmProject, VersionNode } from '../../../types';
import { type ProjectJob } from '../../activity/projectJobs';
import { GrainSelect, HazeSelect, PaletteInput } from '../../treatment/TreatmentFieldInputs';
import { TreatmentImageWall } from '../../treatment/TreatmentImageWall';
import { useTreatmentEditor } from '../../treatment/useTreatmentEditor';
import {
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '../../ui';
import { cn } from '../../ui/cn';
import { ChipListEditor } from './ChipListEditor';
import {
  LIGHTING_SUGGESTIONS,
  NEGATIVE_GUARD_SUGGESTIONS,
  PACING_SUGGESTIONS,
} from './directionSuggestions';

const NOT_SET = '__not_set__';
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
  const { draft, setDraft, cleanedDraft, flushDraft, saveFailed, retry, projectRef } =
    useTreatmentEditor({ node, project, onUpdateProject });
  const [copied, setCopied] = useState(false);

  const avoidList = draft.avoid ?? [];

  const handleCopy = () => {
    const brief = describeTreatment(cleanedDraft);
    if (!brief) return;
    void navigator.clipboard.writeText(brief);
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
            {saveFailed && (
              <span className="flex items-center gap-1.5 text-[11px] text-warning">
                Not saved
                <button
                  type="button"
                  onClick={() => void retry()}
                  className="underline hover:text-text-primary"
                >
                  Retry
                </button>
              </span>
            )}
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

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        <div className="space-y-1">
          <Label htmlFor={`treatment-feel-${node.id}`} className={fieldLabelClass}>
            Feel
          </Label>
          <Input
            id={`treatment-feel-${node.id}`}
            className="h-8 text-xs"
            maxLength={500}
            value={draft.feel ?? ''}
            placeholder="e.g. Melancholic, tense, intimate"
            onChange={(e) => setDraft((prev) => ({ ...prev, feel: e.target.value }))}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={`treatment-preset-${node.id}`} className={fieldLabelClass}>
            Look preset
          </Label>
          <Select
            value={draft.lookPresetId || NOT_SET}
            onValueChange={(value) =>
              setDraft((prev) => ({
                ...prev,
                lookPresetId: value === NOT_SET ? undefined : value,
              }))
            }
          >
            <SelectTrigger id={`treatment-preset-${node.id}`} className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NOT_SET}>Not set</SelectItem>
              {LOOK_PRESETS.map((preset) => (
                <SelectItem key={preset.id} value={preset.id}>
                  {preset.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`treatment-look-words-${node.id}`} className={fieldLabelClass}>
            Look in your words
          </Label>
          <Textarea
            id={`treatment-look-words-${node.id}`}
            rows={2}
            maxLength={500}
            value={draft.lookWords ?? ''}
            placeholder="e.g. Warm 35mm film, soft halation, muted earth tones"
            onChange={(e) => setDraft((prev) => ({ ...prev, lookWords: e.target.value }))}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <Label htmlFor={`treatment-grain-${node.id}`} className={fieldLabelClass}>
              Grain
            </Label>
            <GrainSelect
              id={`treatment-grain-${node.id}`}
              value={draft.grain}
              onChange={(grain) => setDraft((prev) => ({ ...prev, grain }))}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor={`treatment-haze-${node.id}`} className={fieldLabelClass}>
              Haze
            </Label>
            <HazeSelect
              id={`treatment-haze-${node.id}`}
              value={draft.haze}
              onChange={(haze) => setDraft((prev) => ({ ...prev, haze }))}
            />
          </div>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`treatment-lighting-${node.id}`} className={fieldLabelClass}>
            Light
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

        <div className="space-y-1">
          <span className={fieldLabelClass}>Palette</span>
          <PaletteInput
            id={`treatment-palette-${node.id}`}
            value={draft.palette}
            onChange={(palette) => setDraft((prev) => ({ ...prev, palette }))}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={`treatment-pace-${node.id}`} className={fieldLabelClass}>
            Pace
          </Label>
          <Input
            id={`treatment-pace-${node.id}`}
            className="h-8 text-xs"
            maxLength={500}
            value={draft.pace ?? ''}
            placeholder="e.g. Unhurried, 4–8s shots with 1.5s holds"
            onChange={(e) => setDraft((prev) => ({ ...prev, pace: e.target.value }))}
          />
          <SuggestionChips
            items={PACING_SUGGESTIONS}
            activeValue={draft.pace}
            onPick={(pace) => setDraft((prev) => ({ ...prev, pace }))}
          />
        </div>

        <div className="space-y-2">
          <span className={fieldLabelClass}>Avoid</span>
          <ChipListEditor
            value={avoidList}
            onChange={(next) =>
              setDraft((prev) => ({
                ...prev,
                avoid: next.length ? next : undefined,
              }))
            }
            suggestions={NEGATIVE_GUARD_SUGGESTIONS}
          />
        </div>

        <TreatmentImageWall
          node={node}
          project={project}
          projectJobs={projectJobs}
          onUpdateProject={onUpdateProject}
          flushDraft={flushDraft}
          projectRef={projectRef}
          columns="panel"
        />
      </div>
    </div>
  );
}
