import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  Upload,
  User,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import type { AssetAngle, AssetCategory, FilmProject, ProjectAsset } from '../../types';
import { CharacterVoiceSection } from './CharacterVoiceSection';
import { mediaUrl } from '../timeline/productionAssembly';

interface AssetStudioModalProps {
  project: FilmProject;
  asset: ProjectAsset;
  onUpdateProject: (updated: FilmProject) => void;
  onBack?: () => void;
  onClose: () => void;
}

interface ImageProviderDescriptor {
  id: string;
  label: string;
  defaultModelId: string;
  models: Array<{ id: string; label: string; note?: string }>;
  capabilities: {
    textToImage: boolean;
    imageToImage: boolean;
    multiReference: boolean;
    maxVariations: number;
    aspectRatios: string[];
  };
  availability: { status: 'ready' | 'missing_credentials' | 'unavailable'; reason?: string };
}

const CATEGORIES: Array<{ id: AssetCategory; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'character', label: 'Character', icon: User },
  { id: 'prop', label: 'Prop', icon: Box },
  { id: 'environment', label: 'Environment', icon: MapPin },
  { id: 'product', label: 'Product', icon: Sparkles },
];

const ANGLES: Array<{ id: AssetAngle; label: string }> = [
  { id: 'portrait', label: 'Portrait' },
  { id: 'three_quarter', label: '3/4 Turnaround' },
  { id: 'full_body', label: 'Full Body' },
  { id: 'wide_plate', label: 'Wide Plate' },
  { id: 'elevation', label: 'Elevation' },
  { id: 'macro_detail', label: 'Macro Detail' },
  { id: 'custom', label: 'Custom' },
];

export const AssetStudioModal: React.FC<AssetStudioModalProps> = ({
  project,
  asset,
  onUpdateProject,
  onBack,
  onClose,
}) => {
  const [name, setName] = useState(asset.name);
  const [category, setCategory] = useState<AssetCategory>(asset.category);
  const [coreDescription, setCoreDescription] = useState(asset.coreDescription);
  const [negativeGuards, setNegativeGuards] = useState(asset.negativeGuards || '');
  const [tagsText, setTagsText] = useState((asset.tags ?? []).join(', '));
  const [isDrafting, setIsDrafting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [selectedVariantId, setSelectedVariantId] = useState(asset.defaultVariantId || asset.variants[0]?.id);
  const [editingVariantId, setEditingVariantId] = useState<string | null>(null);
  const [characterDetailTab, setCharacterDetailTab] = useState<'visuals' | 'voice'>('visuals');
  const [refinedIds, setRefinedIds] = useState<string[]>([]);
  const [lastJobMode, setLastJobMode] = useState<'generate' | 'refine'>('generate');
  const [previewZoom, setPreviewZoom] = useState(1);
  const [previewPan, setPreviewPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [panDrag, setPanDrag] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const selectedVariant = useMemo(
    () => asset.variants.find((v) => v.id === (editingVariantId ?? selectedVariantId)) ?? asset.variants[0],
    [asset.variants, editingVariantId, selectedVariantId],
  );
  const isVariantStep = Boolean(editingVariantId && selectedVariant);

  useEffect(() => {
    setPreviewZoom(1);
    setPreviewPan({ x: 0, y: 0 });
    setPanDrag(null);
  }, [selectedVariant?.id]);

  const [varLabel, setVarLabel] = useState(selectedVariant?.label || 'Default');
  const [varAngle, setVarAngle] = useState<AssetAngle>(selectedVariant?.angle || 'portrait');
  const [varDelta, setVarDelta] = useState(selectedVariant?.promptDelta || '');
  const [providerId, setProviderId] = useState(selectedVariant?.generation.providerId || 'gemini');
  const [modelId, setModelId] = useState(selectedVariant?.generation.modelId || '');
  const [aspectRatio, setAspectRatio] = useState(selectedVariant?.generation.aspectRatio || '3:4');
  const [additionalPrompt, setAdditionalPrompt] = useState(selectedVariant?.generation.additionalPrompt || '');
  const [refinementInstruction, setRefinementInstruction] = useState('');
  const [variantCount, setVariantCount] = useState(1);

  const [providers, setProviders] = useState<ImageProviderDescriptor[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState('');
  const [jobError, setJobError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!selectedVariant) return;
    setVarLabel(selectedVariant.label);
    setVarAngle(selectedVariant.angle);
    setVarDelta(selectedVariant.promptDelta || '');
    setProviderId(selectedVariant.generation.providerId || 'gemini');
    setModelId(selectedVariant.generation.modelId || '');
    setAspectRatio(selectedVariant.generation.aspectRatio || '3:4');
    setAdditionalPrompt(selectedVariant.generation.additionalPrompt || '');
  }, [selectedVariant?.id]);

  useEffect(() => {
    let active = true;
    apiFetch('/api/assets/providers')
      .then((res) => res.json())
      .then((data) => {
        if (active && Array.isArray(data.providers)) setProviders(data.providers);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!jobId) return;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}/generations/${jobId}`);
        const data = await res.json();
        if (data.job) {
          setJobStatus(data.job.status);
          if (data.job.status === 'complete') {
            clearInterval(timer);
            setJobId(null);
            setRefinementInstruction('');
            if (data.project) onUpdateProject(data.project);
            const createdIds: string[] = Array.isArray(data.job.createdVariantIds)
              ? data.job.createdVariantIds
              : [];
            if (createdIds[0]) {
              if (lastJobMode === 'refine') {
                setRefinedIds((prev) => {
                  const base = editingVariantId ? [editingVariantId] : [];
                  return Array.from(new Set([...base, ...prev, ...createdIds]));
                });
              }
              setSelectedVariantId(createdIds[0]);
              if (editingVariantId) setEditingVariantId(createdIds[0]);
            }
          } else if (data.job.status === 'failed') {
            clearInterval(timer);
            setJobId(null);
            setJobError(data.job.error || 'Generation failed.');
          }
        }
      } catch {
        // retry on next tick
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [jobId, project.id, asset.id, onUpdateProject]);

  const activeProvider = useMemo(() => providers.find((p) => p.id === providerId), [providers, providerId]);

  const saveAll = async () => {
    setIsSaving(true);
    try {
      const tags = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: project.revision ?? 0,
          name: name.trim() || asset.name,
          category,
          coreDescription,
          negativeGuards,
          tags,
          ...(selectedVariant
            ? {
                variantPatch: {
                  id: selectedVariant.id,
                  label: varLabel.trim() || selectedVariant.label,
                  angle: varAngle,
                  promptDelta: varDelta,
                  generation: {
                    providerId,
                    ...(modelId ? { modelId } : {}),
                    aspectRatio,
                    additionalPrompt,
                  },
                },
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (data.project) onUpdateProject(data.project);
      return data.project as FilmProject | undefined;
    } finally {
      setIsSaving(false);
    }
  };

  /** Selects a variant as the asset default without toggling the Save Changes loading state. */
  const handleSelectDefaultVariant = async (variantId: string) => {
    const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        revision: project.revision ?? 0,
        defaultVariantId: variantId,
      }),
    });
    const data = await res.json();
    if (data.project) onUpdateProject(data.project);
  };

  const handleDraftWithCli = async () => {
    const brief = coreDescription.trim() || name.trim();
    if (!brief) return;
    setIsDrafting(true);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}/draft-identity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brief }),
      });
      const data = await res.json();
      if (data.drafted) {
        setCoreDescription(data.drafted.coreDescription || '');
        if (data.drafted.negativeGuards) setNegativeGuards(data.drafted.negativeGuards);
        if (Array.isArray(data.drafted.tags)) setTagsText(data.drafted.tags.join(', '));
      }
    } finally {
      setIsDrafting(false);
    }
  };

  const handleAddVariant = async (sourceId = selectedVariant?.id, openInEditor = true) => {
    const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}/variants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        revision: project.revision ?? 0,
        sourceVariantId: sourceId,
      }),
    });
    const data = await res.json();
    if (data.project) onUpdateProject(data.project);
    if (data.variant?.id) {
      setSelectedVariantId(data.variant.id);
      if (openInEditor) setEditingVariantId(data.variant.id);
    }
  };

  const handleDeleteVariant = async (variantId: string) => {
    if (asset.variants.length <= 1) return;
    const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}/variants/${variantId}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (data.project) onUpdateProject(data.project);
    if (editingVariantId === variantId) setEditingVariantId(null);
    if (selectedVariantId === variantId && data.asset?.variants?.[0]) {
      setSelectedVariantId(data.asset.variants[0].id);
    }
  };

  const handleKeepRefinedVersion = async (keepId: string) => {
    const toDelete = refinedIds.filter((id) => id !== keepId);
    for (const id of toDelete) {
      if (asset.variants.length <= 1) break;
      await apiFetch(`/api/projects/${project.id}/assets/${asset.id}/variants/${id}`, {
        method: 'DELETE',
      }).then(async (res) => {
        const d = await res.json();
        if (d.project) onUpdateProject(d.project);
      });
    }
    setSelectedVariantId(keepId);
    setEditingVariantId(keepId);
    setRefinedIds([]);
  };

  const handleGenerate = async (mode: 'generate' | 'refine') => {
    setJobError('');
    setLastJobMode(mode);
    const updatedProject = await saveAll();
    const rev = updatedProject?.revision ?? (project.revision ?? 0);
    const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}/generations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        revision: rev,
        requestId: `req_${Date.now()}`,
        variantId: selectedVariant?.id,
        providerId,
        ...(modelId ? { modelId } : {}),
        aspectRatio,
        mode,
        outputTarget: 'variant',
        count: mode === 'refine' ? 1 : variantCount,
        additionalPrompt,
        ...(mode === 'refine' ? { refinementInstruction } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setJobError(data.error || 'Failed to start generation.');
      return;
    }
    if (data.job?.id) {
      setJobId(data.job.id);
      setJobStatus(data.job.status);
    }
  };

  const handleImport = async (file: File) => {
    if (!selectedVariant) return;
    const buf = await file.arrayBuffer();
    const res = await apiFetch(
      `/api/projects/${project.id}/assets/${asset.id}/variants/${selectedVariant.id}/import`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: buf,
      },
    );
    const data = await res.json();
    if (data.project) onUpdateProject(data.project);
  };

  const handleDeleteAsset = async () => {
    const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.project) onUpdateProject(data.project);
    onClose();
  };

  const handleCopyPrompt = async () => {
    const text = [coreDescription, varDelta, additionalPrompt, negativeGuards ? `--no ${negativeGuards}` : '']
      .filter(Boolean)
      .join(', ');
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const usedInNodes = useMemo(
    () => Object.values(project.nodes).filter((n) => n.assetBindings?.some((b) => b.assetId === asset.id)),
    [project.nodes, asset.id],
  );

  return (
    <aside
      className={`${
        isVariantStep ? 'w-[680px]' : 'w-[420px]'
      } max-w-[calc(100vw-5rem)] max-h-[calc(100vh-5rem)] flex flex-col rounded-2xl border border-white/10 bg-[#0d0e14]/95 backdrop-blur-xl shadow-2xl text-zinc-100 select-none overflow-hidden transition-[width] duration-150`}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 bg-black/30">
        <div className="flex items-center gap-2 min-w-0">
          {(isVariantStep || onBack) && (
            <button
              type="button"
              onClick={() => (isVariantStep ? setEditingVariantId(null) : onBack?.())}
              title={isVariantStep ? `Back to ${name}` : 'Back to Asset Library'}
              className="p-1 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
          <h2 className="text-sm font-semibold truncate">
            {isVariantStep ? `${name} / ${varLabel || selectedVariant.label}` : name}
          </h2>
          <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 shrink-0">
            {isVariantStep ? 'Variant' : category}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!isVariantStep && (
            <button
              onClick={handleDeleteAsset}
              title="Delete Asset"
              className="p-1.5 rounded-lg hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      {!isVariantStep ? (
        <div className="divide-y divide-white/10">
          {/* Core Identity */}
          <div className="p-3.5 space-y-2.5">
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-zinc-400">Asset Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg bg-black/40 border border-white/10 px-3 py-1.5 text-sm focus:outline-none focus:border-purple-500"
            />
          </div>

            <div className="grid grid-cols-4 gap-1.5">
              {CATEGORIES.map(({ id: cid, label, icon: Icon }) => (
                <button
                  key={cid}
                  onClick={() => setCategory(cid)}
                  className={`flex flex-col items-center gap-1 py-2 rounded-lg border text-[11px] transition ${
                    category === cid
                      ? 'bg-purple-500/20 border-purple-500 text-purple-200'
                      : 'bg-black/30 border-white/10 text-zinc-400 hover:border-white/20'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {category === 'character' && (
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-black/40 p-1">
                <button
                  type="button"
                  onClick={() => setCharacterDetailTab('visuals')}
                  className={`rounded-md py-1.5 text-xs font-medium transition ${
                    characterDetailTab === 'visuals'
                      ? 'bg-purple-500/25 text-purple-100 border border-purple-500/40'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Visual Identity
                </button>
                <button
                  type="button"
                  onClick={() => setCharacterDetailTab('voice')}
                  className={`rounded-md py-1.5 text-xs font-medium transition flex items-center justify-center gap-1.5 ${
                    characterDetailTab === 'voice'
                      ? 'bg-purple-500/25 text-purple-100 border border-purple-500/40'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span>Voice Casting</span>
                  {asset.voiceProfile?.settings.voiceId && (
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-zinc-300">
                      {asset.voiceProfile.settings.voiceId}
                    </span>
                  )}
                </button>
              </div>
            )}

            {category === 'character' && characterDetailTab === 'voice' ? (
              <CharacterVoiceSection
                projectId={project.id}
                projectRev={project.revision}
                asset={asset}
                onUpdateProject={onUpdateProject}
              />
            ) : (
              <>
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-zinc-400">Core Visual Identity</label>
                  <div className="relative">
                    <textarea
                      value={coreDescription}
                      onChange={(e) => setCoreDescription(e.target.value)}
                      rows={4}
                      placeholder="Describe appearance, face, proportions, materials... Click the wand to refine with AI."
                      className="w-full rounded-lg bg-black/40 border border-white/10 pl-3 pr-9 py-2 text-xs focus:outline-none focus:border-purple-500"
                    />
                    <button
                      type="button"
                      onClick={() => void handleDraftWithCli()}
                      disabled={isDrafting || (!coreDescription.trim() && !name.trim())}
                      title={`Refine visual identity (${asset.modelEngine})`}
                      className="absolute bottom-2 right-2 p-1.5 rounded-md bg-purple-600/20 hover:bg-purple-600/40 border border-purple-500/30 text-purple-300 disabled:opacity-40 transition"
                    >
                      <Wand2 className={`w-3.5 h-3.5 ${isDrafting ? 'animate-pulse' : ''}`} />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-400 mb-1">Negative Guards</label>
                    <input
                      value={negativeGuards}
                      onChange={(e) => setNegativeGuards(e.target.value)}
                      placeholder="Things to avoid..."
                      className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-400 mb-1">Tags</label>
                    <input
                      value={tagsText}
                      onChange={(e) => setTagsText(e.target.value)}
                      placeholder="protagonist, act-1"
                      className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <span className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                Used In ({usedInNodes.length})
              </span>
              {usedInNodes.length === 0 ? (
                <p className="text-[11px] text-zinc-500">Not bound to any Story, Scene, or Shot yet.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {usedInNodes.map((n) => (
                    <span
                      key={n.id}
                      className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[11px] text-zinc-300"
                    >
                      {n.title} <span className="text-zinc-500">({n.stage})</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Horizontal Variants List */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-200">
                Variants & Looks ({asset.variants.length})
              </span>
              <button
                type="button"
                onClick={() => void handleAddVariant()}
                className="px-2.5 py-1 rounded-lg bg-purple-600/80 hover:bg-purple-500 text-xs font-medium flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> New Variant
              </button>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1">
              {asset.variants.map((v) => {
                const isSelected = v.id === selectedVariant?.id;
                const isDefault = v.id === asset.defaultVariantId;
                return (
                  <div
                    key={v.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setRefinedIds([]);
                      setSelectedVariantId(v.id);
                      setEditingVariantId(v.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setRefinedIds([]);
                        setSelectedVariantId(v.id);
                        setEditingVariantId(v.id);
                      }
                    }}
                    className={`group/card relative shrink-0 w-24 rounded-lg border p-1.5 text-left transition cursor-pointer ${
                      isSelected
                        ? 'border-purple-500/60 bg-purple-500/10 hover:border-purple-400'
                        : 'border-white/10 bg-black/30 hover:border-white/25'
                    }`}
                  >
                    <div className="relative mb-1">
                      {v.media?.mediaUrl ? (
                        <img
                          src={mediaUrl(project.id, v.media.mediaUrl)}
                          alt={v.label}
                          className="w-full h-16 object-cover rounded"
                        />
                      ) : (
                        <div className="w-full h-16 rounded bg-white/5 flex items-center justify-center text-[10px] text-zinc-500">
                          No image
                        </div>
                      )}
                      <div className="absolute top-1 right-1 flex items-center gap-0.5 rounded bg-black/75 border border-white/10 p-0.5 opacity-0 group-hover/card:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isDefault) void handleSelectDefaultVariant(v.id);
                          }}
                          disabled={isDefault}
                          title={isDefault ? 'Default variant' : 'Mark as default'}
                          className={`p-0.5 rounded transition ${
                            isDefault
                              ? 'text-amber-400 cursor-default'
                              : 'text-zinc-300 hover:text-amber-300 hover:bg-white/10'
                          }`}
                        >
                          <Star className={`w-2.5 h-2.5 ${isDefault ? 'fill-amber-400' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleAddVariant(v.id, false);
                          }}
                          title="Duplicate variant"
                          className="p-0.5 rounded text-zinc-300 hover:text-white hover:bg-white/10 transition"
                        >
                          <Copy className="w-2.5 h-2.5" />
                        </button>
                        {asset.variants.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteVariant(v.id);
                            }}
                            title="Delete variant"
                            className="p-0.5 rounded text-zinc-300 hover:text-rose-300 hover:bg-rose-500/20 transition"
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-[10px] font-medium truncate flex items-center gap-1">
                      {isDefault && <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400 shrink-0" />}
                      <span className="truncate">{v.label}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Variant Sub-Step: Left Form + Right Preview & Refine */
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/10">
          {/* Left: Variant Generation Form */}
          <div className="p-3.5 space-y-2.5">
            <div>
              <label className="block text-[10px] text-zinc-400 mb-1">Variant Name</label>
              <input
                value={varLabel}
                onChange={(e) => setVarLabel(e.target.value)}
                className="w-full rounded bg-black/40 border border-white/10 px-2.5 py-1 text-xs font-medium"
                placeholder="Variant name..."
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-zinc-400 mb-1">Angle / Framing</label>
                <select
                  value={varAngle}
                  onChange={(e) => setVarAngle(e.target.value as AssetAngle)}
                  className="w-full rounded bg-black/40 border border-white/10 px-2 py-1 text-xs"
                >
                  {ANGLES.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-zinc-400 mb-1">Aspect Ratio</label>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                  className="w-full rounded bg-black/40 border border-white/10 px-2 py-1 text-xs"
                >
                  {(activeProvider?.capabilities.aspectRatios ?? ['1:1', '3:4', '4:3', '16:9', '9:16']).map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] text-zinc-400 mb-1">
                Variant Delta (Outfit / Lighting / Mood)
              </label>
              <input
                value={varDelta}
                onChange={(e) => setVarDelta(e.target.value)}
                placeholder="e.g. wet olive trench coat, neon rim light..."
                className="w-full rounded bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] text-zinc-400 mb-1">Provider</label>
                <select
                  value={providerId}
                  onChange={(e) => {
                    setProviderId(e.target.value);
                    const next = providers.find((p) => p.id === e.target.value);
                    if (next) setModelId(next.defaultModelId);
                  }}
                  className="w-full rounded bg-black/40 border border-white/10 px-2 py-1 text-xs"
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-zinc-400 mb-1">Model</label>
                <select
                  value={modelId || activeProvider?.defaultModelId || ''}
                  onChange={(e) => setModelId(e.target.value)}
                  className="w-full rounded bg-black/40 border border-white/10 px-2 py-1 text-xs"
                >
                  {(activeProvider?.models ?? [{ id: 'default', label: 'Default' }]).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-zinc-400 mb-1">Variations</label>
                <select
                  value={variantCount}
                  onChange={(e) => setVariantCount(Number(e.target.value))}
                  className="w-full rounded bg-black/40 border border-white/10 px-2 py-1 text-xs"
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? '1' : `${n}x`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {providerId === 'external' ? (
              <button
                onClick={handleCopyPrompt}
                className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 py-2 text-xs font-medium"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied Prompt!' : 'Copy Platform Prompt'}
              </button>
            ) : (
              <button
                onClick={() => void handleGenerate('generate')}
                disabled={Boolean(jobId)}
                className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 py-2 text-xs font-semibold"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${jobId ? 'animate-spin' : ''}`} />
                {jobId
                  ? `Generating (${jobStatus})...`
                  : variantCount > 1
                    ? `Generate ${variantCount} Variants`
                    : 'Generate Variant Image'}
              </button>
            )}

            {jobError && <p className="text-xs text-rose-400">{jobError}</p>}

            <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 hover:border-purple-400/60 py-2 text-xs text-zinc-300 cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Import Image for This Variant
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImport(file);
                }}
              />
            </label>
          </div>

          {/* Right: Interactive Preview + Refine at Bottom */}
          <div className="p-3.5 flex flex-col justify-between gap-2.5 bg-black/20">
            {(() => {
              const rawPreviewList =
                refinedIds.length > 1
                  ? refinedIds
                      .map((id) => asset.variants.find((v) => v.id === id))
                      .filter((v): v is NonNullable<typeof v> => Boolean(v))
                  : asset.variants;
              const previewList = rawPreviewList.filter((v) => Boolean(v.media?.mediaUrl));
              const currentIdx = Math.max(
                0,
                previewList.findIndex((v) => v.id === selectedVariant.id),
              );
              const stepVariant = (delta: number) => {
                if (previewList.length <= 1) return;
                const next = previewList[(currentIdx + delta + previewList.length) % previewList.length];
                setSelectedVariantId(next.id);
                setEditingVariantId(next.id);
              };
              const isSelectedVariant =
                refinedIds.length > 1 ? false : asset.defaultVariantId === selectedVariant.id;

              return (
                <div className="flex-1 flex flex-col gap-1.5 min-h-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-zinc-400">Preview</span>
                    <div className="flex items-center gap-2">
                      {selectedVariant.media?.width && selectedVariant.media?.height && (
                        <span className="text-[10px] font-mono text-zinc-500">
                          {selectedVariant.media.width}×{selectedVariant.media.height}
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    onWheel={(e) => {
                      if (!selectedVariant.media?.mediaUrl) return;
                      e.preventDefault();
                      setPreviewZoom((z) => {
                        const next = Math.min(4, Math.max(1, Number((z + (e.deltaY < 0 ? 0.25 : -0.25)).toFixed(2))));
                        if (next === 1) setPreviewPan({ x: 0, y: 0 });
                        return next;
                      });
                    }}
                    onPointerDown={(e) => {
                      if (previewZoom <= 1 || (e.target as HTMLElement).closest('button')) return;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setPanDrag({
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: previewPan.x,
                        origY: previewPan.y,
                      });
                    }}
                    onPointerMove={(e) => {
                      if (!panDrag) return;
                      setPreviewPan({
                        x: panDrag.origX + (e.clientX - panDrag.startX),
                        y: panDrag.origY + (e.clientY - panDrag.startY),
                      });
                    }}
                    onPointerUp={() => setPanDrag(null)}
                    onPointerCancel={() => setPanDrag(null)}
                    className={`group/preview relative flex-1 min-h-[250px] rounded-xl border border-white/10 bg-black/40 overflow-hidden flex items-center justify-center ${
                      previewZoom > 1 ? (panDrag ? 'cursor-grabbing' : 'cursor-grab') : ''
                    }`}
                  >
                    {/* Top-left floating Select(ed) checkbox */}
                    <button
                      type="button"
                      onClick={() => {
                        if (refinedIds.length > 1) {
                          void handleKeepRefinedVersion(selectedVariant.id);
                        } else if (!isSelectedVariant) {
                          void handleSelectDefaultVariant(selectedVariant.id);
                        }
                      }}
                      className={`absolute top-2.5 left-2.5 z-20 inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-medium backdrop-blur-md transition ${
                        isSelectedVariant
                          ? 'bg-purple-600/80 border-purple-400/60 text-white'
                          : 'bg-black/70 border-white/15 text-zinc-200 hover:border-purple-400/60'
                      }`}
                      title={refinedIds.length > 1 ? 'Keep this refined version' : 'Select as default variant'}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${
                          isSelectedVariant
                            ? 'bg-white text-purple-700 border-white'
                            : 'border-white/40 bg-black/40 text-transparent'
                        }`}
                      >
                        <Check className="w-2.5 h-2.5" />
                      </span>
                      <span>{isSelectedVariant ? 'Selected' : refinedIds.length > 1 ? 'Keep' : 'Select'}</span>
                    </button>

                    {/* Top-right Zoom controls */}
                    {selectedVariant.media?.mediaUrl && (
                      <div className="absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-0.5 rounded-lg border border-white/15 bg-black/70 backdrop-blur-md p-0.5 opacity-90 hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewZoom((z) => {
                              const next = Math.max(1, Number((z - 0.5).toFixed(2)));
                              if (next === 1) setPreviewPan({ x: 0, y: 0 });
                              return next;
                            })
                          }
                          title="Zoom out"
                          className="p-1 rounded hover:bg-white/10 text-zinc-200"
                        >
                          <ZoomOut className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewZoom(1);
                            setPreviewPan({ x: 0, y: 0 });
                          }}
                          title="Reset zoom"
                          className="px-1.5 py-0.5 rounded hover:bg-white/10 text-[10px] font-mono text-zinc-200 inline-flex items-center gap-0.5"
                        >
                          {Math.round(previewZoom * 100)}%
                          {previewZoom > 1 && <RotateCcw className="w-2.5 h-2.5 ml-0.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewZoom((z) => Math.min(4, Number((z + 0.5).toFixed(2))))}
                          title="Zoom in"
                          className="p-1 rounded hover:bg-white/10 text-zinc-200"
                        >
                          <ZoomIn className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {/* Left & Right Previous / Next arrows */}
                    {previewList.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => stepVariant(-1)}
                          title="Previous version"
                          className="absolute left-2 top-1/2 -translate-y-1/2 z-20 p-1.5 rounded-full bg-black/70 border border-white/15 text-zinc-200 hover:bg-black/90 opacity-85 hover:opacity-100 transition"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => stepVariant(1)}
                          title="Next version"
                          className="absolute right-2 top-1/2 -translate-y-1/2 z-20 p-1.5 rounded-full bg-black/70 border border-white/15 text-zinc-200 hover:bg-black/90 opacity-85 hover:opacity-100 transition"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    {/* Image */}
                    {selectedVariant.media?.mediaUrl ? (
                      <img
                        src={mediaUrl(project.id, selectedVariant.media.mediaUrl)}
                        alt={selectedVariant.label}
                        draggable={false}
                        style={{
                          transform: `translate(${previewPan.x}px, ${previewPan.y}px) scale(${previewZoom})`,
                        }}
                        className="w-full h-full object-contain transition-transform duration-75 select-none"
                      />
                    ) : (
                      <span className="text-xs text-zinc-500">No image generated yet</span>
                    )}

                    {/* Bottom thumbnails strip */}
                    {previewList.length > 1 && (
                      <div className="absolute inset-x-2 bottom-2 z-20 opacity-90 hover:opacity-100 transition-opacity flex justify-center">
                        <div className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/80 backdrop-blur-md p-1 max-w-full overflow-x-auto">
                          {previewList.map((rv, idx) => {
                            const isActive = rv.id === selectedVariant.id;
                            return (
                              <button
                                key={rv.id}
                                type="button"
                                onClick={() => {
                                  setSelectedVariantId(rv.id);
                                  setEditingVariantId(rv.id);
                                }}
                                title={refinedIds.length > 1 ? (idx === 0 ? 'Original' : `Refined ${idx}`) : rv.label}
                                className={`shrink-0 w-10 h-10 rounded-md border overflow-hidden transition ${
                                  isActive
                                    ? 'border-purple-400 ring-1 ring-purple-400'
                                    : 'border-white/15 opacity-75 hover:opacity-100'
                                }`}
                              >
                                {rv.media?.mediaUrl ? (
                                  <img
                                    src={mediaUrl(project.id, rv.media.mediaUrl)}
                                    alt={rv.label}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="w-full h-full bg-white/5 flex items-center justify-center text-[8px] text-zinc-400">
                                    {idx + 1}
                                  </div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {selectedVariant.media?.mediaUrl && providerId !== 'external' && (
              <div className="flex items-center gap-2 shrink-0">
                <input
                  value={refinementInstruction}
                  onChange={(e) => setRefinementInstruction(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !jobId && refinementInstruction.trim()) {
                      e.preventDefault();
                      void handleGenerate('refine');
                    }
                  }}
                  placeholder="Refine this variant..."
                  className="flex-1 rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs focus:outline-none focus:border-purple-500"
                />
                <button
                  type="button"
                  onClick={() => void handleGenerate('refine')}
                  disabled={Boolean(jobId) || !refinementInstruction.trim()}
                  className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-xs font-semibold shrink-0"
                >
                  {jobId ? '...' : 'Refine'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer */}
      <div className="px-4 py-3 border-t border-white/10 bg-black/30 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {isVariantStep && selectedVariant && (
            <>
              {asset.variants.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleDeleteVariant(selectedVariant.id)}
                  title="Delete variant"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 border border-white/10 hover:border-rose-500/30 text-xs text-zinc-300 hover:text-rose-300 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSelectDefaultVariant(selectedVariant.id)}
                disabled={asset.defaultVariantId === selectedVariant.id}
                title={asset.defaultVariantId === selectedVariant.id ? 'Default variant' : 'Mark as default variant'}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition ${
                  asset.defaultVariantId === selectedVariant.id
                    ? 'bg-amber-500/20 border-amber-400/40 text-amber-200 cursor-default'
                    : 'bg-white/5 border-white/10 text-zinc-200 hover:border-amber-400/40 hover:text-amber-200'
                }`}
              >
                <Star
                  className={`w-3.5 h-3.5 ${
                    asset.defaultVariantId === selectedVariant.id ? 'fill-amber-400 text-amber-400' : ''
                  }`}
                />
                <span>{asset.defaultVariantId === selectedVariant.id ? 'Default' : 'Mark Default'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleAddVariant(selectedVariant.id, true)}
                title="Create a new variant from this one"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-zinc-200 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Variant</span>
              </button>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {(isVariantStep || onBack) && (
            <button
              onClick={() => (isVariantStep ? setEditingVariantId(null) : onBack?.())}
              className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium"
            >
              Back
            </button>
          )}
          <button
            onClick={() => void saveAll()}
            disabled={isSaving}
            className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-xs font-semibold"
          >
            {isSaving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
      </aside>
  );
};
