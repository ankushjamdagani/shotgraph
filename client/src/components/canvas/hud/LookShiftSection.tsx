import { resolveAncestorIdea } from '../../../../../server/src/domain/idea';
import { useState } from 'react';
import { ChevronDown, Plus, X } from 'lucide-react';
import { LOOK_PRESETS, lookPreset } from '../../../../../server/src/domain/lookPresets';
import {
  BLACK_AND_WHITE,
  hasVisualLookShift,
  resolveHierarchyChain,
  storyTone,
} from '../../../../../server/src/domain/treatment';
import { apiJson } from '../../../services/api';
import { toast } from '../../../services/toastService';
import type { FilmProject, TreatmentFields, VersionNode } from '../../../types';
import { GrainSelect, HazeSelect, PaletteInput } from '../../treatment/TreatmentFieldInputs';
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
} from '../../ui';
import { cn } from '../../ui/cn';
import { ChipListEditor } from './ChipListEditor';

type TreatmentFieldKey = keyof TreatmentFields;

const TREATMENT_FIELD_META: Array<{ key: TreatmentFieldKey; label: string }> = [
  { key: 'feel', label: 'Feel' },
  { key: 'lookPresetId', label: 'Look preset' },
  { key: 'lookWords', label: 'Look in your words' },
  { key: 'grain', label: 'Grain' },
  { key: 'haze', label: 'Haze' },
  { key: 'lighting', label: 'Light' },
  { key: 'palette', label: 'Palette' },
  { key: 'pace', label: 'Pace' },
  { key: 'avoid', label: 'Avoid' },
];

const formatLevel = (value: unknown) => {
  const text = String(value);
  return text ? text[0].toUpperCase() + text.slice(1).replaceAll('_', ' ') : '—';
};

function formatFieldValue(key: TreatmentFieldKey, value: unknown): string {
  if (value === undefined || value === null) return '—';
  if (key === 'palette') {
    if (value === BLACK_AND_WHITE) return 'Black and white';
    if (Array.isArray(value)) return value.join(', ') || '—';
    return '—';
  }
  if (key === 'avoid' && Array.isArray(value)) return value.join(', ') || 'None';
  if (key === 'lookPresetId') {
    return lookPreset(String(value))?.name ?? String(value);
  }
  if (key === 'grain' || key === 'haze') return formatLevel(value);
  return String(value) || '—';
}

function normalizeForCompare(key: TreatmentFieldKey, value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (key === 'avoid' && Array.isArray(value)) {
    const cleaned = value.map((s) => String(s).trim()).filter(Boolean);
    return cleaned.length ? cleaned : undefined;
  }
  if (key === 'palette' && Array.isArray(value)) {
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
  // Nothing is stored until the director chooses, so show these as unset.
  if (key === 'grain' || key === 'haze' || key === 'palette' || key === 'lookPresetId') return undefined;
  if (key === 'avoid') return [] as string[];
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
  const inherited: TreatmentFields = { ...storyTone(storyNode, resolveAncestorIdea<NonNullable<typeof storyNode>>(project, storyNode)), ...(linkedTreatment?.treatment ?? {}) };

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
          body: JSON.stringify({ stage: 'treatment', title: 'Look' }),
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
      toast.error(error instanceof Error ? error.message : 'Failed to create Look');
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
    if (nextVal !== undefined && differsFromInherited(key, nextVal, inherited[key])) {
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
    const controlId = `look-shift-${key}-${sceneNode.id}`;

    return (
      <div className="space-y-1.5 rounded-lg border border-subtle bg-card p-2.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={controlId} className="text-xs font-medium text-text-primary">
            {meta?.label ?? key}
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelEditor}
              className="text-xs text-text-muted hover:text-text-primary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setEditorDraft(null)}
              className="text-xs font-medium text-text-primary hover:underline"
            >
              Done
            </button>
          </div>
        </div>

        {key === 'grain' ? (
          <GrainSelect
            id={controlId}
            value={val as TreatmentFields['grain']}
            unsetLabel="Same as Story"
            onChange={(next) => handleEditorChange('grain', next)}
          />
        ) : key === 'haze' ? (
          <HazeSelect
            id={controlId}
            value={val as TreatmentFields['haze']}
            unsetLabel="Same as Story"
            onChange={(next) => handleEditorChange('haze', next)}
          />
        ) : key === 'lookPresetId' ? (
          <Select
            value={(val as string) || '__not_set__'}
            onValueChange={(value) =>
              handleEditorChange('lookPresetId', value === '__not_set__' ? undefined : value)
            }
          >
            <SelectTrigger id={controlId} className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__not_set__">Same as Story</SelectItem>
              {LOOK_PRESETS.map((preset) => (
                <SelectItem key={preset.id} value={preset.id}>
                  {preset.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : key === 'palette' ? (
          <PaletteInput
            id={controlId}
            value={val as TreatmentFields['palette']}
            onChange={(next) => handleEditorChange('palette', next)}
          />
        ) : key === 'avoid' ? (
          <ChipListEditor
            value={Array.isArray(val) ? val : []}
            onChange={(next) => handleEditorChange('avoid', next)}
          />
        ) : (
          <Input
            id={controlId}
            className="h-8 text-xs"
            value={typeof val === 'string' ? val : ''}
            placeholder={`Override ${meta?.label.toLowerCase() ?? key}…`}
            onChange={(e) => handleEditorChange(key, e.target.value)}
          />
        )}

        <div className="text-xs text-text-muted">
          Inherited: {formatFieldValue(key, inheritedVal)}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="block text-sm font-medium text-text-muted">Look changes</span>
        {linkedTreatment && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="sm" variant="secondary">
                Change the look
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
            Connect a Look to the Story to change it for this scene.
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
              Add Look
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
              Inheriting the Story’s look
              {inherited.feel || inherited.lookPresetId || inherited.lookWords
                ? `: ${[inherited.feel, lookPreset(inherited.lookPresetId)?.name, inherited.lookWords].filter(Boolean).join(' · ')}`
                : '.'}
            </p>
          )}

          {hasVisualLookShift(lookShift) && (
            <p className="text-xs text-text-muted">
              Reference images are not sent for this scene while its look is shifted.
            </p>
          )}

          {editorDraft && renderInlineEditor(editorDraft)}
        </>
      )}
    </div>
  );
}
