import { assetGenerationSelection } from './assetGenerationSelection';
import {
  buildAssetStudioBaseline,
  isAssetStudioFormDirty,
  type AssetStudioFormState,
} from './assetStudioForm';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  AudioLines,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  RotateCcw,
  Star,
  Trash2,
  Upload,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, projectRevision } from '../../services/api';
import type { AssetAngle, FilmProject, ProjectAsset } from '../../types';
import { mediaUrl } from '../timeline/productionAssembly';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import type { CastActions } from '../cast/castApi';
import { useAssetGeneration } from '../cast/useAssetGeneration';
import { CharacterVoiceSection } from './CharacterVoiceSection';

interface AssetStudioModalProps {
  project: FilmProject;
  asset: ProjectAsset;
  onUpdateProject: (updated: FilmProject) => void;
  initialTab?: StudioTab;
  actions: CastActions;
  /** Asked before the studio goes away: false while something changed here cannot be saved. */
  guard: { current: (() => Promise<boolean>) | null };
  onBack?: () => void;
  onClose: () => void;
}

interface ImageProviderDescriptor {
  id: string;
  label: string;
  defaultModelId: string;
  models: Array<{ id: string; label: string; note?: string }>;
  availability?: { status: string; reason?: string };
  capabilities: {
    imageToImage?: boolean;
    aspectRatios: string[];
    maxVariations: number;
  };
}

interface ComfyWorkflowOption {
  id: string;
  name: string;
  kind: 'image' | 'video';
  reference?: boolean;
}

type StudioTab = 'visuals' | 'voice';

const ANGLES: Array<{ id: AssetAngle; label: string }> = [
  { id: 'portrait', label: 'Portrait' },
  { id: 'three_quarter', label: '3/4 View' },
  { id: 'full_body', label: 'Full Body' },
  { id: 'macro_detail', label: 'Macro Detail' },
  { id: 'wide_plate', label: 'Wide Plate' },
  { id: 'elevation', label: 'Elevation' },
  { id: 'custom', label: 'Custom' },
];

export const AssetStudioModal: React.FC<AssetStudioModalProps> = ({
  project,
  asset,
  onUpdateProject,
  initialTab,
  actions,
  guard,
  onBack,
  onClose,
}) => {
  const saveVoice = useRef<(() => Promise<boolean>) | null>(null);
  const [activeTab, setActiveTab] = useState<StudioTab>(initialTab ?? 'visuals');
  const [previewZoom, setPreviewZoom] = useState(1);
  const [previewPan, setPreviewPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [panDrag, setPanDrag] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [openMenu, setOpenMenu] = useState<
    'category' | 'angle' | 'ratio' | 'provider' | 'count' | null
  >(null);

  const [selectedVariantId, setSelectedVariantId] = useState(
    asset.defaultVariantId || asset.variants[0]?.id,
  );
  const selectedVariant = useMemo(
    () => asset.variants.find((v) => v.id === selectedVariantId) ?? asset.variants[0],
    [asset.variants, selectedVariantId],
  );
  const baseline = useMemo(
    () => buildAssetStudioBaseline(asset, selectedVariant),
    [asset, selectedVariant],
  );

  const { name, category } = baseline;
  const [coreDescription, setCoreDescription] = useState(baseline.coreDescription);
  const [negativeGuards, setNegativeGuards] = useState(baseline.negativeGuards);

  const [varLabel, setVarLabel] = useState(baseline.varLabel);
  const [varAngle, setVarAngle] = useState<AssetAngle>(baseline.varAngle);
  const [varDelta, setVarDelta] = useState(baseline.varDelta);
  const [additionalPrompt, setAdditionalPrompt] = useState(baseline.additionalPrompt);
  const [providerId, setProviderId] = useState(baseline.providerId);
  const [modelId, setModelId] = useState(baseline.modelId);
  const [comfyWorkflows, setComfyWorkflows] = useState<ComfyWorkflowOption[]>([]);
  const [comfyWorkflowId, setComfyWorkflowId] = useState(baseline.comfyWorkflowId);
  const [comfyReferenceVariantId, setComfyReferenceVariantId] = useState(
    baseline.comfyReferenceVariantId,
  );
  const [aspectRatio, setAspectRatio] = useState(baseline.aspectRatio);
  const [variantCount, setVariantCount] = useState(1);
  const [refineText, setRefineText] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [providers, setProviders] = useState<ImageProviderDescriptor[]>([]);
  const [saving, setSaving] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const generation = useAssetGeneration(project.id, asset.id, onUpdateProject);
  const generating = generation.running;
  const [startError, setStartError] = useState<string | null>(null);
  const jobError = startError ?? generation.error;

  const applyFormState = (next: AssetStudioFormState) => {
    setCoreDescription(next.coreDescription);
    setNegativeGuards(next.negativeGuards);
    setVarLabel(next.varLabel);
    setVarAngle(next.varAngle);
    setVarDelta(next.varDelta);
    setAdditionalPrompt(next.additionalPrompt);
    setProviderId(next.providerId);
    setModelId(next.modelId);
    setComfyWorkflowId(next.comfyWorkflowId);
    setComfyReferenceVariantId(next.comfyReferenceVariantId);
    setAspectRatio(next.aspectRatio);
  };

  useEffect(() => {
    if (!selectedVariant) return;
    const next = buildAssetStudioBaseline(asset, selectedVariant);
    setVarLabel(next.varLabel);
    setVarAngle(next.varAngle);
    setVarDelta(next.varDelta);
    setAdditionalPrompt(next.additionalPrompt);
    setProviderId(next.providerId);
    setModelId(next.modelId);
    setComfyWorkflowId(next.comfyWorkflowId);
    setComfyReferenceVariantId(next.comfyReferenceVariantId);
    setAspectRatio(next.aspectRatio);
    setPreviewZoom(1);
    setPreviewPan({ x: 0, y: 0 });
  }, [selectedVariant?.id]);

  useEffect(() => {
    apiFetch('/api/assets/providers')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d?.providers)) setProviders(d.providers);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void apiFetch(`/api/projects/${project.id}/comfy/workflows`, {
      signal: controller.signal,
      errorToast: false,
    })
      .then((response) => response.json())
      .then((data) => {
        if (controller.signal.aborted || !Array.isArray(data?.workflows)) return;
        setComfyWorkflows(
          (data.workflows as ComfyWorkflowOption[]).filter((workflow) => workflow?.kind === 'image'),
        );
      })
      .catch(() => {});
    return () => controller.abort();
  }, [project.id]);

  useEffect(() => {
    if (providerId === 'comfyui' && !comfyWorkflowId && comfyWorkflows[0]) {
      setComfyWorkflowId(comfyWorkflows[0].id);
    }
  }, [comfyWorkflowId, comfyWorkflows, providerId]);

  const activeProvider = useMemo(
    () => providers.find((p) => p.id === providerId),
    [providers, providerId],
  );

  const providerUnavailable = activeProvider?.availability?.status !== 'ready';

  const selectedComfyWorkflow = useMemo(
    () => comfyWorkflows.find((workflow) => workflow.id === comfyWorkflowId),
    [comfyWorkflowId, comfyWorkflows],
  );

  const imageReferenceOptions = useMemo(
    () =>
      asset.variants
        .filter(
          (variant) =>
            variant.media?.mediaUrl && /\.(png|jpe?g|webp)$/i.test(variant.media.mediaUrl),
        )
        .map((variant) => ({ id: variant.id, label: variant.label })),
    [asset.variants],
  );

  const isDirty = useMemo(
    () =>
      isAssetStudioFormDirty(
        {
          name,
          category,
          coreDescription,
          negativeGuards,
          varLabel,
          varAngle,
          varDelta,
          additionalPrompt,
          providerId,
          modelId,
          comfyWorkflowId,
          comfyReferenceVariantId,
          aspectRatio,
        },
        baseline,
      ),
    [
      name,
      category,
      coreDescription,
      negativeGuards,
      varLabel,
      varAngle,
      varDelta,
      additionalPrompt,
      providerId,
      modelId,
      comfyWorkflowId,
      comfyReferenceVariantId,
      aspectRatio,
      baseline,
    ],
  );

  const handleReset = () => {
    applyFormState(baseline);
  };

  const saveAll = async (): Promise<FilmProject | undefined> => {
    setSaving(true);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: projectRevision(project.id), // The voice may have been saved just before.
          coreDescription,
          negativeGuards,
          ...(selectedVariant
            ? {
                variantPatch: {
                  id: selectedVariant.id,
                  label: varLabel.trim() || baseline.varLabel,
                  angle: varAngle,
                  promptDelta: varDelta,
                  generation: {
                    ...assetGenerationSelection(providerId, modelId, comfyWorkflowId),
                    referenceVariantId:
                      providerId === 'comfyui' ? comfyReferenceVariantId || null : null,
                    aspectRatio,
                    additionalPrompt,
                  },
                },
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to save asset');
      const savedProject = data.project as FilmProject | undefined;
      const savedAsset = (data.asset as ProjectAsset | undefined) ?? savedProject?.assets?.[asset.id];
      const savedVariant =
        savedAsset?.variants.find((v) => v.id === selectedVariant?.id) ?? savedAsset?.variants[0];
      if (savedAsset) {
        applyFormState(buildAssetStudioBaseline(savedAsset, savedVariant));
      }
      if (savedProject) onUpdateProject(savedProject);
      toast.success('Saved asset');
      return savedProject;
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to save asset');
      return undefined;
    } finally {
      setSaving(false);
    }
  };

  const leave = useRef(async () => true);
  leave.current = async () => {
    if (saveVoice.current && !(await saveVoice.current())) return false;
    return !isDirty || Boolean(await saveAll());
  };
  useEffect(() => {
    guard.current = () => leave.current();
    return () => { guard.current = null; };
  }, [guard]);

  const handleDraftVisuals = async () => {
    const brief = coreDescription.trim() || name.trim();
    if (!brief) return;
    setDrafting(true);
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
      }
    } catch (err: any) {
      toast.error(err?.message ?? 'AI draft failed');
    } finally {
      setDrafting(false);
    }
  };

  const handleAddVariant = async (sourceVariantId?: string) => {
    try {
      const source = sourceVariantId
        ? asset.variants.find((v) => v.id === sourceVariantId)
        : undefined;
      const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}/variants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: project.revision ?? 0,
          label: source ? `${source.label} Copy` : `Look ${asset.variants.length + 1}`,
          ...(sourceVariantId ? { sourceVariantId } : {}),
        }),
      });
      const data = await res.json();
      if (data.project) onUpdateProject(data.project);
      if (data.variant?.id) setSelectedVariantId(data.variant.id);
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to add variant');
    }
  };

  const handleSetDefaultVariant = async (variantId: string) => {
    try {
      const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: project.revision ?? 0,
          defaultVariantId: variantId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to set default');
      if (data.project) onUpdateProject(data.project);
      toast.success('Updated default variant');
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to set default');
    }
  };

  const handleDeleteVariant = async (variantId: string) => {
    try {
      const res = await apiFetch(
        `/api/projects/${project.id}/assets/${asset.id}/variants/${variantId}`,
        { method: 'DELETE' },
      );
      const data = await res.json();
      if (data.project) onUpdateProject(data.project);
      if (selectedVariantId === variantId) {
        const remaining = asset.variants.filter((v) => v.id !== variantId);
        if (remaining[0]) setSelectedVariantId(remaining[0].id);
      }
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to delete variant');
    }
  };

  const generateBlockedReason = useMemo(() => {
    if (!selectedVariant) return 'Select a variant to generate.';
    if (providerUnavailable) {
      return activeProvider?.availability?.reason ?? 'Selected image provider is unavailable.';
    }
    if (providerId === 'comfyui') {
      if (!comfyWorkflowId) return 'Choose a ComfyUI image workflow first.';
      if (selectedComfyWorkflow?.reference && !comfyReferenceVariantId) {
        return 'Choose a reference image for this workflow.';
      }
    }
    if (isDirty) return 'Save changes before generating.';
    return null;
  }, [
    selectedVariant,
    providerUnavailable,
    activeProvider,
    providerId,
    comfyWorkflowId,
    selectedComfyWorkflow,
    comfyReferenceVariantId,
    isDirty,
  ]);

  const handleGenerate = async (mode: 'generate' | 'refine') => {
    if (generateBlockedReason) {
      setStartError(generateBlockedReason);
      toast.warning(generateBlockedReason);
      return;
    }
    if (!selectedVariant) return;
    setStartError(null);
    const rev = project.revision ?? 0;
    try {
      const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}/generations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: rev,
          requestId: `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          variantId: selectedVariant.id,
          ...assetGenerationSelection(providerId, modelId, comfyWorkflowId),
          ...(providerId === 'comfyui' && comfyReferenceVariantId
            ? { referenceVariantId: comfyReferenceVariantId }
            : {}),
          aspectRatio,
          additionalPrompt,
          mode,
          outputTarget: variantCount > 1 ? 'variant' : 'replace',
          count: variantCount,
          ...(mode === 'refine' ? { refinementInstruction: refineText } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Generation failed');
      if (data?.job?.id) {
        generation.follow(data.job.id);
      }
      if (mode === 'refine') setRefineText('');
    } catch (err: any) {
      setStartError(err?.message ?? 'Generation failed');
    }
  };

  const handleCopyPlatformPrompt = () => {
    const angleLabel = ANGLES.find((a) => a.id === varAngle)?.label ?? varAngle;
    const parts = [
      `${name} (${category})`,
      coreDescription.trim(),
      `Framing: ${angleLabel}, Aspect Ratio: ${aspectRatio}`,
      varDelta.trim() ? `Look delta: ${varDelta.trim()}` : '',
      additionalPrompt.trim(),
      negativeGuards.trim() ? `Avoid: ${negativeGuards.trim()}` : '',
    ].filter(Boolean);
    void navigator.clipboard.writeText(parts.join('\n'));
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 1800);
  };

  const handleImport = async (file: File) => {
    if (!selectedVariant) return;
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
    const res = await apiFetch(
      `/api/projects/${project.id}/assets/${asset.id}/variants/${selectedVariant.id}/import`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64 }),
      },
    );
    const data = await res.json();
    if (data.project) onUpdateProject(data.project);
  };

  const previewUrl = selectedVariant?.media?.mediaUrl
    ? mediaUrl(project.id, selectedVariant.media.mediaUrl)
    : undefined;
  const angleLabel = ANGLES.find((a) => a.id === varAngle)?.label ?? varAngle;
  const ratioOptions = activeProvider?.capabilities.aspectRatios ?? [
    '1:1',
    '3:4',
    '4:3',
    '16:9',
    '9:16',
  ];
  const modelOptions = activeProvider?.models ?? [{ id: 'default', label: 'Default' }];
  const activeModelLabel =
    modelOptions.find((m) => m.id === (modelId || activeProvider?.defaultModelId))?.label ??
    (modelId || 'Default');

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Shared Header (Variant A + 3-C Center Tabs + 4-A Type Switcher) */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-2.5 border-b border-subtle bg-card/40">
        <div className="flex items-center gap-1.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-card shrink-0"
              aria-label="Back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <h2 className="max-w-[260px] truncate text-sm font-semibold">{asset.name}</h2>
        </div>

        {/* 3-C Header-Integrated Center Tabs */}
        <div className="inline-flex items-center rounded-lg border border-subtle bg-card/70 p-0.5 shrink-0">
          <button
            type="button"
            onClick={async () => {
              if (!saveVoice.current || (await saveVoice.current())) setActiveTab('visuals');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              activeTab === 'visuals'
                ? 'bg-text-primary text-surface font-semibold shadow-sm'
                : 'text-text-muted hover:text-text-primary'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Visuals</span>
            <span className="text-xs opacity-75">{asset.variants.length}</span>
          </button>

          {category === 'character' && (
            <button
              type="button"
              onClick={() => setActiveTab('voice')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                activeTab === 'voice'
                  ? 'bg-text-primary text-surface font-semibold shadow-sm'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              <AudioLines className="w-3.5 h-3.5" />
              <span>Voice</span>
              <span className="text-xs opacity-75">
                {asset.voiceVariants?.length ?? (asset.voiceProfile ? 1 : 0)}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-card"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-hidden p-4 flex flex-col">
        {activeTab === 'visuals' && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 flex-1 min-h-0">
            {/* Left Stage: Flexible Preview + Refine + Variants Strip */}
            <div className="md:col-span-6 flex flex-col gap-2.5 min-h-0 h-full">
              <div
                className="relative flex-1 min-h-[140px] w-full rounded-xl border border-subtle bg-card overflow-hidden flex items-center justify-center select-none"
                onWheel={(e) => {
                  if (!previewUrl) return;
                  e.preventDefault();
                  const delta = e.deltaY < 0 ? 0.25 : -0.25;
                  setPreviewZoom((z) => {
                    const next = Math.min(4, Math.max(1, Number((z + delta).toFixed(2))));
                    if (next <= 1) setPreviewPan({ x: 0, y: 0 });
                    return next;
                  });
                }}
                onMouseDown={(e) => {
                  if (!previewUrl || previewZoom <= 1) return;
                  setPanDrag({
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: previewPan.x,
                    origY: previewPan.y,
                  });
                }}
                onMouseMove={(e) => {
                  if (!panDrag) return;
                  setPreviewPan({
                    x: panDrag.origX + (e.clientX - panDrag.startX),
                    y: panDrag.origY + (e.clientY - panDrag.startY),
                  });
                }}
                onMouseUp={() => {
                  setPanDrag(null);
                }}
                onMouseLeave={() => {
                  setPanDrag(null);
                }}
              >
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt={selectedVariant?.label ?? asset.name}
                    draggable={false}
                    style={{ transform: `translate(${previewPan.x}px, ${previewPan.y}px) scale(${previewZoom})` }}
                    className={`w-full h-full object-contain transition-transform duration-100 ${previewZoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
                  />
                ) : (
                  <div className="text-center space-y-1.5 p-4 text-text-muted">
                    <ImageIcon className="w-7 h-7 mx-auto opacity-40" />
                    <p className="text-xs">No image rendered for this look yet.</p>
                  </div>
                )}

                {asset.variants.length > 1 && selectedVariant && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous variant"
                      title="Previous variant"
                      onClick={() => {
                        const idx = asset.variants.findIndex((v) => v.id === selectedVariant.id);
                        const prevIdx = (idx - 1 + asset.variants.length) % asset.variants.length;
                        setSelectedVariantId(asset.variants[prevIdx].id);
                      }}
                      className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full border border-subtle bg-surface/90 text-text-primary hover:border-text-primary transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next variant"
                      title="Next variant"
                      onClick={() => {
                        const idx = asset.variants.findIndex((v) => v.id === selectedVariant.id);
                        const nextIdx = (idx + 1) % asset.variants.length;
                        setSelectedVariantId(asset.variants[nextIdx].id);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full border border-subtle bg-surface/90 text-text-primary hover:border-text-primary transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}

                {previewUrl && (
                  <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded-lg border border-subtle bg-surface/90 px-1.5 py-0.5 text-xs text-text-secondary">
                    <button
                      type="button"
                      aria-label="Zoom out"
                      title="Zoom out"
                      onClick={() => {
                        setPreviewZoom((z) => {
                          const next = Math.max(1, Number((z - 0.25).toFixed(2)));
                          if (next <= 1) setPreviewPan({ x: 0, y: 0 });
                          return next;
                        });
                      }}
                      className="p-0.5 hover:text-text-primary disabled:opacity-40"
                      disabled={previewZoom <= 1}
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono min-w-[34px] text-center">{Math.round(previewZoom * 100)}%</span>
                    <button
                      type="button"
                      aria-label="Zoom in"
                      title="Zoom in"
                      onClick={() => setPreviewZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
                      className="p-0.5 hover:text-text-primary disabled:opacity-40"
                      disabled={previewZoom >= 4}
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    {previewZoom > 1 && (
                      <button
                        type="button"
                        aria-label="Reset zoom"
                        title="Reset zoom"
                        onClick={() => {
                          setPreviewZoom(1);
                          setPreviewPan({ x: 0, y: 0 });
                        }}
                        className="p-0.5 hover:text-text-primary"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}

                {selectedVariant?.media?.width && selectedVariant?.media?.height && (
                  <span className="absolute bottom-2 right-2 rounded border border-subtle bg-surface/90 px-1.5 py-0.5 text-xs font-mono text-text-muted">
                    {selectedVariant.media.width}×{selectedVariant.media.height}
                  </span>
                )}
              </div>

              {previewUrl && (
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    value={refineText}
                    onChange={(e) => setRefineText(e.target.value)}
                    placeholder="Refine look (e.g., softer rim light, wet jacket)..."
                    className="flex-1 rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs focus:outline-none focus:border-text-primary"
                  />
                  <button
                    type="button"
                    disabled={
                      generating ||
                      Boolean(generateBlockedReason) ||
                      !refineText.trim() ||
                      activeProvider?.capabilities.imageToImage === false
                    }
                    title={
                      generateBlockedReason ??
                      (activeProvider?.capabilities.imageToImage === false
                        ? 'Selected provider does not support image-to-image refine.'
                        : !refineText.trim()
                          ? 'Enter a refinement instruction.'
                          : 'Refine look')
                    }
                    onClick={() => void handleGenerate('refine')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-card hover:border-text-primary px-3 py-1.5 text-xs font-medium disabled:opacity-40"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    Refine
                  </button>
                </div>
              )}

              <div className="space-y-1.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-text-muted">
                    Variants & Looks
                  </span>
                  {selectedVariant && selectedVariant.id !== asset.defaultVariantId && (
                    <button
                      type="button"
                      onClick={() => void handleSetDefaultVariant(selectedVariant.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-subtle bg-card px-2 py-0.5 text-xs font-medium text-amber-300 hover:border-amber-300/60 transition"
                    >
                      <Star className="w-3 h-3" />
                      Use as default
                    </button>
                  )}
                </div>

                <div className="flex gap-2 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => void handleAddVariant()}
                    className="shrink-0 w-20 rounded-lg border border-dashed border-subtle hover:border-text-primary bg-card/40 hover:bg-card p-1.5 flex flex-col items-center justify-center gap-1 text-xs font-medium text-text-muted hover:text-text-primary transition"
                  >
                    <Plus className="w-4 h-4" />
                    <span>New Look</span>
                  </button>

                  {asset.variants.map((v) => {
                    const isSelected = v.id === selectedVariant?.id;
                    const isDefault = v.id === asset.defaultVariantId;
                    return (
                      <div
                        key={v.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedVariantId(v.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedVariantId(v.id);
                          }
                        }}
                        className={`group relative shrink-0 w-20 rounded-lg border p-1 cursor-pointer transition ${
                          isSelected
                            ? 'border-text-primary bg-card shadow-sm'
                            : 'border-subtle bg-card/40 hover:border-text-muted'
                        }`}
                      >
                        <div className="relative h-12 rounded bg-surface overflow-hidden mb-1">
                          {v.media?.mediaUrl ? (
                            <img
                              src={mediaUrl(project.id, v.media.mediaUrl)}
                              alt={v.label}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs text-text-muted">
                              Empty
                            </div>
                          )}
                          <div className="absolute top-0.5 right-0.5 flex gap-0.5 opacity-0 group-hover:opacity-100 transition">
                            {!isDefault && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleSetDefaultVariant(v.id);
                                }}
                                title="Use as default"
                                className="p-0.5 rounded bg-zinc-950/85 border border-white/25 text-amber-300 hover:bg-zinc-900 shadow-sm"
                              >
                                <Star className="w-2.5 h-2.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleAddVariant(v.id);
                              }}
                              title="Duplicate Look"
                              className="p-0.5 rounded bg-zinc-950/85 border border-white/25 text-white hover:bg-zinc-900 shadow-sm"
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
                                title="Delete Look"
                                className="p-0.5 rounded bg-zinc-950/85 border border-white/25 text-rose-400 hover:bg-zinc-900 shadow-sm"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-1 text-xs">
                          <span className="truncate font-medium">{v.label}</span>
                          {isDefault && <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400 shrink-0" />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right Pane: Unified Visuals & Identity Form */}
            <div className="md:col-span-6 flex flex-col gap-2.5 min-h-0 overflow-y-auto">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-text-muted">
                    Core Description (shared across variants)
                  </label>
                  <button
                    type="button"
                    disabled={drafting}
                    onClick={() => void handleDraftVisuals()}
                    className="inline-flex items-center gap-1 text-xs text-text-primary hover:underline disabled:opacity-50"
                  >
                    <Wand2 className={`w-3 h-3 ${drafting ? 'animate-pulse' : ''}`} />
                    AI refine
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={coreDescription}
                  onChange={(e) => setCoreDescription(e.target.value)}
                  placeholder="Describe appearance, wardrobe, and materials..."
                  className="block w-full rounded-lg border border-subtle bg-card p-2 text-xs text-text-primary focus:outline-none focus:border-text-primary"
                />
              </div>

              <div>
                <label htmlFor="asset-variant-name" className="block text-xs text-text-muted mb-1">
                  Variant Name
                </label>
                <input
                  id="asset-variant-name"
                  type="text"
                  value={varLabel}
                  onChange={(e) => setVarLabel(e.target.value)}
                  placeholder="e.g. Default, Raincoat, Night…"
                  className="block w-full rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-text-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-text-muted mb-1">Angle / Framing</label>
                  <DropdownMenu
                    open={openMenu === 'angle'}
                    onOpenChange={(o) => setOpenMenu(o ? 'angle' : null)}
                  >
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs text-text-primary hover:border-text-muted"
                      >
                        <span className="truncate">{angleLabel}</span>
                        <ChevronDown className="w-3 h-3 text-text-muted shrink-0" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="z-[120] min-w-[150px]">
                      <DropdownMenuRadioGroup
                        value={varAngle}
                        onValueChange={(val) => {
                          setVarAngle(val as AssetAngle);
                          setOpenMenu(null);
                        }}
                      >
                        {ANGLES.map((a) => (
                          <DropdownMenuRadioItem key={a.id} value={a.id} className="text-xs py-1.5">
                            {a.label}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <div>
                  <label className="block text-xs text-text-muted mb-1">Aspect Ratio</label>
                  <DropdownMenu
                    open={openMenu === 'ratio'}
                    onOpenChange={(o) => setOpenMenu(o ? 'ratio' : null)}
                  >
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs text-text-primary hover:border-text-muted"
                      >
                        <span className="font-mono">{aspectRatio}</span>
                        <ChevronDown className="w-3 h-3 text-text-muted shrink-0" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="z-[120] min-w-[110px]">
                      <DropdownMenuRadioGroup
                        value={aspectRatio}
                        onValueChange={(val) => {
                          setAspectRatio(val);
                          setOpenMenu(null);
                        }}
                      >
                        {ratioOptions.map((r) => (
                          <DropdownMenuRadioItem key={r} value={r} className="text-xs py-1.5 font-mono">
                            {r}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              <div>
                <label className="block text-xs text-text-muted mb-1">
                  Variant Description / Delta (Outfit / Lighting / Mood)
                </label>
                <textarea
                  rows={2}
                  value={varDelta}
                  onChange={(e) => setVarDelta(e.target.value)}
                  placeholder="e.g. wet olive trench coat, neon rim light..."
                  className="block w-full resize-none rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-text-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-text-muted mb-1">Negative guards</label>
                  <textarea
                    rows={2}
                    value={negativeGuards}
                    onChange={(e) => setNegativeGuards(e.target.value)}
                    placeholder="Things to avoid..."
                    className="block w-full resize-none rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-text-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-muted mb-1">
                    Additional Prompt
                  </label>
                  <textarea
                    rows={2}
                    value={additionalPrompt}
                    onChange={(e) => setAdditionalPrompt(e.target.value)}
                    placeholder="Extra lens or detail cues..."
                    className="block w-full resize-none rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-text-primary"
                  />
                </div>
              </div>

              {providerId === 'comfyui' && (
                <div className="space-y-1">
                  <label className="block text-xs text-text-muted">
                    ComfyUI Image Workflow
                  </label>
                  {comfyWorkflows.length > 0 ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          disabled={generating}
                          title="Select ComfyUI image workflow"
                          className="flex w-full items-center justify-between gap-1.5 rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs text-text-primary hover:border-text-muted disabled:opacity-50 transition"
                        >
                          <span className="truncate">
                            {comfyWorkflows.find((workflow) => workflow.id === comfyWorkflowId)?.name ??
                              'Choose a workflow'}
                          </span>
                          <ChevronDown className="w-3 h-3 shrink-0 text-text-muted" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="z-[120] min-w-[220px]">
                        <DropdownMenuRadioGroup
                          value={comfyWorkflowId}
                          onValueChange={(value) => setComfyWorkflowId(value)}
                        >
                          {comfyWorkflows.map((workflow) => (
                            <DropdownMenuRadioItem
                              key={workflow.id}
                              value={workflow.id}
                              className="text-xs py-1.5"
                            >
                              {workflow.name}
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <p className="rounded-lg border border-dashed border-subtle bg-card/50 px-2.5 py-2 text-xs text-text-muted">
                      No image workflow yet. Import one in Settings → AI Providers.
                    </p>
                  )}

                  {selectedComfyWorkflow?.reference && (
                    <div className="space-y-1 pt-1">
                      <label className="block text-xs text-text-muted">
                        Reference Image (required by workflow)
                      </label>
                      {imageReferenceOptions.length > 0 ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              disabled={generating}
                              className="flex w-full items-center justify-between gap-1.5 rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs text-text-primary hover:border-text-muted disabled:opacity-50 transition"
                            >
                              <span className="truncate">
                                {imageReferenceOptions.find(
                                  (option) => option.id === comfyReferenceVariantId,
                                )?.label ?? 'Choose a reference image'}
                              </span>
                              <ChevronDown className="w-3 h-3 shrink-0 text-text-muted" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start" className="z-[120] max-h-64 min-w-[240px] overflow-y-auto">
                            <DropdownMenuRadioGroup
                              value={comfyReferenceVariantId}
                              onValueChange={(value) => setComfyReferenceVariantId(value)}
                            >
                              {imageReferenceOptions.map((option) => (
                                <DropdownMenuRadioItem
                                  key={option.id}
                                  value={option.id}
                                  className="text-xs py-1.5"
                                >
                                  {option.label}
                                </DropdownMenuRadioItem>
                              ))}
                            </DropdownMenuRadioGroup>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (
                        <p className="rounded-lg border border-dashed border-subtle bg-card/50 px-2.5 py-2 text-xs text-text-muted">
                          Generate or import an image asset first.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2">
                <DropdownMenu
                  open={openMenu === 'provider'}
                  onOpenChange={(o) => setOpenMenu(o ? 'provider' : null)}
                >
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={generating}
                      title="Select AI model"
                      className="flex-1 min-w-0 flex items-center justify-between gap-1.5 rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs text-text-primary hover:border-text-muted disabled:opacity-50 transition"
                    >
                      <span className="truncate">
                        {providerId === 'external'
                          ? 'Copy Prompt (External)'
                          : modelOptions.length <= 1
                            ? (activeProvider?.label ?? providerId)
                            : activeModelLabel}
                      </span>
                      <ChevronDown className="w-3 h-3 text-text-muted shrink-0" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="z-[120] min-w-[200px] max-h-64 overflow-y-auto">
                    <DropdownMenuRadioGroup
                      value={`${providerId}::${modelId}`}
                      onValueChange={(val) => {
                        const [nextProv, nextMod] = val.split('::');
                        setProviderId(nextProv);
                        setModelId(nextMod);
                        if (nextProv !== providerId) setComfyWorkflowId('');
                        setOpenMenu(null);
                      }}
                    >
                      {providers.flatMap((p) => {
                        const unavailable = p.availability?.status !== 'ready';
                        const mods = [
                          { id: '', label: p.models.find((model) => model.id === p.defaultModelId)?.label ?? p.label },
                          ...p.models.filter((model) => model.id !== 'default' && (p.id !== 'external' || model.id !== p.defaultModelId)),
                        ];
                        return mods.map((m) => (
                          <DropdownMenuRadioItem
                            key={`${p.id}::${m.id}`}
                            value={`${p.id}::${m.id}`}
                            disabled={unavailable}
                            className="text-xs py-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 w-full">
                              <span className="truncate">
                                {p.id === 'external' ? 'Copy Prompt (External)' : m.id ? m.label : `Default · ${m.label}`}
                              </span>
                              <span className="text-xs text-text-muted shrink-0">
                                {p.label}
                              </span>
                            </div>
                            {unavailable && <span className="text-xs text-text-muted">{p.availability?.reason || 'Unavailable'}</span>}
                          </DropdownMenuRadioItem>
                        ));
                      })}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>

                {providerId !== 'external' && (
                  <DropdownMenu
                    open={openMenu === 'count'}
                    onOpenChange={(o) => setOpenMenu(o ? 'count' : null)}
                  >
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        disabled={generating}
                        title="Number of variations"
                        className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-xs font-medium text-text-primary hover:border-text-muted disabled:opacity-50 transition"
                      >
                        <span>{variantCount}x</span>
                        <ChevronDown className="w-3 h-3 text-text-muted" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="z-[120] min-w-[80px]">
                      <DropdownMenuRadioGroup
                        value={String(variantCount)}
                        onValueChange={(val) => {
                          setVariantCount(Number(val));
                          setOpenMenu(null);
                        }}
                      >
                        {[1, 2, 3, 4].map((n) => (
                          <DropdownMenuRadioItem
                            key={n}
                            value={String(n)}
                            className="text-xs py-1.5"
                          >
                            {n === 1 ? '1x' : `${n}x`}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                {providerId === 'external' ? (
                  <button
                    type="button"
                    onClick={handleCopyPlatformPrompt}
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-text-primary text-surface px-4 py-1.5 text-xs font-semibold hover:opacity-90 transition"
                  >
                    {copiedPrompt ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedPrompt ? 'Copied!' : 'Copy Prompt'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleGenerate('generate')}
                    disabled={generating || Boolean(generateBlockedReason)}
                    title={
                      generateBlockedReason ??
                      (generating ? 'Generating…' : 'Generate image')
                    }
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-text-primary text-surface px-4 py-1.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
                    {generating ? 'Generating…' : 'Generate'}
                  </button>
                )}
              </div>

              {providerId !== 'external' && generateBlockedReason && !generating && (
                <p role="status" className="text-xs text-amber-400">
                  {generateBlockedReason}
                </p>
              )}
              {jobError && <p role="alert" className="text-xs text-destructive">{jobError}</p>}

              <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-subtle bg-card/50 hover:border-text-muted hover:bg-card py-1.5 text-xs text-text-muted hover:text-text-primary cursor-pointer transition">
                <Upload className="w-3.5 h-3.5" /> Import image for this look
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
          </div>
        )}

        {activeTab === 'voice' && category === 'character' && (
          <div className="flex-1 min-h-0 h-full">
            <CharacterVoiceSection
              projectId={project.id}
              projectRev={project.revision}
              asset={asset}
              guard={saveVoice}
              onSave={(patch) => actions.patchAsset(asset.id, patch)}
              onUpdateProject={onUpdateProject}
            />
          </div>
        )}
      </div>

      {/* The voice tab saves with its own buttons. */}
      <div className={`${activeTab === 'voice' ? 'hidden' : 'flex'} shrink-0 items-center justify-end gap-2 px-4 py-2.5 border-t border-subtle bg-card/40`}>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-text-primary hover:border-text-primary disabled:opacity-40 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>

          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={() => void saveAll()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-text-primary text-surface px-4 py-1.5 text-xs font-semibold hover:opacity-90 disabled:opacity-40 transition"
          >
            <Check className="w-3.5 h-3.5" />
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
    </div>
  );
};
