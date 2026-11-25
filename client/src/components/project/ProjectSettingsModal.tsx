import { Button } from '../ui/button';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { AIProvidersPanel } from '../settings/AIProvidersDialog';
import { useDialog } from '../common/useDialog';
import { apiFetch } from '../../services/api';
import React, { useEffect, useState } from 'react';
import { FilmProject } from '../../types.js';
import { StudioTheme } from '../ui-ux/ThemeCustomizer.js';
import { SUPPORTED_PROJECT_FPS } from '../../../../server/src/domain/timebase';
import { PROJECT_MODES, type ProjectMode } from '../../../../server/src/domain/screenplay';
import { X, Sliders, Cpu, Type, Sparkles, ShieldAlert, Plus, Trash2 } from 'lucide-react';

interface ProjectSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  currentTheme?: StudioTheme;
  initialTab?: SettingsTab;
  onThemeChange?: (theme: StudioTheme) => void;
}

type SettingsTab = 'general' | 'typography' | 'taste' | 'providers';

export const ProjectSettingsModal: React.FC<ProjectSettingsModalProps> = ({
  isOpen,
  onClose,
  project,
  onUpdateProject,
  initialTab = 'general',
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);

  // Form State
  const [name, setName] = useState(project.name);
  const [aspectRatio, setAspectRatio] = useState(project.aspectRatio || '9:16');
  const [targetDurationSec, setTargetDurationSec] = useState(project.targetDurationSec || 30);
  const [fps, setFps] = useState(project.fps || 30);
  const [projectMode, setProjectMode] = useState<ProjectMode>(project.projectIntent?.mode || 'narrative_film');
  const [genre, setGenre] = useState(project.projectIntent?.genre || '');
  const [language, setLanguage] = useState(project.projectIntent?.language || 'en');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Taste DNA State
  const [styleMarkdown, setStyleMarkdown] = useState(project.styleMarkdown || '');
  const [basePresetId, setBasePresetId] = useState(project.basePresetId || 'liquid_glass');
  const [availablePresets, setAvailablePresets] = useState<Array<{ id: string; name: string; description: string }>>([
    { id: 'liquid_glass', name: 'Liquid Glass', description: 'Glossy modern tech, refractive translucency' },
    { id: 'editorial_grain', name: 'Editorial Grain', description: 'Portra warmth, daylight, subtle halation' },
    { id: 'analog_16mm', name: 'Analog 16mm', description: 'Tactile film grain, amber shadows' },
    { id: 'hyper_clean', name: 'Hyper-Clean Tech', description: 'Grain-free high-contrast neutral studio' },
    { id: 'cinema_noir', name: 'Cinema Noir', description: 'High-contrast shadow play, moody key' },
    { id: 'naturalist_doc', name: 'Naturalist Doc', description: 'Unfiltered available light documentary' },
  ]);
  const [accentColor, setAccentColor] = useState(
    project.styleOverrides?.palette?.accent || project.styleTokens?.palette?.accent || '#38BDF8'
  );
  const [cutPacing, setCutPacing] = useState(
    project.styleOverrides?.pacing?.avgCutDurationSec || project.styleTokens?.pacing?.avgCutDurationSec || 1.6
  );
  const [constraints, setConstraints] = useState<string[]>(project.additionalConstraints || []);
  const [newConstraint, setNewConstraint] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    apiFetch('/api/styles/presets')
      .then((res) => res.json())
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) {
          setAvailablePresets(list.map((p: any) => ({ id: p.id, name: p.name, description: p.description || '' })));
        }
      })
      .catch(() => {});
  }, [isOpen]);

  const dialogRef = useDialog(isOpen, onClose);

  const projectIntent = {
    ...(project.projectIntent || {}),
    mode: projectMode,
    ...(genre.trim() ? { genre: genre.trim() } : {}),
    language: language.trim() || 'en',
    constraints: project.projectIntent?.constraints ?? [],
  };
  const values = { name, aspectRatio, targetDurationSec: Number(targetDurationSec), fps: Number(fps), projectIntent, styleMarkdown,
    basePresetId, accentColor, cutPacing, constraints };
  const signature = JSON.stringify(values);
  const [savedSignature, setSavedSignature] = useState(signature);
  const valid = Boolean(name.trim()) && Number.isFinite(Number(targetDurationSec)) && Number(targetDurationSec) > 0
    && Number(targetDurationSec) <= 86400 && (SUPPORTED_PROJECT_FPS as readonly number[]).includes(Number(fps));
  const handleSaveGeneral = async () => {
    setIsSaving(true);
    setSaveError(null);
    try {
      const updatedProject: FilmProject = {
        ...project,
        name,
        aspectRatio: aspectRatio as any,
        targetDurationSec: Number(targetDurationSec),
        fps: Number(fps),
        projectIntent,
        styleMarkdown,
        basePresetId,
        styleOverrides: {
          ...project.styleOverrides,
          palette: { ...project.styleOverrides?.palette, accent: accentColor },
          pacing: { ...project.styleOverrides?.pacing, avgCutDurationSec: cutPacing },
        },
        additionalConstraints: constraints,
      };

      const res = await apiFetch(`/api/projects/${project.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: project.revision || 0,
          name,
          aspectRatio,
          targetDurationSec: Number(targetDurationSec),
          fps: Number(fps),
          projectIntent,
          styleMarkdown,
          basePresetId,
          styleOverrides: updatedProject.styleOverrides,
          additionalConstraints: constraints,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.project) {
        onUpdateProject(data.project);
        setSavedSignature(signature);
        return true;
      } else {
        throw new Error(data.error || 'Settings could not be saved. Your edits are still here.');
      }
    } catch (err: any) {
      setSaveError(err?.message || 'Settings could not be saved.');
      return false;
    } finally {
      setIsSaving(false);
    }
    return false;
  };
  useHudDraft(isOpen && signature !== savedSignature, handleSaveGeneral, { signature, valid });
  if (!isOpen) return null;

  return (
    <div ref={dialogRef} aria-label="Project Settings"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-surface border border-subtle rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-subtle bg-card/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-accent-primary/10 border border-accent-primary/20 flex items-center justify-center text-accent-primary">
              <Sliders className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-text-primary">Project Settings</h2>
            </div>
          </div>
          <button
            aria-label="Close dialog"
            onClick={onClose}
            className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-card transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 px-6 pt-3 border-b border-subtle bg-surface">
          <button
            onClick={() => setActiveTab('general')}
            className={`flex items-center gap-2 px-4 py-2 border-b-2 font-bold text-xs font-mono transition ${
              activeTab === 'general'
                ? 'border-accent-primary text-text-primary'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>General Specs</span>
          </button>

          <button
            onClick={() => setActiveTab('typography')}
            className={`flex items-center gap-2 px-4 py-2 border-b-2 font-bold text-xs font-mono transition ${
              activeTab === 'typography'
                ? 'border-accent-primary text-text-primary'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            <span>Typography</span>
          </button>

          <button
            onClick={() => setActiveTab('taste')}
            className={`flex items-center gap-2 px-4 py-2 border-b-2 font-bold text-xs font-mono transition ${
              activeTab === 'taste'
                ? 'border-accent-primary text-text-primary'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Taste & Style DNA</span>
          </button>
          <button type="button" onClick={() => setActiveTab('providers')}
            className={`flex items-center gap-2 px-4 py-2 border-b-2 font-bold text-xs font-mono transition ${activeTab === 'providers' ? 'border-accent-primary text-text-primary' : 'border-transparent text-text-muted hover:text-text-primary'}`}>
            <Cpu aria-hidden="true" className="w-3.5 h-3.5" />
            <span>AI Providers</span>
          </button>
        </div>

        {/* Body Content */}
        <div className="flex-1 p-6 overflow-y-auto space-y-6">
          {activeTab === 'providers' && <AIProvidersPanel projectId={project.id} />}
          {activeTab === 'general' && (
            <div className="space-y-4">
              {/* Project Name */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-muted uppercase font-mono" htmlFor="project-settings-name">Project Name</label>
                <input
                  id="project-settings-name"
                  type="text"
                  required
                  aria-invalid={!name.trim() || undefined}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 bg-card border border-subtle rounded text-xs text-text-primary focus:outline-none focus:border-accent-primary transition"
                  placeholder="e.g. Minimalist Tech Launch Video"
                />
              </div>

              {/* Aspect Ratio */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-muted uppercase font-mono">Aspect Ratio</label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {[
                    { id: '9:16', label: '9:16 Vertical', desc: 'Reels / Shorts' },
                    { id: '16:9', label: '16:9 Widescreen', desc: 'YouTube / Cinema' },
                    { id: '1:1', label: '1:1 Square', desc: 'Feed & Social' },
                    { id: '4:3', label: '4:3 Academy', desc: 'Classic Film' },
                    { id: '2.39:1', label: '2.39:1 Scope', desc: 'Anamorphic' },
                  ].map((ratio) => (
                    <button
                      key={ratio.id}
                      type="button"
                      onClick={() => setAspectRatio(ratio.id as any)}
                      className={`p-3 rounded border text-left transition flex flex-col justify-between ${
                        aspectRatio === ratio.id
                          ? 'border-accent-primary bg-card text-text-primary ring-1 ring-accent-primary'
                          : 'border-subtle bg-card/50 text-text-muted hover:text-text-primary hover:border-text-muted'
                      }`}
                    >
                      <div className="text-xs font-bold font-mono text-text-primary">{ratio.label}</div>
                      <div className="text-[10px] text-text-muted mt-1 leading-tight">{ratio.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Target Duration & FPS Grid */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="project-settings-duration" className="text-xs font-bold text-text-muted uppercase font-mono">
                    Target Duration (Seconds)
                  </label>
                  <input
                    type="number"
                    id="project-settings-duration"
                    min={0.01}
                    max={86400}
                    step="any"
                    aria-invalid={(!Number.isFinite(Number(targetDurationSec)) || Number(targetDurationSec) <= 0) || undefined}
                    value={targetDurationSec}
                    onChange={(e) => setTargetDurationSec(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-card border border-subtle rounded text-xs text-text-primary font-mono focus:outline-none focus:border-accent-primary transition"
                  />
                  <div className="text-[10px] text-text-muted font-mono">
                    Total: {Math.floor(targetDurationSec / 60)}m {targetDurationSec % 60}s
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="project-settings-fps" className="text-xs font-bold text-text-muted uppercase font-mono">
                    Timeline Framerate (FPS)
                  </label>
                  <select
                    id="project-settings-fps"
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-card border border-subtle rounded text-xs text-text-primary font-mono focus:outline-none focus:border-accent-primary transition"
                  >
                    <option value={23.976}>23.976 FPS (24000/1001 Cinema NTSC)</option>
                    <option value={24}>24 FPS (True 24 Cinema)</option>
                    <option value={25}>25 FPS (PAL Broadcast)</option>
                    <option value={29.97}>29.97 FPS (30000/1001 NTSC)</option>
                    <option value={30}>30 FPS (Digital & Web standard)</option>
                    <option value={59.94}>59.94 FPS (60000/1001 NTSC)</option>
                    <option value={60}>60 FPS (High Frame Rate)</option>
                  </select>
                </div>
              </div>

              {/* Project Intent & Format Neutrality */}
              <div className="grid grid-cols-3 gap-3 pt-2 border-t border-subtle">
                <div className="space-y-1.5">
                  <label htmlFor="project-settings-mode" className="text-xs font-bold text-text-muted uppercase font-mono">
                    Work Mode
                  </label>
                  <select
                    id="project-settings-mode"
                    value={projectMode}
                    onChange={(e) => setProjectMode(e.target.value as ProjectMode)}
                    className="w-full px-2.5 py-2 bg-card border border-subtle rounded text-xs text-text-primary font-mono focus:outline-none focus:border-accent-primary"
                  >
                    {PROJECT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="project-settings-genre" className="text-xs font-bold text-text-muted uppercase font-mono">
                    Genre / Tone Guide
                  </label>
                  <input
                    id="project-settings-genre"
                    type="text"
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    placeholder="e.g. Drama, Noir, Documentary"
                    className="w-full px-2.5 py-2 bg-card border border-subtle rounded text-xs text-text-primary focus:outline-none focus:border-accent-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="project-settings-language" className="text-xs font-bold text-text-muted uppercase font-mono">
                    Language
                  </label>
                  <input
                    id="project-settings-language"
                    type="text"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    placeholder="en, hi, ja..."
                    className="w-full px-2.5 py-2 bg-card border border-subtle rounded text-xs text-text-primary font-mono focus:outline-none focus:border-accent-primary"
                  />
                </div>
              </div>
              {saveError && (
                <div role="alert" className="text-xs text-red-400 bg-red-950/30 border border-red-500/40 rounded px-3 py-2 font-mono">
                  {saveError}
                </div>
              )}
            </div>
          )}

          {activeTab === 'typography' && (
            <div className="space-y-4">
              <div className="p-4 rounded bg-card border border-subtle space-y-3">
                <div className="text-xs font-bold text-text-primary">Studio Interface Typography</div>
                <div className="text-xs text-text-muted leading-relaxed">
                  Default: <span className="font-bold text-text-primary font-sans">Plus Jakarta Sans & Inter</span>
                </div>
                <div className="p-3 rounded bg-surface border border-subtle font-sans text-sm font-semibold">
                  The quick brown fox jumps over the cinematic master cut.
                </div>
              </div>

              <div className="p-4 rounded bg-card border border-subtle space-y-3">
                <div className="text-xs font-bold text-text-primary">Screenplay Dialogue & Timecode Font</div>
                <div className="text-xs text-text-muted leading-relaxed">
                  Default: <span className="font-bold text-text-primary font-mono">JetBrains Mono</span>
                </div>
                <div className="p-3 rounded bg-surface border border-subtle font-mono text-xs text-emerald-400">
                  SCENE 1 - ATRIUM - DAY<br />
                  ANYA: Style is not what is added. It is what cannot be stripped away.
                </div>
              </div>
            </div>
          )}


          {activeTab === 'taste' && (
            <div className="space-y-6">
              {/* Base Aesthetic Presets */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-text-muted uppercase font-mono">
                  Director Base Preset
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {availablePresets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setBasePresetId(preset.id)}
                      className={`p-3 rounded border text-left transition ${
                        basePresetId === preset.id
                          ? 'border-accent-primary bg-card ring-1 ring-accent-primary'
                          : 'border-subtle bg-card/60 hover:bg-card'
                      }`}
                    >
                      <div className="text-xs font-bold font-mono text-text-primary">{preset.name}</div>
                      <div className="text-[10px] text-text-muted mt-0.5 line-clamp-2">{preset.description}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Accent Color & Pacing */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-text-muted uppercase font-mono">
                    Palette Accent Color
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="w-9 h-9 rounded border border-subtle bg-card cursor-pointer p-0.5"
                    />
                    <input
                      type="text"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="flex-1 px-3 py-2 bg-card border border-subtle rounded text-xs font-mono text-text-primary"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-text-muted uppercase font-mono">
                      Average Cut Pacing (Sec)
                    </label>
                    <span className="text-xs font-mono font-bold text-accent-primary">{cutPacing}s</span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="5.0"
                    step="0.1"
                    value={cutPacing}
                    onChange={(e) => setCutPacing(parseFloat(e.target.value))}
                    className="w-full accent-accent-primary cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-text-muted">
                    <span>0.5s (Montage Blitz)</span>
                    <span>5.0s (Cinematic Breathe)</span>
                  </div>
                </div>
              </div>

              {/* Negative Aesthetic Constraints */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-text-muted uppercase font-mono flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                  <span>Negative Guard Constraints</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {constraints.map((c, i) => (
                    <span
                      key={i}
                      className="px-2.5 py-1 rounded bg-card border border-subtle text-[11px] font-mono text-text-primary flex items-center gap-1.5"
                    >
                      <span>{c}</span>
                      <button
                        type="button"
                        onClick={() => setConstraints(constraints.filter((_, idx) => idx !== i))}
                        className="text-text-muted hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newConstraint}
                    onChange={(e) => setNewConstraint(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newConstraint.trim()) {
                        e.preventDefault();
                        setConstraints([...constraints, newConstraint.trim()]);
                        setNewConstraint('');
                      }
                    }}
                    placeholder="Add negative style guard (e.g. no 3D cartoon, no oversaturated bloom)..."
                    className="flex-1 px-3 py-1.5 bg-card border border-subtle rounded text-xs text-text-primary"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (newConstraint.trim()) {
                        setConstraints([...constraints, newConstraint.trim()]);
                        setNewConstraint('');
                      }
                    }}
                    className="px-3 py-1.5 bg-card border border-subtle rounded text-xs font-bold hover:bg-subtle text-text-primary flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add</span>
                  </button>
                </div>
              </div>

              {/* Raw STYLE.md Guidelines Editor */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-muted uppercase font-mono">
                  Master Style Directives (`STYLE.md`)
                </label>
                <textarea
                  value={styleMarkdown}
                  onChange={(e) => setStyleMarkdown(e.target.value)}
                  rows={5}
                  placeholder="# Director Visual System..."
                  className="w-full px-3 py-2 bg-card border border-subtle rounded text-xs font-mono text-text-primary leading-relaxed focus:outline-none focus:border-accent-primary"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {activeTab !== 'providers' && <div className="flex items-center justify-between gap-4 border-t border-subtle bg-card/60 px-6 py-4">
          <p className="text-xs text-text-muted">{isSaving ? 'Saving…' : 'Project changes save automatically. Invalid fields stay open for correction.'}</p>
          <Button variant="secondary" borderTone="subtle" onClick={onClose}>Close</Button>
        </div>}
      </div>
    </div>
  );
};
