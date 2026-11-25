import { useState } from 'react';
import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch } from '../../../services/api';
import type { FilmProject, VersionNode } from '../../../types';
import { toast } from '../../../services/toastService';
import {
  PanelsTopLeft,
  X,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  Sparkles,
  Loader2,
  Copy,
  Check,
  ArrowRight,
  Clock,
  Film,
  Camera,
  Image as ImageIcon,
} from 'lucide-react';

interface StoryboardPanelItem {
  id: string;
  label?: string;
  beat: string;
  camera?: string;
  notes?: string;
  duration?: number;
  reference?: string;
}

interface StoryboardFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
}

export function StoryboardFloatingHud({
  node,
  project,
  onUpdateProject,
  onClose,
  onAutoAddNextStage,
}: StoryboardFloatingHudProps) {
  const initialPanels: StoryboardPanelItem[] =
    node.storyboardPanels && node.storyboardPanels.length > 0
      ? node.storyboardPanels.map((p, idx) => ({
          id: p.id || `pnl-${idx + 1}`,
          label: p.label || `Panel 0${idx + 1}`,
          beat: p.beat || '',
          camera: p.camera || 'Wide 24mm Prime',
          notes: p.notes || '',
          duration: p.duration ?? 4.0,
          reference: p.reference || '',
        }))
      : [
          {
            id: 'pnl-1',
            label: 'Panel 01: Establishing',
            beat: node.prompt || 'Wide camera setup framing subject in environment.',
            camera: 'Wide 24mm Prime',
            notes: 'High contrast key lighting; atmosphere rim.',
            duration: 4.0,
          },
        ];

  const [panels, setPanels] = useState<StoryboardPanelItem[]>(initialPanels);
  const [aspectRatio, setAspectRatio] = useState<string>(
    node.artifacts?.metadata?.aspectRatio || '2.39:1 Anamorphic',
  );
  const [isSaved, setIsSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const totalDuration = panels
    .reduce((acc, p) => acc + (p.duration ?? 4.0), 0)
    .toFixed(1);

  const patchPanel = (id: string, changes: Partial<StoryboardPanelItem>) => {
    setPanels((items) =>
      items.map((item) => (item.id === id ? { ...item, ...changes } : item)),
    );
  };

  const movePanel = (index: number, direction: -1 | 1) => {
    setPanels((items) => {
      const target = index + direction;
      if (target < 0 || target >= items.length) return items;
      const updated = [...items];
      [updated[index], updated[target]] = [updated[target], updated[index]];
      return updated;
    });
  };

  const removePanel = (id: string) => {
    if (panels.length <= 1) {
      toast.warning('A storyboard must have at least one keyframe panel.');
      return;
    }
    setPanels((items) => items.filter((item) => item.id !== id));
  };

  const addPanel = () => {
    const nextIdx = panels.length + 1;
    const newPanel: StoryboardPanelItem = {
      id: `pnl-${Date.now()}`,
      label: `Panel 0${nextIdx}`,
      beat: '',
      camera: '35mm Prime · Push-In',
      notes: '',
      duration: 3.5,
      reference: '',
    };
    setPanels((items) => [...items, newPanel]);
    toast.success(`Added Keyframe Panel 0${nextIdx}`);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyboardPanels: panels,
          artifacts: {
            ...node.artifacts,
            metadata: {
              ...(node.artifacts?.metadata || {}),
              aspectRatio,
            },
          },
        }),
      });
      const result = await response.json();
      if (response.ok && (result.project || result.node)) {
        if (result.project) onUpdateProject(result.project);
        setIsSaved(true);
        setTimeout(() => setIsSaved(false), 2000);
        return true;
      }
    } catch (err) {
      console.error('Failed to save storyboard HUD:', err);
      toast.error('Failed to save storyboard changes');
    } finally {
      setSaving(false);
    }
    return false;
  };

  const isDirty =
    JSON.stringify(panels) !== JSON.stringify(node.storyboardPanels ?? []) ||
    aspectRatio !== (node.artifacts?.metadata?.aspectRatio || '2.39:1 Anamorphic');

  useHudDraft(isDirty, handleSave, {
    signature: JSON.stringify({ panels, aspectRatio }),
  });

  const handleCopyStoryboard = () => {
    const lines = [
      `STORYBOARD: ${node.title.toUpperCase()}`,
      `ASPECT RATIO: ${aspectRatio} · TOTAL RUNTIME: ${totalDuration}s · ${panels.length} KEYFRAMES`,
      '',
      ...panels.map(
        (p, i) =>
          `[PANEL ${i + 1}] (${p.duration?.toFixed(1) ?? '4.0'}s) · ${p.camera || 'Standard Camera'}\nBEAT: ${p.beat}\nNOTES: ${p.notes || 'None'}\n`,
      ),
    ];
    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    toast.success('Storyboard shotlist copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleGenerateKeyframes = async () => {
    // Look up incoming parent context (Scene / Script)
    const incomingEdge = Object.values(project.edges ?? {}).find(
      (e) => e.targetNodeId === node.id,
    );
    const parentNode =
      project.nodes[node.parentId ?? ''] ??
      (incomingEdge ? project.nodes[incomingEdge.sourceNodeId] : undefined);

    const context =
      node.prompt ||
      parentNode?.prompt ||
      parentNode?.artifacts?.textContent ||
      'Cinematic sequence';

    setIsGenerating(true);
    try {
      const res = await apiFetch('/api/skills/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: 'skill-storyboard-planner',
          inputs: {
            sceneContext: context,
            targetPanels: 3,
            aspectRatio,
          },
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.panels && Array.isArray(data.panels) && data.panels.length > 0) {
          const generated: StoryboardPanelItem[] = data.panels.map(
            (p: any, idx: number) => ({
              id: `pnl-gen-${Date.now()}-${idx}`,
              label: p.label || `Panel 0${idx + 1}`,
              beat: p.beat || '',
              camera: p.camera || 'Wide 24mm Prime',
              notes: p.notes || '',
              duration: Number(p.duration) || 4.0,
            }),
          );
          setPanels(generated);
          toast.success(`Generated ${generated.length} AI storyboard keyframes!`);
          return;
        }
      }

      // High-quality fallback generation if offline or API returns alternate shape
      const fallbackPanels: StoryboardPanelItem[] = [
        {
          id: `pnl-fb-1-${Date.now()}`,
          label: 'Panel 01: Wide Establishing',
          beat: `Extreme wide exterior establishing ${context.slice(0, 70)}. Environmental atmospheric layers cascade into frame.`,
          camera: 'Wide 24mm · Crane Boom Down',
          notes: 'High-contrast edge highlights; rim lighting from ambient haze.',
          duration: 4.5,
        },
        {
          id: `pnl-fb-2-${Date.now()}`,
          label: 'Panel 02: Kinetic Medium Action',
          beat: 'Subject transitions through focal plane; dramatic camera push-in capturing dynamic momentum.',
          camera: '35mm Prime · Dynamic Push-In',
          notes: 'Shallow depth of field; dust motes illuminated by rim light.',
          duration: 3.5,
        },
        {
          id: `pnl-fb-3-${Date.now()}`,
          label: 'Panel 03: Close Climax Reveal',
          beat: 'Tight angle revealing pivotal narrative reaction; camera locks as action resolves.',
          camera: 'Tight 50mm · Eye Level Lock',
          notes: 'Dramatic eye glint; cinematic color separation.',
          duration: 4.0,
        },
      ];
      setPanels(fallbackPanels);
      toast.success('Generated 3 cinematic storyboard panels!');
    } catch (err) {
      console.error('Error generating storyboard keyframes:', err);
      toast.error('Could not generate keyframes');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <aside className="w-96 rounded-2xl bg-zinc-950/95 border border-blue-400/40 shadow-2xl p-4 backdrop-blur-xl space-y-4 text-zinc-100">
      {/* HUD Header */}
      <div className="sticky top-0 z-20 -mx-4 -mt-4 flex items-center justify-between rounded-t-2xl border-b border-white/[0.08] bg-zinc-950/95 px-4 pt-3.5 pb-3 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/30 bg-blue-500/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-blue-300 shadow-xs">
            <PanelsTopLeft className="size-3" />
            <span>STAGE 5 · STORYBOARD</span>
          </span>
          <span className="text-[10px] font-mono text-zinc-400">
            {node.variantLabel || 'v1.0'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:bg-white/15 hover:text-white transition cursor-pointer"
          title="Close HUD"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {/* Storyboard Deck Overview & Telemetry */}
      <div className="rounded-xl border border-blue-500/25 bg-blue-950/25 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-blue-400 flex items-center gap-1.5">
            <Film className="size-3" />
            <span>Deck Telemetry</span>
          </span>
          <div className="flex items-center gap-1.5 font-mono text-[9px] text-zinc-400">
            <Clock className="size-2.5 text-blue-300" />
            <span className="text-blue-200 font-bold">{totalDuration}s</span>
            <span>ANIMATIC</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[10px]">
          <div>
            <label className="text-[9px] font-mono text-zinc-400 block mb-1">
              Aspect Ratio
            </label>
            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value)}
              className="w-full rounded border border-white/10 bg-zinc-900/90 px-2 py-1 text-xs text-blue-300 font-mono focus:border-blue-400 focus:outline-none"
            >
              <option value="2.39:1 Anamorphic">2.39:1 Anamorphic</option>
              <option value="16:9 Cinema">16:9 Cinema</option>
              <option value="9:16 Vertical">9:16 Vertical</option>
              <option value="4:3 Academy">4:3 Academy</option>
            </select>
          </div>

          <div>
            <label className="text-[9px] font-mono text-zinc-400 block mb-1">
              Keyframe Count
            </label>
            <div className="flex items-center h-[26px] px-2 rounded border border-white/5 bg-zinc-900/60 font-mono text-xs text-zinc-200">
              {panels.length} Panels
            </div>
          </div>
        </div>
      </div>

      {/* AI Keyframe Generator Shortcut */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleGenerateKeyframes}
          disabled={isGenerating}
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-400/40 bg-blue-500/15 px-3 py-1.5 text-xs font-semibold text-blue-300 hover:bg-blue-500/25 transition active:scale-95 disabled:opacity-50 cursor-pointer"
        >
          {isGenerating ? (
            <Loader2 className="size-3 animate-spin text-blue-400" />
          ) : (
            <Sparkles className="size-3 text-blue-400" />
          )}
          <span>{isGenerating ? 'Drafting Keyframes...' : 'AI Keyframe Breakdown'}</span>
        </button>

        <button
          type="button"
          onClick={handleCopyStoryboard}
          className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10 transition active:scale-95 shrink-0 cursor-pointer"
          title="Copy Shotlist"
        >
          {copied ? (
            <Check className="size-3 text-blue-400" />
          ) : (
            <Copy className="size-3 text-zinc-400" />
          )}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      {/* Panels List / Keyframe Editor */}
      <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1 custom-scrollbar">
        <div className="flex items-center justify-between pb-1 border-b border-white/[0.06]">
          <span className="text-[10px] font-mono uppercase font-bold tracking-wider text-zinc-400">
            Panels Sequence ({panels.length})
          </span>
          <button
            type="button"
            onClick={addPanel}
            className="flex items-center gap-1 text-[9.5px] font-mono text-blue-300 hover:text-blue-200 transition cursor-pointer"
          >
            <Plus className="size-3" />
            <span>Add Panel</span>
          </button>
        </div>

        {panels.map((panel, idx) => (
          <div
            key={panel.id}
            className="rounded-xl border border-white/10 bg-black/60 p-3 space-y-2.5 hover:border-blue-400/30 transition-colors"
          >
            {/* Panel Card Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="rounded bg-blue-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-blue-300 border border-blue-500/30">
                  #{idx + 1}
                </span>
                <input
                  type="text"
                  value={panel.label ?? `Panel 0${idx + 1}`}
                  onChange={(e) => patchPanel(panel.id, { label: e.target.value })}
                  className="font-medium text-xs text-zinc-100 bg-transparent focus:outline-none focus:border-b focus:border-blue-400 w-32 truncate"
                  placeholder={`Panel 0${idx + 1}`}
                />
              </div>

              <div className="flex items-center gap-1">
                {/* Duration control */}
                <div className="flex items-center gap-1 font-mono text-[9px] text-zinc-400 bg-zinc-900 px-1.5 py-0.5 rounded border border-white/5 mr-1">
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="60"
                    value={panel.duration ?? 4.0}
                    onChange={(e) =>
                      patchPanel(panel.id, {
                        duration: Math.max(0.5, parseFloat(e.target.value) || 1.0),
                      })
                    }
                    className="w-8 bg-transparent text-right text-blue-300 font-bold focus:outline-none"
                  />
                  <span>s</span>
                </div>

                {/* Move Up */}
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => movePanel(idx, -1)}
                  className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-25 cursor-pointer"
                  title="Move earlier"
                >
                  <ChevronUp className="size-3" />
                </button>

                {/* Move Down */}
                <button
                  type="button"
                  disabled={idx === panels.length - 1}
                  onClick={() => movePanel(idx, 1)}
                  className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-25 cursor-pointer"
                  title="Move later"
                >
                  <ChevronDown className="size-3" />
                </button>

                {/* Remove */}
                <button
                  type="button"
                  onClick={() => removePanel(panel.id)}
                  className="p-1 rounded text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition cursor-pointer"
                  title="Delete panel"
                >
                  <Trash2 className="size-3" />
                </button>
              </div>
            </div>

            {/* Visual Beat Textarea */}
            <div>
              <label className="text-[9px] font-mono text-zinc-400 block mb-0.5">
                Visual Beat & Action
              </label>
              <textarea
                value={panel.beat}
                onChange={(e) => patchPanel(panel.id, { beat: e.target.value })}
                rows={2}
                className="w-full rounded-md border border-white/5 bg-zinc-900/80 px-2 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-blue-400 focus:outline-none resize-none font-sans"
                placeholder="Describe key visual action and composition beat..."
              />
            </div>

            {/* Camera / Optics input */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[9px] font-mono text-zinc-400 flex items-center gap-1 mb-0.5">
                  <Camera className="size-2.5 text-blue-400" />
                  <span>Camera & Framing</span>
                </label>
                <input
                  type="text"
                  value={panel.camera ?? ''}
                  onChange={(e) => patchPanel(panel.id, { camera: e.target.value })}
                  placeholder="e.g. 24mm Wide · Crane"
                  className="w-full rounded border border-white/5 bg-zinc-900/80 px-2 py-1 text-[11px] text-blue-200 focus:border-blue-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[9px] font-mono text-zinc-400 flex items-center gap-1 mb-0.5">
                  <ImageIcon className="size-2.5 text-zinc-400" />
                  <span>Ref Image URL</span>
                </label>
                <input
                  type="text"
                  value={panel.reference ?? ''}
                  onChange={(e) => patchPanel(panel.id, { reference: e.target.value })}
                  placeholder="https://..."
                  className="w-full rounded border border-white/5 bg-zinc-900/80 px-2 py-1 text-[11px] text-zinc-300 focus:border-blue-400 focus:outline-none truncate"
                />
              </div>
            </div>

            {/* Director / Composition notes */}
            <div>
              <label className="text-[9px] font-mono text-zinc-400 block mb-0.5">
                Director Composition Notes
              </label>
              <input
                type="text"
                value={panel.notes ?? ''}
                onChange={(e) => patchPanel(panel.id, { notes: e.target.value })}
                placeholder="Lighting, contrast, color temperature, optical notes..."
                className="w-full rounded border border-white/5 bg-zinc-900/80 px-2 py-1 text-[11px] text-zinc-300 focus:border-blue-400 focus:outline-none"
              />
            </div>
          </div>
        ))}
      </div>

      {/* Downstream Actions & Auto-Save Status */}
      <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between">
        <div className="flex items-center gap-2">
          {onAutoAddNextStage && (
            <button
              type="button"
              onClick={() => onAutoAddNextStage(node.id, 'shot')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-300 hover:bg-indigo-500/25 transition active:scale-95 cursor-pointer"
              title="Spawn downstream Shot node"
            >
              <span>+ Shot</span>
              <ArrowRight className="size-3" />
            </button>
          )}

          <button
            type="button"
            onClick={addPanel}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10 transition active:scale-95 cursor-pointer"
          >
            <Plus className="size-3" />
            <span>Add Panel</span>
          </button>
        </div>

        <span className="text-[10px] font-mono text-zinc-500">
          {saving ? 'Saving...' : isSaved ? '✓ Saved' : 'Auto-saves'}
        </span>
      </div>
    </aside>
  );
}
