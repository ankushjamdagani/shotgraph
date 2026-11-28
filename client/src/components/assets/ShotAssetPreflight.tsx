import React, { useMemo, useState } from 'react';
import { Eye, EyeOff, Plus, Sparkles, Wand2 } from 'lucide-react';
import { apiFetch } from '../../services/api';
import type { FilmProject, VersionNode } from '../../types';
import { resolveClientNodeAssets } from '../../utils/resolveClientAssets';
import { mediaUrl } from '../timeline/productionAssembly';

interface ShotAssetPreflightProps {
  project: FilmProject;
  node: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onOpenAsset?: (assetId: string) => void;
}

export const ShotAssetPreflight: React.FC<ShotAssetPreflightProps> = ({
  project,
  node,
  onUpdateProject,
  onOpenAsset,
}) => {
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);

  const { active, muted } = useMemo(
    () => resolveClientNodeAssets(project, node.id, { includeExcluded: true }),
    [project, node.id],
  );

  const allLibraryAssets = useMemo(() => Object.values(project.assets ?? {}), [project.assets]);
  const activeIds = useMemo(() => new Set(active.map((a) => a.asset.id)), [active]);

  const saveBindings = async (patch: {
    assetBindings?: Array<{ assetId: string; variantId?: string }>;
    excludedAssetIds?: string[];
  }) => {
    const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/asset-bindings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        revision: project.revision ?? 0,
        ...patch,
      }),
    });
    const data = await res.json();
    if (data.project) onUpdateProject(data.project);
  };

  const handleToggleMute = (assetId: string) => {
    const current = new Set(node.excludedAssetIds ?? []);
    if (current.has(assetId)) current.delete(assetId);
    else current.add(assetId);
    void saveBindings({ excludedAssetIds: Array.from(current) });
  };

  const handleSolo = (keepAssetId: string) => {
    const allIds = [...active, ...muted].map((e) => e.asset.id);
    const nextExcluded = allIds.filter((id) => id !== keepAssetId);
    void saveBindings({ excludedAssetIds: nextExcluded });
  };

  const handleSelectVariant = (assetId: string, variantId: string) => {
    const existing = [...(node.assetBindings ?? [])];
    const idx = existing.findIndex((b) => b.assetId === assetId);
    if (idx >= 0) existing[idx] = { assetId, variantId };
    else existing.push({ assetId, variantId });
    void saveBindings({ assetBindings: existing });
  };

  const handleAddDirectAsset = (assetId: string) => {
    const existing = [...(node.assetBindings ?? [])];
    if (!existing.some((b) => b.assetId === assetId)) {
      existing.push({ assetId });
    }
    const excluded = (node.excludedAssetIds ?? []).filter((id) => id !== assetId);
    void saveBindings({ assetBindings: existing, excludedAssetIds: excluded });
    setShowAddPicker(false);
  };

  const handleMatchFromPrompt = () => {
    const text = (node.prompt || node.title || '').toLowerCase();
    const allEntries = [...active, ...muted];
    const matched = allEntries.filter(({ asset }) => text.includes(asset.name.toLowerCase()));
    if (matched.length === 0) return;
    const matchedSet = new Set(matched.map((m) => m.asset.id));
    const nextExcluded = allEntries.map((e) => e.asset.id).filter((id) => !matchedSet.has(id));
    void saveBindings({ excludedAssetIds: nextExcluded });
  };

  const referenceImages = active.filter((e) => Boolean(e.variant.media?.mediaUrl));

  return (
    <div className="rounded-xl border border-purple-500/25 bg-purple-950/15 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-purple-400" />
          <span className="text-xs font-semibold text-purple-100">
            Included in Generation ({active.length})
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {active.length + muted.length > 1 && (
            <button
              type="button"
              onClick={handleMatchFromPrompt}
              title="Mute assets not mentioned in this Shot's prompt"
              className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] text-zinc-300 flex items-center gap-1"
            >
              <Wand2 className="w-3 h-3 text-purple-300" /> Match Prompt
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddPicker((v) => !v)}
            className="px-2 py-0.5 rounded bg-purple-600/80 hover:bg-purple-500 text-[10px] font-medium text-white flex items-center gap-1"
          >
            <Plus className="w-3 h-3" /> Add
          </button>
        </div>
      </div>

      {showAddPicker && (
        <div className="rounded-lg border border-white/10 bg-black/50 p-2 space-y-1 max-h-36 overflow-y-auto">
          {allLibraryAssets.filter((a) => !activeIds.has(a.id)).length === 0 ? (
            <p className="text-[11px] text-zinc-500">All library assets are already active in this Shot.</p>
          ) : (
            allLibraryAssets
              .filter((a) => !activeIds.has(a.id))
              .map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => handleAddDirectAsset(a.id)}
                  className="w-full flex items-center justify-between px-2 py-1 rounded hover:bg-white/10 text-left text-xs"
                >
                  <span>{a.name}</span>
                  <span className="text-[10px] text-zinc-400 capitalize">{a.category}</span>
                </button>
              ))
          )}
        </div>
      )}

      {active.length === 0 && muted.length === 0 ? (
        <p className="text-[11px] text-zinc-400">
          No assets bound to this Shot or its Scene yet. Add from the Asset Library or click Add above.
        </p>
      ) : (
        <div className="space-y-1.5">
          {active.map(({ asset, variant, source }) => (
            <div
              key={asset.id}
              className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-black/35 border border-white/10"
            >
              <button
                type="button"
                onClick={() => onOpenAsset?.(asset.id)}
                className="flex items-center gap-2 min-w-0 text-left"
              >
                {variant.media?.mediaUrl ? (
                  <img
                    src={mediaUrl(project.id, variant.media.mediaUrl)}
                    alt={asset.name}
                    className="w-7 h-7 rounded object-cover border border-white/10 shrink-0"
                  />
                ) : (
                  <div className="w-7 h-7 rounded bg-white/5 border border-white/10 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-100 truncate">{asset.name}</div>
                  <div className="text-[10px] text-zinc-400 capitalize">
                    {asset.category} · {source}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                {asset.variants.length > 1 && (
                  <select
                    value={variant.id}
                    onChange={(e) => handleSelectVariant(asset.id, e.target.value)}
                    className="rounded bg-black/60 border border-white/10 px-1.5 py-0.5 text-[10px] text-purple-200 max-w-[110px]"
                  >
                    {asset.variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => handleSolo(asset.id)}
                  title="Solo this asset"
                  className="px-1.5 py-0.5 rounded text-[10px] text-zinc-400 hover:text-white hover:bg-white/10"
                >
                  Solo
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleMute(asset.id)}
                  title="Mute for this Shot"
                  className="p-1 rounded text-zinc-400 hover:text-amber-300 hover:bg-white/10"
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}

          {muted.map(({ asset, variant }) => (
            <div
              key={asset.id}
              className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-black/20 border border-white/5 opacity-60"
            >
              <span className="text-[11px] text-zinc-400 truncate">
                {asset.name} ({variant.label}) — muted
              </span>
              <button
                type="button"
                onClick={() => handleToggleMute(asset.id)}
                title="Unmute for this Shot"
                className="p-1 rounded text-zinc-400 hover:text-emerald-300"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {referenceImages.length > 0 && (
        <div className="pt-1 border-t border-white/10 flex items-center justify-between text-[11px] text-zinc-300">
          <span>{referenceImages.length} reference image{referenceImages.length === 1 ? '' : 's'} attached</span>
          <button
            type="button"
            onClick={() => setShowPromptPreview((v) => !v)}
            className="text-purple-300 hover:underline text-[10px]"
          >
            {showPromptPreview ? 'Hide Prompt Preview' : 'Preview Asset Prompt'}
          </button>
        </div>
      )}

      {showPromptPreview && active.length > 0 && (
        <div className="rounded bg-black/50 border border-white/10 p-2 text-[10px] font-mono text-zinc-300 space-y-1 max-h-28 overflow-y-auto">
          {active.map(({ asset, variant }) => (
            <div key={asset.id}>
              <strong className="text-purple-300">{asset.name}</strong> ({variant.label}):{' '}
              {[asset.coreDescription, variant.promptDelta].filter(Boolean).join(', ')}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
