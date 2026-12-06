import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FolderOpen,
  Link2,
  MapPin,
  Plus,
  Sparkles,
  Unlink,
  User,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import type { AssetCategory, FilmProject, VersionNode } from '../../types';
import { resolveClientNodeAssets, type ClientResolvedAsset } from '../../utils/resolveClientAssets';
import { mediaUrl } from '../timeline/productionAssembly';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

interface NodeAssetsTabProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onOpenAsset?: (assetId: string) => void;
}

const CATEGORY_ICON: Record<AssetCategory, React.FC<{ className?: string }>> = {
  character: User,
  prop: Box,
  environment: MapPin,
  product: Sparkles,
};

const BINDABLE_STAGES = new Set([
  'story',
  'script',
  'scene',
  'storyboard',
  'shot',
  'previs',
  'vfx',
  'footage',
  'motion_take',
]);

export const NodeAssetsTab: React.FC<NodeAssetsTabProps> = ({
  node,
  project,
  onUpdateProject,
  onOpenAsset,
}) => {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setRoleDrafts({});
  }, [node.id, node.artifacts?.characters]);

  const canDirectBind = BINDABLE_STAGES.has(node.stage);

  const resolved = useMemo(
    () => resolveClientNodeAssets(project, node.id),
    [project, node.id],
  );

  const directEntries = useMemo(
    () => resolved.active.filter((e) => e.source === 'direct'),
    [resolved.active],
  );

  const inheritedGroups = useMemo(() => {
    const groups = new Map<
      string,
      {
        viaNodeId: string;
        viaNode?: VersionNode;
        items: ClientResolvedAsset[];
      }
    >();

    for (const entry of resolved.active) {
      if (entry.source !== 'inherited') continue;
      const existing = groups.get(entry.viaNodeId) ?? {
        viaNodeId: entry.viaNodeId,
        viaNode: project.nodes[entry.viaNodeId],
        items: [],
      };
      existing.items.push(entry);
      groups.set(entry.viaNodeId, existing);
    }

    return Array.from(groups.values());
  }, [resolved.active, project.nodes]);

  const activeAssetIds = useMemo(
    () => new Set(resolved.active.map((e) => e.asset.id)),
    [resolved.active],
  );

  const linkableAssets = useMemo(
    () =>
      Object.values(project.assets ?? {})
        .filter((a) => !activeAssetIds.has(a.id))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [project.assets, activeAssetIds],
  );

  type SuggestedAssetItem = {
    name: string;
    category: AssetCategory;
    description?: string;
    reason?: string;
  };

  const libraryAssetByName = useMemo(() => {
    const map = new Map<string, (typeof linkableAssets)[number]>();
    for (const a of Object.values(project.assets ?? {})) {
      map.set(a.name.trim().toLowerCase(), a);
    }
    return map;
  }, [project.assets]);

  const suggestedAssets = useMemo(() => {
    const raw = Array.isArray(node.artifacts?.suggestedAssets)
      ? (node.artifacts.suggestedAssets as SuggestedAssetItem[])
      : [];
    const seen = new Set<string>();
    return raw
      .filter((item) => {
        const key = item?.name?.trim().toLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        const existing = libraryAssetByName.get(key);
        // Hide if already bound/inherited on this node
        if (existing && activeAssetIds.has(existing.id)) return false;
        return true;
      })
      .map((item) => ({
        item,
        existingAsset: libraryAssetByName.get(item.name.trim().toLowerCase()),
      }));
  }, [activeAssetIds, libraryAssetByName, node.artifacts?.suggestedAssets]);

  const handleCreateSuggestedAsset = async (item: SuggestedAssetItem) => {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/assets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: project.revision ?? 0,
          name: item.name,
          category: item.category,
          coreDescription: item.description ?? '',
          bindToNodeId: node.id,
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) {
        onUpdateProject(data.project);
        if (data.asset?.id) onOpenAsset?.(data.asset.id);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDismissSuggestedAsset = async (name: string) => {
    setBusy(true);
    try {
      const remaining = (
        Array.isArray(node.artifacts?.suggestedAssets) ? node.artifacts.suggestedAssets : []
      ).filter(
        (item: SuggestedAssetItem) =>
          item?.name?.trim().toLowerCase() !== name.trim().toLowerCase(),
      );
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artifacts: {
            ...node.artifacts,
            suggestedAssets: remaining,
          },
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) onUpdateProject(data.project);
    } finally {
      setBusy(false);
    }
  };

  const updateBindings = async (payload: {
    assetBindings?: Array<{ assetId: string; variantId?: string }>;
    excludedAssetIds?: string[];
  }) => {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/asset-bindings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: project.revision ?? 0,
          ...payload,
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) onUpdateProject(data.project);
    } finally {
      setBusy(false);
    }
  };

  const handleLinkAsset = async (assetId: string) => {
    const current = node.assetBindings ?? [];
    const nextExcluded = (node.excludedAssetIds ?? []).filter((id) => id !== assetId);
    const nextBindings = current.some((b) => b.assetId === assetId)
      ? current
      : [...current, { assetId }];
    await updateBindings({
      assetBindings: nextBindings,
      excludedAssetIds: nextExcluded,
    });
  };

  const handleCreateAndLink = async () => {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/assets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: project.revision ?? 0,
          name: 'New Asset',
          category: 'character',
          bindToNodeId: node.id,
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) {
        onUpdateProject(data.project);
        if (data.asset?.id) onOpenAsset?.(data.asset.id);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUnlinkAsset = async (assetId: string) => {
    const next = (node.assetBindings ?? []).filter((b) => b.assetId !== assetId);
    await updateBindings({ assetBindings: next });
  };

  const handleChangeVariant = async (assetId: string, variantId: string) => {
    const current = node.assetBindings ?? [];
    const exists = current.some((b) => b.assetId === assetId);
    const next = exists
      ? current.map((b) => (b.assetId === assetId ? { assetId, variantId } : b))
      : [...current, { assetId, variantId }];
    await updateBindings({ assetBindings: next });
  };

  const handleToggleMuteInherited = async (assetId: string, currentlyMuted: boolean) => {
    const current = node.excludedAssetIds ?? [];
    const next = currentlyMuted
      ? current.filter((id) => id !== assetId)
      : [...new Set([...current, assetId])];
    await updateBindings({ excludedAssetIds: next });
  };

  const getStoryCharacterRole = (assetId: string, assetName: string): string => {
    if (!Array.isArray(node.artifacts?.characters)) return '';
    const found = node.artifacts.characters.find(
      (c: { assetId?: string; name?: string; role?: string }) =>
        c.assetId === assetId || c.name?.trim().toLowerCase() === assetName.trim().toLowerCase(),
    );
    return found?.role ?? '';
  };

  const handleSaveStoryRole = async (assetId: string, assetName: string, rawRole: string) => {
    const trimmed = rawRole.trim();
    const existing = Array.isArray(node.artifacts?.characters)
      ? [...node.artifacts.characters]
      : [];
    const idx = existing.findIndex(
      (c: { assetId?: string; name?: string }) =>
        c.assetId === assetId || c.name?.trim().toLowerCase() === assetName.trim().toLowerCase(),
    );
    if (idx >= 0) {
      if ((existing[idx].role ?? '') === trimmed && existing[idx].assetId === assetId) return;
      existing[idx] = { ...existing[idx], name: assetName, role: trimmed, assetId };
    } else if (trimmed) {
      existing.push({ name: assetName, role: trimmed, assetId });
    } else {
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artifacts: {
            ...node.artifacts,
            characters: existing,
          },
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) onUpdateProject(data.project);
    } finally {
      setBusy(false);
    }
  };

  const renderAssetCard = (
    entry: ClientResolvedAsset,
    options: { isMuted?: boolean; isInherited?: boolean },
  ) => {
    const { asset, variant } = entry;
    const Icon = CATEGORY_ICON[asset.category] ?? Sparkles;
    const isMuted = Boolean(options.isMuted);

    return (
      <div
        key={`${entry.source}:${entry.viaNodeId}:${asset.id}`}
        className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition ${
          isMuted
            ? 'border-white/5 bg-black/20 opacity-55'
            : 'border-white/10 bg-black/30 hover:border-purple-500/30'
        }`}
      >
        <button
          type="button"
          onClick={() => onOpenAsset?.(asset.id)}
          title={onOpenAsset ? 'Open asset in panel' : undefined}
          className={`w-11 h-11 rounded-lg overflow-hidden border border-white/10 shrink-0 flex items-center justify-center bg-white/5 ${
            onOpenAsset ? 'hover:border-purple-400/60 cursor-pointer' : ''
          }`}
        >
          {variant.media?.mediaUrl ? (
            <img
              src={mediaUrl(project.id, variant.media.mediaUrl)}
              alt={asset.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <Icon className="w-4 h-4 text-zinc-400" />
          )}
        </button>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => onOpenAsset?.(asset.id)}
                className="text-xs font-semibold text-zinc-100 hover:text-purple-300 truncate text-left"
              >
                {asset.name}
              </button>
              <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-zinc-300 shrink-0">
                {asset.category}
              </span>
              {isMuted && (
                <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 shrink-0">
                  Excluded
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {!options.isInherited && canDirectBind ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUnlinkAsset(asset.id)}
                  title="Unlink asset"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/5 hover:bg-rose-500/20 text-[10px] text-zinc-400 hover:text-rose-300"
                >
                  <Unlink className="w-3 h-3" />
                  Unlink
                </button>
              ) : options.isInherited ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleMuteInherited(asset.id, isMuted)}
                  title={isMuted ? 'Restore inherited asset' : 'Exclude from this node'}
                  className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-zinc-100"
                >
                  {isMuted ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
              ) : null}
            </div>
          </div>

          {node.stage === 'story' && asset.category === 'character' ? (
            <input
              type="text"
              value={roleDrafts[asset.id] ?? getStoryCharacterRole(asset.id, asset.name)}
              onChange={(e) =>
                setRoleDrafts((prev) => ({ ...prev, [asset.id]: e.target.value }))
              }
              onBlur={(e) => void handleSaveStoryRole(asset.id, asset.name, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              placeholder="Story role (e.g. reluctant ally)..."
              className="w-full rounded-md bg-black/30 border border-white/10 px-2 py-1 text-[11px] text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-purple-500"
            />
          ) : (
            <p className="text-[11px] text-zinc-400 line-clamp-2 leading-snug">
              {asset.coreDescription.trim() || variant.promptDelta?.trim() || 'No visual description yet.'}
            </p>
          )}

          {!options.isInherited && asset.variants.length > 1 && (
            <div className="pt-0.5 flex items-center gap-1.5">
              <span className="text-[10px] text-zinc-500">Variant:</span>
              <Select value={variant.id} disabled={busy} onValueChange={(id) => void handleChangeVariant(asset.id, id)}>
                <SelectTrigger aria-label={`Variant for ${asset.name}`} className="h-7 min-w-0 max-w-full px-2 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {asset.variants.map((option) => <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Direct Linked Assets */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono uppercase tracking-wider text-text-muted">
            Linked Assets ({directEntries.length})
          </span>
          {canDirectBind && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={busy}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/35 border border-purple-500/30 text-[11px] font-medium text-purple-200 transition"
                >
                  <Link2 className="w-3 h-3" />
                  Link Asset
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[180px] max-h-60 overflow-y-auto">
                {linkableAssets.map((a) => (
                  <DropdownMenuItem
                    key={a.id}
                    onClick={() => void handleLinkAsset(a.id)}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="truncate">{a.name}</span>
                    <span className="text-[10px] uppercase text-zinc-500">{a.category}</span>
                  </DropdownMenuItem>
                ))}
                {linkableAssets.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuItem
                  onClick={() => void handleCreateAndLink()}
                  className="flex items-center gap-1.5 text-xs text-purple-300"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create New Asset
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {directEntries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-black/20 p-4 text-center text-xs text-zinc-500">
            {canDirectBind
              ? 'No assets directly linked yet. Drag from the Asset Library or click Link Asset.'
              : 'No direct overrides on this node.'}
          </div>
        ) : (
          <div className="space-y-2">
            {directEntries.map((entry) => renderAssetCard(entry, { isInherited: false }))}
          </div>
        )}
      </div>

      {/* Suggested Assets (not yet in project library) */}
      {suggestedAssets.length > 0 && (
        <div className="space-y-2">
          <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-purple-300">
            <Sparkles className="w-3 h-3" />
            <span>Suggested for this {node.stage} ({suggestedAssets.length})</span>
          </span>
          <div className="space-y-1.5">
            {suggestedAssets.map(({ item, existingAsset }) => {
              const Icon = CATEGORY_ICON[item.category] ?? Sparkles;
              return (
                <div
                  key={item.name}
                  className="rounded-xl border border-purple-500/25 bg-purple-950/15 p-2.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-6 h-6 rounded-md bg-purple-500/15 border border-purple-400/25 flex items-center justify-center shrink-0">
                        <Icon className="w-3.5 h-3.5 text-purple-300" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-zinc-100 truncate">
                          {item.name}
                        </div>
                        <div className="text-[10px] text-zinc-400 capitalize">
                          {item.category}
                          {existingAsset ? ' · in library' : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void (existingAsset
                            ? handleLinkAsset(existingAsset.id)
                            : handleCreateSuggestedAsset(item))
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-purple-600/80 hover:bg-purple-500 text-[10px] font-medium text-white transition disabled:opacity-50"
                      >
                        {existingAsset ? <Link2 className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                        <span>{existingAsset ? 'Link Existing' : 'Create & Link'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDismissSuggestedAsset(item.name)}
                        className="px-1.5 py-1 rounded-md text-[10px] text-zinc-400 hover:text-zinc-200 hover:bg-white/5 transition disabled:opacity-50"
                        title="Dismiss suggestion"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                  {(item.description || item.reason) && (
                    <p className="text-[11px] text-zinc-300 leading-snug">
                      {item.description || item.reason}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Inherited Asset Groups */}
      {inheritedGroups.length > 0 && (
        <div className="space-y-2">
          <span className="block text-[10px] font-mono uppercase tracking-wider text-text-muted">
            Inherited Asset Groups ({inheritedGroups.length})
          </span>
          <div className="space-y-2">
            {inheritedGroups.map((group) => {
              const isExpanded = Boolean(expandedGroups[group.viaNodeId]);
              const sourceStage = group.viaNode?.stage ?? 'parent';
              const sourceTitle = group.viaNode?.title ?? group.viaNodeId;

              return (
                <div
                  key={group.viaNodeId}
                  className="rounded-xl border border-white/10 bg-white/[0.02] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedGroups((prev) => ({
                        ...prev,
                        [group.viaNodeId]: !prev[group.viaNodeId],
                      }))
                    }
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 hover:bg-white/[0.04] transition text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      )}
                      <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-zinc-100 truncate">
                          From {sourceStage}: {sourceTitle}
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          {group.items.length} linked
                        </div>
                      </div>
                    </div>

                    {!isExpanded && (
                      <div className="flex items-center -space-x-1.5 shrink-0">
                        {group.items.slice(0, 4).map((item) => {
                          const Icon = CATEGORY_ICON[item.asset.category] ?? Sparkles;
                          return item.variant.media?.mediaUrl ? (
                            <img
                              key={item.asset.id}
                              src={mediaUrl(project.id, item.variant.media.mediaUrl)}
                              alt={item.asset.name}
                              className="w-6 h-6 rounded-md object-cover border border-[#0d0e14]"
                            />
                          ) : (
                            <div
                              key={item.asset.id}
                              className="w-6 h-6 rounded-md bg-zinc-800 border border-[#0d0e14] flex items-center justify-center"
                            >
                              <Icon className="w-3 h-3 text-zinc-400" />
                            </div>
                          );
                        })}
                        {group.items.length > 4 && (
                          <span className="w-6 h-6 rounded-md bg-zinc-800 border border-[#0d0e14] flex items-center justify-center text-[9px] text-zinc-300">
                            +{group.items.length - 4}
                          </span>
                        )}
                      </div>
                    )}
                  </button>

                  {isExpanded && (
                    <div className="px-2.5 pb-2.5 pt-1 space-y-1.5 border-t border-white/5">
                      {group.items.map((item) =>
                        renderAssetCard(item, { isInherited: true, isMuted: false }),
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
