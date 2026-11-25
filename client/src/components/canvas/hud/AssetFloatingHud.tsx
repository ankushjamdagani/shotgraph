import React, { useState, useEffect } from 'react';
import { apiFetch } from '../../../services/api';
import { VersionNode, FilmProject, AssetVariant } from '../../../types.js';
import {
  Star,
  Copy,
  Check,
  Upload,
  X,
  User,
  Box,
  MapPin,
  Sparkles,
  Plus,
  Trash2,
  Camera,
  Layers,
  Film,
  RefreshCw,
} from 'lucide-react';

interface AssetFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
}

type TabType = 'identity' | 'variants' | 'generator' | 'appearances';

interface Workflow {
  id: string;
  name: string;
  kind: 'image' | 'video';
  seed: boolean;
  reference: boolean;
}

interface ComfyJob {
  id: string;
  startedAt: number;
  status: string;
  phase?: 'queued' | 'running' | 'unknown';
  error?: string;
  media?: string;
}

export const AssetFloatingHud: React.FC<AssetFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('identity');
  const [assetPlatform, setAssetPlatform] = useState<'flux' | 'midjourney' | 'comfyui' | 'generic'>('flux');
  const [copied, setCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Identity state
  const [title, setTitle] = useState(node.title || 'Hero Asset');
  const [prompt, setPrompt] = useState(node.prompt || '');
  const [category, setCategory] = useState<'character' | 'product' | 'environment' | 'prop'>(
    node.assetMetadata?.category || 'character'
  );
  const activeAngle = node.assetMetadata?.turnaroundAngle || 'three_quarter';

  // Variants state
  const initialVariants: AssetVariant[] =
    node.assetMetadata?.variants && node.assetMetadata.variants.length > 0
      ? node.assetMetadata.variants
      : [
          {
            id: `var_${Date.now()}`,
            label: 'Default Visual',
            promptDescription: node.prompt || '',
            isDefault: true,
            createdAt: Date.now(),
          },
        ];
  const [variants, setVariants] = useState<AssetVariant[]>(initialVariants);
  const [activeVariantId, setActiveVariantId] = useState<string>(
    node.assetMetadata?.activeVariantId || initialVariants[0]?.id || ''
  );

  // Master Anchor state
  const isMasterAnchor = Boolean(
    node.assetMetadata?.isMasterStyleAnchor ||
      (project?.masterStyleAnchorAssetUrl &&
        node.artifacts?.mediaUrl === project.masterStyleAnchorAssetUrl)
  );

  // Generator state (ComfyUI)
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>(node.comfyWorkflowId || '');
  const [generatorPrompt, setGeneratorPrompt] = useState<string>(node.prompt || '');
  const [generatorSeed, setGeneratorSeed] = useState<number>(() => Math.floor(Math.random() * 1000000));
  const [generatorReference, setGeneratorReference] = useState<string>('');
  const [generatorJob, setGeneratorJob] = useState<ComfyJob | null>(null);
  const [isSubmittingJob, setIsSubmittingJob] = useState(false);
  const [generatorError, setGeneratorError] = useState<string>('');

  // Fetch ComfyUI workflows when generator tab opens
  useEffect(() => {
    if (activeTab !== 'generator') return;
    const controller = new AbortController();
    apiFetch(`/api/projects/${project.id}/comfy/workflows`, { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
        if (data.workflows) {
          const imgWorkflows = data.workflows.filter((w: Workflow) => w.kind === 'image');
          setWorkflows(imgWorkflows);
          if (imgWorkflows.length > 0 && !selectedWorkflowId) {
            setSelectedWorkflowId(imgWorkflows[0].id);
          }
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [activeTab, project.id, selectedWorkflowId]);

  // Poll generator job if active
  useEffect(() => {
    if (!generatorJob?.id) return;
    if (generatorJob.status === 'complete' || generatorJob.status === 'failed') return;

    const interval = setInterval(async () => {
      try {
        const res = await apiFetch(`/api/projects/${project.id}/comfy/jobs/${generatorJob.id}`);
        const data = await res.json();
        if (data.job) {
          setGeneratorJob(data.job);
          if (data.job.status === 'complete' && data.job.media) {
            // Auto update node mediaUrl
            handleAttachMediaUrl(data.job.media);
          }
        }
      } catch (err) {
        console.error('Job poll error:', err);
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [generatorJob?.id, generatorJob?.status, project.id]);

  // Unified save & sync handler
  const saveAsset = async (updates: {
    title?: string;
    prompt?: string;
    category?: 'character' | 'product' | 'environment' | 'prop';
    turnaroundAngle?: 'portrait' | 'three_quarter' | 'full_body' | 'macro_detail';
    variants?: AssetVariant[];
    activeVariantId?: string;
    mediaUrl?: string;
    isMasterStyleAnchor?: boolean;
    styleReferenceAssetUrl?: string;
  }) => {
    setIsSaving(true);
    const updatedTitle = updates.title !== undefined ? updates.title : title;
    const updatedPrompt = updates.prompt !== undefined ? updates.prompt : prompt;
    const updatedCategory = updates.category !== undefined ? updates.category : category;
    const updatedAngle = updates.turnaroundAngle !== undefined ? updates.turnaroundAngle : activeAngle;
    const updatedVariants = updates.variants !== undefined ? updates.variants : variants;
    const updatedActiveVarId = updates.activeVariantId !== undefined ? updates.activeVariantId : activeVariantId;
    const updatedMediaUrl = updates.mediaUrl !== undefined ? updates.mediaUrl : node.artifacts?.mediaUrl;
    const updatedIsMasterAnchor =
      updates.isMasterStyleAnchor !== undefined ? updates.isMasterStyleAnchor : isMasterAnchor;
    const updatedMasterUrl =
      updates.styleReferenceAssetUrl !== undefined
        ? updates.styleReferenceAssetUrl
        : project.masterStyleAnchorAssetUrl;


    const newAssetMetadata = {
      ...node.assetMetadata,
      isMasterStyleAnchor: updatedIsMasterAnchor,
      styleReferenceAssetUrl: updatedMasterUrl,
      turnaroundAngle: updatedAngle,
      category: updatedCategory,
      variants: updatedVariants,
      activeVariantId: updatedActiveVarId,
    };

    const updatedNode: VersionNode = {
      ...node,
      title: updatedTitle,
      prompt: updatedPrompt,
      assetMetadata: newAssetMetadata,
      artifacts: {
        ...node.artifacts,
        mediaUrl: updatedMediaUrl,
        textContent: updatedPrompt,
      },
    };

    try {
      // 1. Update node
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: updatedTitle,
          prompt: updatedPrompt,
          assetMetadata: newAssetMetadata,
          artifacts: updatedNode.artifacts,
        }),
      });

      const data = await response.json();
      onUpdateProject(data.project);
    } catch (err) {
      console.error('Failed to sync asset:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // Turnaround angle click
  const handleSelectAngle = (angle: 'portrait' | 'three_quarter' | 'full_body' | 'macro_detail') => {
    void saveAsset({ turnaroundAngle: angle });
  };

  // Master Anchor toggle
  const handleToggleMasterAnchor = async () => {
    const newAnchorStatus = !isMasterAnchor;
    const mediaUrl = node.artifacts?.mediaUrl || `assets/library/${node.id}/turnaround.png`;
    const newMasterUrl = newAnchorStatus ? mediaUrl : undefined;

    try {
      const response = await apiFetch(`/api/projects/${project.id}/assets/master-style-anchor`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetUrl: newMasterUrl, nodeId: newAnchorStatus ? node.id : undefined }),
      });
      onUpdateProject((await response.json()).project);
    } catch (err) {
      console.error('Failed to update master anchor:', err);
    }
  };

  // Variant operations
  const handleAddVariant = () => {
    const newId = `var_${Date.now()}`;
    const newVariant: AssetVariant = {
      id: newId,
      label: `Variant ${variants.length + 1}`,
      promptDescription: '',
      isDefault: false,
      createdAt: Date.now(),
    };
    const updated = [...variants, newVariant];
    setVariants(updated);
    setActiveVariantId(newId);
    void saveAsset({ variants: updated, activeVariantId: newId });
  };

  const handleUpdateVariant = (varId: string, partial: Partial<AssetVariant>) => {
    const updated = variants.map((v) => (v.id === varId ? { ...v, ...partial } : v));
    setVariants(updated);
    void saveAsset({ variants: updated });
  };

  const handleDeleteVariant = (varId: string) => {
    if (variants.length <= 1) return;
    const remaining = variants.filter((v) => v.id !== varId);
    setVariants(remaining);
    const nextActive = activeVariantId === varId ? remaining[0].id : activeVariantId;
    setActiveVariantId(nextActive);
    void saveAsset({ variants: remaining, activeVariantId: nextActive });
  };

  const handleSetActiveVariant = (varId: string) => {
    setActiveVariantId(varId);
    void saveAsset({ activeVariantId: varId });
  };

  // ComfyUI trigger
  const handleRunComfy = async () => {
    if (!selectedWorkflowId) return;
    setIsSubmittingJob(true);
    setGeneratorError('');
    try {
      const res = await apiFetch(`/api/projects/${project.id}/comfy/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeId: node.id,
          workflowId: selectedWorkflowId,
          prompt: generatorPrompt || prompt,
          seed: generatorSeed,
          reference: generatorReference || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit ComfyUI job');
      setGeneratorJob(data.job);
    } catch (err: any) {
      setGeneratorError(err.message || 'Generation failed');
    } finally {
      setIsSubmittingJob(false);
    }
  };

  const handleAttachMediaUrl = (url: string) => {
    void saveAsset({ mediaUrl: url });
  };

  // Binding toggle for shots
  const anchorId = node.id;
  const toggleShotBinding = async (shotNode: VersionNode) => {
    const current = shotNode.boundAssetIds || [];
    const isBound = current.includes(anchorId);
    const updated = isBound ? current.filter((id) => id !== anchorId) : [...current, anchorId];

    try {
      await apiFetch(`/api/projects/${project.id}/nodes/${shotNode.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boundAssetIds: updated }),
      });
      onUpdateProject({
        ...project,
        nodes: {
          ...project.nodes,
          [shotNode.id]: {
            ...shotNode,
            boundAssetIds: updated,
          },
        },
      });
    } catch (err) {
      console.error('Failed to toggle shot binding:', err);
    }
  };

  const handleBindAllInScene = async (sceneId: string) => {
    const childShots = Object.values(project.nodes).filter(
      (n) => n.stage === 'shot' && (n.sceneId === sceneId || n.parentId === sceneId)
    );
    const updatedNodes = { ...project.nodes };

    for (const shot of childShots) {
      const current = shot.boundAssetIds || [];
      if (!current.includes(anchorId)) {
        const updated = [...current, anchorId];
        updatedNodes[shot.id] = { ...shot, boundAssetIds: updated };
        void apiFetch(`/api/projects/${project.id}/nodes/${shot.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ boundAssetIds: updated }),
        }).catch(() => {});
      }
    }
    onUpdateProject({ ...project, nodes: updatedNodes });
  };

  const srefUrl =
    project.masterStyleAnchorAssetUrl ||
    node.artifacts?.mediaUrl ||
    '';

  const baseDesc = (prompt || node.title || 'Studio design subject').trim();
  const categoryLead =
    category === 'environment'
      ? `Environment design plate of ${title}: ${baseDesc}, architectural wide view, zero foreground characters`
      : category === 'prop'
        ? `Hero prop study of ${title}: ${baseDesc}, tabletop studio perspective, authentic material response`
        : category === 'product'
          ? `Product hero shot of ${title}: ${baseDesc}, crisp silhouette and tactile material response`
          : `Character turnaround of ${title}: ${baseDesc}, ${activeAngle.replace(/_/g, ' ')} framing`;

  const fullSrefPrompt =
    assetPlatform === 'midjourney'
      ? `${categoryLead}${srefUrl ? ` --sref ${srefUrl} --sw 100` : ''} --v 6.1 --style raw`
      : assetPlatform === 'comfyui'
        ? `${categoryLead}${srefUrl ? ` (reference image: ${srefUrl})` : ''}`
        : `${categoryLead}`;

  const handleCopyPrompt = () => {
    navigator.clipboard.writeText(fullSrefPrompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Compute appearances count
  const boundShotsCount = Object.values(project.nodes).filter(
    (n) => n.stage === 'shot' && n.boundAssetIds?.includes(anchorId)
  ).length;

  return (
    <div className="w-[440px] max-h-[82vh] min-h-0 flex flex-col overflow-hidden rounded-2xl bg-zinc-950/95 backdrop-blur-xl border border-amber-500/30 shadow-2xl text-zinc-100 z-30 select-none animate-in fade-in zoom-in-95 duration-150 ring-1 ring-amber-500/20">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-amber-500/20 px-4 py-3 shrink-0 bg-amber-500/5">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30">
            <User className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold font-mono text-amber-300">Asset Studio</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-500/30 font-mono font-bold uppercase">
                {category}
              </span>
            </div>
            <p className="text-[10px] text-zinc-400 font-mono">
              Identity, Costumes, Turnaround & Diffusion
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition"
          aria-label="Close Asset Studio"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="grid grid-cols-4 gap-1 p-1.5 bg-zinc-900/60 border-b border-white/5 text-[11px] font-mono shrink-0">
        <button
          onClick={() => setActiveTab('identity')}
          className={`py-1.5 px-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
            activeTab === 'identity'
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold shadow-xs'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Sparkles className="w-3 h-3" />
          <span>Identity</span>
        </button>
        <button
          onClick={() => setActiveTab('variants')}
          className={`py-1.5 px-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
            activeTab === 'variants'
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold shadow-xs'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Layers className="w-3 h-3" />
          <span>Costumes ({variants.length})</span>
        </button>
        <button
          onClick={() => setActiveTab('generator')}
          className={`py-1.5 px-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
            activeTab === 'generator'
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold shadow-xs'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Camera className="w-3 h-3" />
          <span>Diffusion</span>
        </button>
        <button
          onClick={() => setActiveTab('appearances')}
          className={`py-1.5 px-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
            activeTab === 'appearances'
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold shadow-xs'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Film className="w-3 h-3" />
          <span>Bindings ({boundShotsCount})</span>
        </button>
      </div>

      {/* Tab Content Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {/* ======================================= */}
        {/* TAB 1: IDENTITY & TURNAROUND */}
        {/* ======================================= */}
        {activeTab === 'identity' && (
          <div className="space-y-3.5">
            {/* Title & Archetype Selector */}
            <div className="space-y-1.5">
              <label className="text-[10px] uppercase font-mono tracking-wider text-zinc-400">
                Asset Name & Role
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => saveAsset({ title })}
                placeholder="e.g. Anya - Lead Presenter"
                className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-100 focus:outline-none focus:border-amber-500 font-medium"
              />
            </div>

            {/* Archetype Selector */}
            <div className="space-y-1.5">
              <label className="text-[10px] uppercase font-mono tracking-wider text-zinc-400">
                Asset Category
              </label>
              <div className="grid grid-cols-4 gap-1.5 text-xs font-mono">
                {[
                  { id: 'character', label: 'Character', icon: User },
                  { id: 'product', label: 'Product', icon: Box },
                  { id: 'prop', label: 'Prop', icon: Sparkles },
                  { id: 'environment', label: 'Location', icon: MapPin },
                ].map((item) => {
                  const Icon = item.icon;
                  const isSelected = category === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setCategory(item.id as any);
                        void saveAsset({ category: item.id as any });
                      }}
                      className={`p-2 rounded-xl border flex flex-col items-center gap-1 transition ${
                        isSelected
                          ? 'bg-amber-500/20 border-amber-500 text-amber-200 font-bold ring-1 ring-amber-500/40'
                          : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="text-[10px]">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Master Visual Style Anchor Banner */}
            <div
              className={`p-3 rounded-xl border flex items-center justify-between transition ${
                isMasterAnchor
                  ? 'bg-amber-500/10 border-amber-500/40 ring-1 ring-amber-500/30'
                  : 'bg-zinc-900/40 border-zinc-800/80'
              }`}
            >
              <div className="pr-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-100">
                  <Star
                    className={`w-3.5 h-3.5 ${
                      isMasterAnchor ? 'fill-amber-400 text-amber-400' : 'text-zinc-500'
                    }`}
                  />
                  <span>{isMasterAnchor ? '⭐️ Project Master Style Anchor' : 'Style Parity Sync'}</span>
                </div>
                <p className="text-[10px] text-zinc-400 mt-0.5 leading-snug">
                  {isMasterAnchor
                    ? 'Supplies primary visual reference image metadata (`masterStyleAnchorAssetUrl`).'
                    : srefUrl
                      ? 'Links reference image metadata where supported by the target platform.'
                      : 'No master style anchor image uploaded yet; prompt relies on text tokens.'}
                </p>
              </div>
              <button
                onClick={handleToggleMasterAnchor}
                className={`px-2.5 py-1.5 rounded-lg text-[10px] font-mono font-bold transition border shrink-0 ${
                  isMasterAnchor
                    ? 'bg-amber-500 text-zinc-950 border-amber-400 shadow-xs'
                    : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                {isMasterAnchor ? 'Anchor Set' : 'Set as Anchor'}
              </button>
            </div>

            {/* Core Prompt / Physical Description */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] uppercase font-mono tracking-wider text-zinc-400">
                  Base Physical Description
                </label>
                <span className="text-[9px] font-mono text-zinc-500">Auto-injected into shots</span>
              </div>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onBlur={() => saveAsset({ prompt })}
                rows={3}
                placeholder="e.g. Female tech founder, early 30s, sharp features, short dark hair, natural studio makeup, minimalist professional demeanor"
                className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 font-mono focus:outline-none focus:border-amber-500 resize-none leading-relaxed"
              />
            </div>

            {/* Turnaround Angle Selector */}
            <div className="space-y-1.5">
              <label className="text-[10px] uppercase font-mono tracking-wider text-zinc-400">
                {category === 'environment' ? 'Plate Composition Angle' : 'Turnaround Camera Framing Angle'}
              </label>
              <div className="grid grid-cols-2 gap-1.5 text-xs font-mono">
                {(category === 'environment'
                  ? [
                      { id: 'three_quarter', label: 'Establishing Elevation (24mm)' },
                      { id: 'full_body', label: 'Wide Room Survey (21mm)' },
                      { id: 'portrait', label: 'Straight-On Plate (35mm)' },
                      { id: 'macro_detail', label: 'Surface Detail (85mm)' },
                    ]
                  : [
                      { id: 'portrait', label: 'Studio Portrait (50mm)' },
                      { id: 'three_quarter', label: '3/4 Profile (35mm)' },
                      { id: 'full_body', label: 'Full Stance (35mm)' },
                      { id: 'macro_detail', label: 'Macro Texture (85mm)' },
                    ]
                ).map((angle) => (
                  <button
                    key={angle.id}
                    onClick={() => handleSelectAngle(angle.id as any)}
                    className={`p-2 rounded-xl border text-left transition ${
                      activeAngle === angle.id
                        ? 'bg-amber-500/20 border-amber-500/60 text-amber-200 font-bold ring-1 ring-amber-500/30'
                        : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                    }`}
                  >
                    {angle.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Turnaround Visual Preview & Dropzone */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                <span>TURNAROUND ARTIFACT</span>
                <span className="text-amber-400">assets/library/</span>
              </div>
              {node.artifacts?.mediaUrl ? (
                <div className="relative rounded-xl border border-zinc-800 overflow-hidden bg-black/60 aspect-video flex items-center justify-center group">
                  <img
                    src={node.artifacts.mediaUrl}
                    alt={title}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.currentTarget as any).style.display = 'none';
                    }}
                  />
                  <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-2 p-3">
                    <button
                      onClick={() => handleAttachMediaUrl('')}
                      className="px-2.5 py-1.5 rounded-lg bg-red-500/20 text-red-300 border border-red-500/40 text-xs font-mono flex items-center gap-1 hover:bg-red-500/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl border border-dashed border-amber-500/30 hover:border-amber-500/60 bg-amber-500/5 text-center cursor-pointer transition">
                  <Upload className="w-5 h-5 mx-auto mb-1.5 text-amber-400" />
                  <div className="text-xs font-bold text-zinc-200">Drop Generated PNG Turnaround</div>
                  <div className="text-[10px] font-mono text-zinc-400 mt-0.5">
                    Or run ComfyUI in the Diffusion tab to generate directly
                  </div>
                </div>
              )}
            </div>

            {/* Copy Prompt Card */}
            <div className="p-3 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                <span>ASSET GENERATION PROMPT</span>
                <select
                  aria-label="Asset target platform"
                  value={assetPlatform}
                  onChange={(e) => setAssetPlatform(e.target.value as any)}
                  className="bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-[10px] text-amber-300"
                >
                  <option value="flux">Flux (clean text)</option>
                  <option value="comfyui">ComfyUI (no MJ flags)</option>
                  <option value="midjourney">Midjourney (--v 6.1)</option>
                  <option value="generic">Generic</option>
                </select>
              </div>
              <p className="text-[11px] font-mono text-zinc-300 select-all leading-relaxed line-clamp-3">
                {fullSrefPrompt}
              </p>
              <button
                onClick={handleCopyPrompt}
                className="w-full py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow transition active:scale-[0.98]"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied Prompt!' : `Copy for ${assetPlatform.toUpperCase()}`}</span>
              </button>
            </div>
          </div>
        )}

        {/* ======================================= */}
        {/* TAB 2: COSTUME & APPEARANCE VARIANTS */}
        {/* ======================================= */}
        {activeTab === 'variants' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-zinc-200">Costumes & State Variants</h4>
                <p className="text-[10px] text-zinc-400">
                  Manage wardrobes, battle damage, or seasonal attire with prompt overrides.
                </p>
              </div>
              <button
                onClick={handleAddVariant}
                className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 text-xs font-mono font-medium flex items-center gap-1 transition"
              >
                <Plus className="w-3.5 h-3.5" /> Add Variant
              </button>
            </div>

            {/* Variants List */}
            <div className="space-y-2.5">
              {variants.map((v) => {
                const isActive = v.id === activeVariantId;
                return (
                  <div
                    key={v.id}
                    className={`p-3 rounded-xl border transition space-y-2.5 ${
                      isActive
                        ? 'bg-amber-500/10 border-amber-500/50 ring-1 ring-amber-500/30'
                        : 'bg-zinc-900/60 border-zinc-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleSetActiveVariant(v.id)}
                          className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center transition ${
                            isActive
                              ? 'border-amber-400 bg-amber-500'
                              : 'border-zinc-600 hover:border-zinc-400'
                          }`}
                        >
                          {isActive && <div className="w-1.5 h-1.5 rounded-full bg-zinc-950" />}
                        </button>
                        <input
                          type="text"
                          value={v.label}
                          onChange={(e) => handleUpdateVariant(v.id, { label: e.target.value })}
                          className="bg-transparent border-none text-xs font-bold text-zinc-100 focus:outline-none focus:ring-1 focus:ring-amber-500 rounded px-1"
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        {v.isDefault && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono">
                            DEFAULT
                          </span>
                        )}
                        {variants.length > 1 && (
                          <button
                            onClick={() => handleDeleteVariant(v.id)}
                            className="p-1 rounded text-zinc-500 hover:text-red-400 hover:bg-zinc-800 transition"
                            title="Delete Variant"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] uppercase font-mono text-zinc-400">
                        Wardrobe / State Prompt Override
                      </label>
                      <textarea
                        value={v.promptDescription}
                        onChange={(e) =>
                          handleUpdateVariant(v.id, { promptDescription: e.target.value })
                        }
                        rows={2}
                        placeholder="e.g. Wearing an oversized obsidian leather blazer, silver ring accents, relaxed collar"
                        className="w-full p-2 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200 font-mono focus:outline-none focus:border-amber-500 resize-none leading-relaxed"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ======================================= */}
        {/* TAB 3: COMFYUI DIFFUSION STUDIO */}
        {/* ======================================= */}
        {activeTab === 'generator' && (
          <div className="space-y-3.5">
            <div>
              <h4 className="text-xs font-bold text-zinc-200">ComfyUI Diffusion Studio</h4>
              <p className="text-[10px] text-zinc-400">
                Run local or cloud diffusion to render camera turnarounds and attach directly.
              </p>
            </div>

            {/* Workflow selector */}
            <div className="space-y-1">
              <label className="text-[10px] uppercase font-mono text-zinc-400">
                ComfyUI Image Workflow
              </label>
              {workflows.length > 0 ? (
                <select
                  value={selectedWorkflowId}
                  onChange={(e) => setSelectedWorkflowId(e.target.value)}
                  className="w-full p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-100 font-mono focus:outline-none focus:border-amber-500"
                >
                  {workflows.map((wf) => (
                    <option key={wf.id} value={wf.id}>
                      {wf.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-400 font-mono">
                  No image workflows discovered. Connect ComfyUI or specify workflow ID.
                </div>
              )}
            </div>

            {/* Prompt */}
            <div className="space-y-1">
              <label className="text-[10px] uppercase font-mono text-zinc-400">
                Generation Prompt
              </label>
              <textarea
                value={generatorPrompt}
                onChange={(e) => setGeneratorPrompt(e.target.value)}
                rows={3}
                className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 font-mono focus:outline-none focus:border-amber-500 resize-none leading-relaxed"
              />
            </div>

            {/* Seed & Controls */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] uppercase font-mono text-zinc-400">Seed</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    value={generatorSeed}
                    onChange={(e) => setGeneratorSeed(parseInt(e.target.value) || 0)}
                    className="w-full p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-100 font-mono focus:outline-none focus:border-amber-500"
                  />
                  <button
                    onClick={() => setGeneratorSeed(Math.floor(Math.random() * 1000000))}
                    className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition"
                    title="Randomize Seed"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] uppercase font-mono text-zinc-400">
                  Reference Asset (--cref)
                </label>
                <select
                  value={generatorReference}
                  onChange={(e) => setGeneratorReference(e.target.value)}
                  className="w-full p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-100 font-mono focus:outline-none focus:border-amber-500"
                >
                  <option value="">None (Base Gen)</option>
                  {Object.values(project.nodes)
                    .filter((n) => n.stage === 'assets' && n.artifacts?.mediaUrl)
                    .map((n) => (
                      <option key={n.id} value={n.artifacts.mediaUrl}>
                        {n.title}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {/* Error display */}
            {generatorError && (
              <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 font-mono">
                {generatorError}
              </div>
            )}

            {/* Job progress status */}
            {generatorJob && (
              <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-zinc-400">Status:</span>
                  <span
                    className={`font-bold uppercase ${
                      generatorJob.status === 'complete'
                        ? 'text-emerald-400'
                        : generatorJob.status === 'failed'
                        ? 'text-red-400'
                        : 'text-amber-400'
                    }`}
                  >
                    {generatorJob.status}
                  </span>
                </div>
                {generatorJob.media && (
                  <div className="aspect-video rounded-lg overflow-hidden bg-black/60 relative">
                    <img
                      src={generatorJob.media}
                      alt="Generated turnaround"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Run Button */}
            <button
              onClick={handleRunComfy}
              disabled={isSubmittingJob || generatorJob?.status === 'waiting'}
              className="w-full py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 font-bold text-xs flex items-center justify-center gap-2 shadow transition active:scale-[0.98]"
            >
              {isSubmittingJob || generatorJob?.status === 'waiting' ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Synthesizing Diffusion Turnaround...</span>
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" />
                  <span>Generate Turnaround in ComfyUI</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* ======================================= */}
        {/* TAB 4: SCENE & CAST APPEARANCES */}
        {/* ======================================= */}
        {activeTab === 'appearances' && (
          <div className="space-y-4">
            <div>
              <h4 className="text-xs font-bold text-zinc-200">Scene & Shot Appearances</h4>
              <p className="text-[10px] text-zinc-400">
                Toggle cast bindings across project scenes. Bound shots draw purple dashed lines on the
                canvas.
              </p>
            </div>

            {/* Scenes and child shots */}
            <div className="space-y-3">
              {(project.scenes || []).map((scene, idx) => {
                const childShots = Object.values(project.nodes).filter(
                  (n) => n.stage === 'shot' && (n.sceneId === scene.id || n.parentId === scene.id)
                );

                return (
                  <div
                    key={scene.id || idx}
                    className="p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                          SCENE {idx + 1}
                        </span>
                        <h5 className="text-xs font-bold text-zinc-200">{scene.name || `Scene ${idx + 1}`}</h5>
                      </div>
                      <button
                        onClick={() => handleBindAllInScene(scene.id)}
                        className="text-[10px] font-mono text-amber-400 hover:text-amber-300 transition"
                      >
                        Bind All Shots
                      </button>
                    </div>

                    {childShots.length === 0 ? (
                      <p className="text-[10px] text-zinc-500 italic pl-1">No shots in this scene</p>
                    ) : (
                      <div className="space-y-1.5">
                        {childShots.map((shot) => {
                          const isBound = shot.boundAssetIds?.includes(anchorId);
                          return (
                            <div
                              key={shot.id}
                              onClick={() => toggleShotBinding(shot)}
                              className={`p-2 rounded-lg border cursor-pointer transition flex items-center justify-between ${
                                isBound
                                  ? 'bg-purple-950/40 border-purple-500/50 text-purple-200 ring-1 ring-purple-500/20'
                                  : 'bg-zinc-950/60 border-zinc-800/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <div
                                  className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition ${
                                    isBound
                                      ? 'bg-purple-600 border-purple-400 text-white'
                                      : 'border-zinc-700 bg-zinc-900'
                                  }`}
                                >
                                  {isBound && <Check className="w-2.5 h-2.5" />}
                                </div>
                                <span className="text-xs font-medium">{shot.title}</span>
                              </div>
                              <span className="text-[9px] font-mono text-zinc-500">
                                {isBound ? 'Bound (Dashed Line Active)' : 'Unbound'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Footer Status */}
      <div className="px-4 py-2 border-t border-white/5 bg-zinc-900/40 flex items-center justify-between text-[10px] font-mono text-zinc-500 shrink-0">
        <div className="flex items-center gap-1.5">
          <div className={`w-1.5 h-1.5 rounded-full ${isSaving ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`} />
          <span>{isSaving ? 'Saving asset...' : 'Asset saved'}</span>
        </div>
        <span>Node ID: {node.id.slice(0, 12)}</span>
      </div>
    </div>
  );
};
