import { CAMERA_LABELS, CAMERA_PRESETS, type CameraBody } from '../../../../server/src/domain/cameraPackage';
import React, { useEffect, useState } from 'react';
import { SHOW_TRANSFORMS, type ShowTransform } from '../../../../server/src/domain/lightingRig';
import { RENDER_STYLES, type RenderStyle } from '../../../../server/src/domain/styleTreatment';
import { negativeStyleConflicts } from '../../../../server/src/domain/styleConflicts';
import { apiFetch } from '../../services/api';
import type { FilmProject } from '../../types';
import {
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '../ui';
import { buildProjectStylePatch, initialProjectStyleForm } from './projectStyleForm';

interface StylePresetOption {
  id: string;
  name: string;
  description: string;
  archetype: string;
}

const RENDER_STYLE_LABELS: Record<RenderStyle, string> = {
  photographic: 'Photographic',
  stylized_3d: 'Stylised 3D',
  '2d_illustrated': '2D Illustrated',
  stop_motion: 'Stop-Motion',
  mixed: 'Mixed Media',
};

const SHOW_TRANSFORM_LABELS: Record<ShowTransform, string> = {
  aces_filmic: 'ACES Filmic',
  agx: 'AgX',
  neutral: 'Neutral',
};

interface ProjectStyleEditorProps {
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
}

export const ProjectStyleEditor: React.FC<ProjectStyleEditorProps> = ({
  project,
  onUpdateProject,
}) => {
  const [presets, setPresets] = useState<StylePresetOption[]>([]);
  const [form, setForm] = useState(() => initialProjectStyleForm(project));
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm(initialProjectStyleForm(project));
  }, [project.id]);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch('/api/style-presets', { signal: controller.signal, errorToast: false })
      .then(async (res) => {
        if (!res.ok) throw new Error('Could not load style presets.');
        return res.json() as Promise<StylePresetOption[]>;
      })
      .then((list) => {
        if (!controller.signal.aborted && Array.isArray(list)) {
          setPresets(list);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.basePresetId || isSaving) return;
    setIsSaving(true);
    setSaveError(null);
    setSavedNotice(false);
    try {
      const res = await apiFetch(`/api/projects/${project.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildProjectStylePatch(project, form)),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.project) {
        onUpdateProject(data.project);
        setForm(initialProjectStyleForm(data.project));
        setSavedNotice(true);
      } else {
        throw new Error(data.error || 'Style settings could not be saved.');
      }
    } catch (err: any) {
      setSaveError(err?.message || 'Style settings could not be saved.');
    } finally {
      setIsSaving(false);
    }
  };

  const negativeConflicts = negativeStyleConflicts(
    form.negativeConstraintsText.split('\n').map((line) => line.trim()).filter(Boolean),
    [...new Set(Object.values(project.nodes).map((node) => node.treatment?.lookWords ?? node.lookShift?.lookWords))].concat(form.renderStyle.replace(/_/g, ' ')),
  );
  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="space-y-2">
        <label htmlFor="project-camera" className="text-xs font-medium">Camera package</label>
        <Select value={form.camera?.body} onValueChange={body => setForm(prev => ({ ...prev, camera: CAMERA_PRESETS[body as CameraBody] }))}>
          <SelectTrigger id="project-camera" className="w-full text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.values(CAMERA_PRESETS).map(({ body, sensorWidthMm, sensorHeightMm }) =>
              <SelectItem key={body} value={body}>{CAMERA_LABELS[body]} · {sensorWidthMm} × {sensorHeightMm} mm</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label
            htmlFor="project-style-preset"
            className="text-xs font-bold text-text-muted uppercase font-mono"
          >
            Base Preset
          </Label>
          <Select
            value={form.basePresetId}
            onValueChange={(value) => {
              setSavedNotice(false);
              setForm((prev) => ({ ...prev, basePresetId: value }));
            }}
            disabled={presets.length === 0}
          >
            <SelectTrigger id="project-style-preset" className="w-full text-xs">
              <SelectValue placeholder="Select a preset" />
            </SelectTrigger>
            <SelectContent>
              {presets.map((preset) => (
                <SelectItem key={preset.id} value={preset.id}>
                  {preset.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label
            htmlFor="project-style-render-style"
            className="text-xs font-bold text-text-muted uppercase font-mono"
          >
            Render Style
          </Label>
          <Select
            value={form.renderStyle}
            onValueChange={(value) => {
              setSavedNotice(false);
              setForm((prev) => ({ ...prev, renderStyle: value as RenderStyle }));
            }}
          >
            <SelectTrigger id="project-style-render-style" className="w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RENDER_STYLES.map((style) => (
                <SelectItem key={style} value={style}>
                  {RENDER_STYLE_LABELS[style]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label
            htmlFor="project-style-lighting-mood"
            className="text-xs font-bold text-text-muted uppercase font-mono"
          >
            Lighting Mood
          </Label>
          <Input
            id="project-style-lighting-mood"
            type="text"
            value={form.lightingMood}
            onChange={(e) => {
              setSavedNotice(false);
              setForm((prev) => ({ ...prev, lightingMood: e.target.value }));
            }}
            placeholder="e.g. Warm Morning Dawn, High-Contrast Noir"
            className="text-xs"
          />
        </div>

        <div className="space-y-1.5">
          <Label
            htmlFor="project-style-show-transform"
            className="text-xs font-bold text-text-muted uppercase font-mono"
          >
            Show Transform
          </Label>
          <Select
            value={form.showTransform}
            onValueChange={(value) => {
              setSavedNotice(false);
              setForm((prev) => ({ ...prev, showTransform: value as ShowTransform }));
            }}
          >
            <SelectTrigger id="project-style-show-transform" className="w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SHOW_TRANSFORMS.map((transform) => (
                <SelectItem key={transform} value={transform}>
                  {SHOW_TRANSFORM_LABELS[transform]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label
            htmlFor="project-style-palette-accent"
            className="text-xs font-bold text-text-muted uppercase font-mono"
          >
            Palette Accent
          </Label>
          <div className="flex items-center gap-2">
            <Input
              id="project-style-palette-accent"
              type="color"
              value={form.paletteAccent}
              onChange={(e) => {
                setSavedNotice(false);
                setForm((prev) => ({ ...prev, paletteAccent: e.target.value }));
              }}
              className="w-12 p-1 cursor-pointer"
            />
            <span className="text-xs font-mono text-text-muted">{form.paletteAccent}</span>
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label
          htmlFor="project-style-negative-constraints"
          className="text-xs font-bold text-text-muted uppercase font-mono"
        >
          Negative Constraints (One Per Line)
        </Label>
        <Textarea
          id="project-style-negative-constraints"
          value={form.negativeConstraintsText}
          onChange={(e) => {
            setSavedNotice(false);
            setForm((prev) => ({ ...prev, negativeConstraintsText: e.target.value }));
          }}
          placeholder="No glossy 3D render surfaces&#10;No artificial digital neon"
          className="min-h-28 text-xs font-mono"
          aria-describedby={negativeConflicts.length ? 'project-style-negative-conflicts' : undefined}
        />
        {negativeConflicts.length > 0 && (
          <div id="project-style-negative-conflicts" role="status" className="space-y-1 rounded border border-amber-500/40 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
            <p>These lines describe the look this film asks for, so every prompt is told to avoid it. Move them out of the negatives:</p>
            <ul className="list-disc pl-4">
              {negativeConflicts.map((conflict) => (
                <li key={conflict.negative}>{conflict.negative} <span className="text-text-muted">({conflict.shared.join(', ')})</span></li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {saveError && (
        <div
          role="alert"
          className="text-xs text-red-400 bg-red-950/30 border border-red-500/40 rounded px-3 py-2 font-mono"
        >
          {saveError}
        </div>
      )}

      {savedNotice && (
        <p role="status" className="text-xs text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded px-3 py-2">
          Style changed — frames and assets made with the old style are now marked stale.
        </p>
      )}

      <div className="flex justify-end pt-2">
        <Button type="submit" disabled={!form.basePresetId || isSaving} loading={isSaving}>
          Save Style
        </Button>
      </div>
    </form>
  );
};
