import { useState } from 'react';
import { ChevronDown, Plus, X } from 'lucide-react';
import { hasVisualLookShift, resolveHierarchyChain } from '../../../../../server/src/domain/treatment';
import { apiJson } from '../../../services/api';
import { toast } from '../../../services/toastService';
import type { FilmProject, TreatmentFields, VersionNode } from '../../../types';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from '../../ui';
import { cn } from '../../ui/cn';
import { AvoidChipsEditor } from './AvoidChipsEditor';

type TreatmentFieldKey = keyof TreatmentFields;

const TREATMENT_FIELD_META: Array<{ key: TreatmentFieldKey; label: string }> = [
  { key: 'mood', label: 'Mood' },
  { key: 'tone', label: 'Tone' },
  { key: 'shotLength', label: 'Shot length' },
  { key: 'cutRhythm', label: 'Cut rhythm' },
  { key: 'holds', label: 'Holds' },
  { key: 'basePresetId', label: 'Preset' },
  { key: 'look', label: 'Look' },
  { key: 'paletteAccent', label: 'Palette accent' },
  { key: 'grainIntensity', label: 'Grain' },
  { key: 'hazeAtmosphere', label: 'Haze' },
  { key: 'monochrome', label: 'Color mode' },
  { key: 'lighting', label: 'Lighting' },
  { key: 'negativeGuards', label: 'Avoid' },
];

const LOOK_PRESET_OPTIONS = [
  { id: 'editorial_grain', name: 'Editorial Grain' },
  { id: 'kinetic_type', name: 'Kinetic Type' },
  { id: 'analog_16mm', name: 'Analog 16mm' },
  { id: 'hyper_clean', name: 'Hyper Clean' },
  { id: 'pop_bold', name: 'Pop Bold' },
];

function formatFieldValue(key: TreatmentFieldKey, value: unknown): string {
  if (value === undefined || value === null) return '—';
  if (key === 'monochrome') return value ? 'B&W' : 'Color';
  if (key === 'grainIntensity') return `${value}%`;
  if (key === 'negativeGuards' && Array.isArray(value)) return value.join(', ') || 'None';
  if (key === 'basePresetId') {
    return LOOK_PRESET_OPTIONS.find((p) => p.id === value)?.name ?? String(value);
  }
  return String(value) || '—';
}

function normalizeForCompare(key: TreatmentFieldKey, value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (key === 'negativeGuards' && Array.isArray(value)) {
    const cleaned = value.map((s) => String(s).trim()).filter(Boolean);
    return cleaned.length ? cleaned : undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  return value;
}

function differsFromInherited(key: TreatmentFieldKey, candidate: unknown, inherited: unknown): boolean {
  return JSON.stringify(normalizeForCompare(key, candidate)) !== JSON.stringify(normalizeForCompare(key, inherited));
}

function defaultPrefill(key: TreatmentFieldKey, inheritedValue: TreatmentFields[TreatmentFieldKey]) {
  if (inheritedValue !== undefined) return structuredClone(inheritedValue);
  if (key === 'monochrome') return false;
  if (key === 'grainIntensity') return 0;
  if (key === 'hazeAtmosphere') return 'subtle' as const;
  if (key === 'negativeGuards') return [] as string[];
  if (key === 'basePresetId') return 'editorial_grain';
  return '';
}

interface EditorDraft {
  key: TreatmentFieldKey;
  value: TreatmentFields[TreatmentFieldKey];
  hadOriginal: boolean;
  originalValue: TreatmentFields[TreatmentFieldKey];
}

export function LookShiftSection({
  project,
  sceneNode,
  lookShift,
  onChangeLookShift,
  onUpdateProject,
}: {
  project: FilmProject;
  sceneNode: VersionNode;
  lookShift: Partial<TreatmentFields>;
  onChangeLookShift: (next: Partial<TreatmentFields>) => void;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [editorDraft, setEditorDraft] = useState<EditorDraft | null>(null);
  const [creatingTreatment, setCreatingTreatment] = useState(false);

  const chain = resolveHierarchyChain(project, sceneNode);
  const storyNode = chain.find((n) => n.stage === 'story');
  const treatmentEdge = storyNode
    ? Object.values(project.edges ?? {}).find(
        (e) => e.type === 'treatment' && e.targetNodeId === storyNode.id,
      )
    : undefined;
  const linkedTreatment = treatmentEdge ? project.nodes[treatmentEdge.sourceNodeId] : undefined;
  const inherited: TreatmentFields = linkedTreatment?.treatment ?? {};

  const activeKeys = (Object.keys(lookShift) as TreatmentFieldKey[]).filter(
    (key) => lookShift[key] !== undefined,
  );

  const handleAddAndLinkTreatment = async () => {
    if (!storyNode) return;
    setCreatingTreatment(true);
    try {
      const created = await apiJson<{ node: VersionNode; project: FilmProject }>(
        `/api/projects/${project.id}/nodes`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stage: 'treatment', title: 'Treatment' }),
        },
      );
      const linked = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/treatment-links`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: created.project.revision ?? 0,
            treatmentId: created.node.id,
            storyId: storyNode.id,
          }),
        },
      );
      onUpdateProject(linked.project);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to create Treatment');
    } finally {
      setCreatingTreatment(false);
    }
  };

  const openEditorForField = (key: TreatmentFieldKey) => {
    const hadOriginal = lookShift[key] !== undefined;
    const initialValue = hadOriginal
      ? structuredClone(lookShift[key])
      : defaultPrefill(key, inherited[key]);
    setEditorDraft({
      key,
      value: initialValue,
      hadOriginal,
      originalValue: hadOriginal ? structuredClone(lookShift[key]) : undefined,
    });
  };

  const handleEditorChange = <K extends TreatmentFieldKey>(
    key: K,
    nextVal: TreatmentFields[K],
  ) => {
    setEditorDraft((prev) => (prev && prev.key === key ? { ...prev, value: nextVal } : prev));
    if (differsFromInherited(key, nextVal, inherited[key])) {
      onChangeLookShift({ ...lookShift, [key]: nextVal });
    } else if (lookShift[key] !== undefined) {
      const next = { ...lookShift };
      delete next[key];
      onChangeLookShift(next);
    }
  };

  const handleCancelEditor = () => {
    if (!editorDraft) return;
    const { key, hadOriginal, originalValue } = editorDraft;
    if (hadOriginal) {
      onChangeLookShift({ ...lookShift, [key]: originalValue });
    } else if (lookShift[key] !== undefined) {
      const next = { ...lookShift };
      delete next[key];
      onChangeLookShift(next);
    }
    setEditorDraft(null);
  };

  const handleRemoveField = (key: TreatmentFieldKey) => {
    const next = { ...lookShift };
    delete next[key];
    onChangeLookShift(next);
    if (editorDraft?.key === key) setEditorDraft(null);
  };

  const renderInlineEditor = (draft: EditorDraft) => {
    const { key, value: val } = draft;
    const meta = TREATMENT_FIELD_META.find((m) => m.key === key);
    const inheritedVal = inherited[key];

    return (
      <div className="space-y-1.5 rounded-lg border border-subtle bg-card p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-text-primary">{meta?.label ?? key}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelEditor}
              className="text-[11px] text-text-muted hover:text-text-primary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setEditorDraft(null)}
              className="text-[11px] font-medium text-text-primary hover:underline"
            >
              Done
            </button>
          </div>
        </div>

        {key === 'monochrome' ? (
          <div className="flex items-center gap-2">
            <Switch
              checked={Boolean(val)}
              onCheckedChange={(checked) => handleEditorChange('monochrome', checked)}
            />
            <span className="text-xs text-text-primary">{val ? 'B&W' : 'Color'}</span>
          </div>
        ) : key === 'grainIntensity' ? (
          <div className="space-y-1">
            <div className="text-[11px] text-text-muted">{Number(val ?? 0)}%</div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Number(val ?? 0)}
              onChange={(e) => handleEditorChange('grainIntensity', Number(e.target.value))}
              className="w-full accent-accent-primary"
            />
          </div>
        ) : key === 'hazeAtmosphere' ? (
          <Select
            value={(val as string) || 'subtle'}
            onValueChange={(value) =>
              handleEditorChange('hazeAtmosphere', value as TreatmentFields['hazeAtmosphere'])
            }
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None</SelectItem>
              <SelectItem value="subtle">Subtle</SelectItem>
              <SelectItem value="volumetric">Volumetric</SelectItem>
              <SelectItem value="heavy">Heavy</SelectItem>
            </SelectContent>
          </Select>
        ) : key === 'basePresetId' ? (
          <Select
            value={(val as string) || 'editorial_grain'}
            onValueChange={(value) => handleEditorChange('basePresetId', value)}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LOOK_PRESET_OPTIONS.map((preset) => (
                <SelectItem key={preset.id} value={preset.id}>
                  {preset.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : key === 'paletteAccent' ? (
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              value={(typeof val === 'string' && val) || '#38BDF8'}
              onChange={(e) => handleEditorChange('paletteAccent', e.target.value)}
              className="h-7 w-7 shrink-0 cursor-pointer rounded-md border border-subtle bg-surface p-0.5"
            />
            <Input
              maxLength={50}
              className="h-8 text-xs"
              value={typeof val === 'string' ? val : ''}
              placeholder="#38BDF8"
              onChange={(e) => handleEditorChange('paletteAccent', e.target.value)}
            />
          </div>
        ) : key === 'negativeGuards' ? (
          <AvoidChipsEditor
            value={Array.isArray(val) ? val : []}
            onChange={(next) => handleEditorChange('negativeGuards', next)}
          />
        ) : (
          <Input
            className="h-8 text-xs"
            value={typeof val === 'string' ? val : ''}
            placeholder={`Override ${meta?.label.toLowerCase() ?? key}…`}
            onChange={(e) => handleEditorChange(key, e.target.value)}
          />
        )}

        <div className="text-[11px] text-text-muted">
          Inherited: {formatFieldValue(key, inheritedVal)}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-2.5 border-t border-subtle pt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="block text-[10px] font-mono uppercase tracking-wider text-text-muted">
          Look shift
        </span>
        {linkedTreatment && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="sm" variant="secondary">
                Shift look
                <ChevronDown className="size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {TREATMENT_FIELD_META.map((item) => (
                <DropdownMenuItem key={item.key} onSelect={() => openEditorForField(item.key)}>
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {!linkedTreatment ? (
        <div className="space-y-2 rounded-lg border border-subtle bg-card p-3">
          <p className="text-xs text-text-muted">
            Connect a Treatment to the Story to shift its look.
          </p>
          {storyNode && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={creatingTreatment}
              onClick={() => void handleAddAndLinkTreatment()}
            >
              <Plus className="size-3" />
              Add Treatment
            </Button>
          )}
        </div>
      ) : (
        <>
          {activeKeys.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {activeKeys.map((key) => {
                const label = TREATMENT_FIELD_META.find((m) => m.key === key)?.label ?? key;
                const active = editorDraft?.key === key;
                return (
                  <span
                    key={key}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs transition',
                      active
                        ? 'border-text-primary bg-card text-text-primary'
                        : 'border-subtle bg-card text-text-primary',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => (active ? setEditorDraft(null) : openEditorForField(key))}
                      className="text-left hover:underline"
                    >
                      {label}: {formatFieldValue(key, lookShift[key])}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveField(key)}
                      className="rounded-full p-0.5 text-text-muted transition hover:text-text-primary"
                      aria-label={`Remove ${label} shift`}
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-text-muted">
              Inheriting Story Treatment
              {inherited.mood || inherited.look
                ? `: ${[inherited.mood, inherited.look].filter(Boolean).join(' · ')}`
                : '.'}
            </p>
          )}

          {hasVisualLookShift(lookShift) && (
            <p className="text-[11px] text-text-muted">
              Style frames are not sent for this scene while its look is shifted.
            </p>
          )}

          {editorDraft && renderInlineEditor(editorDraft)}
        </>
      )}
    </div>
  );
}
