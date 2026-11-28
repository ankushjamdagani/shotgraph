import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  AudioLines,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Folder,
  FolderInput,
  FolderPlus,
  Home,
  Layers,
  Link2,
  MapPin,
  Play,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import type { AssetCategory, FilmProject, ProjectAsset } from '../../types';
import { resolveClientAssetVariant } from '../../utils/resolveClientAssets';
import { mediaUrl } from '../timeline/productionAssembly';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

export type AssetSortMode = 'name' | 'updated' | 'category' | 'used';

interface AssetLibraryDrawerProps {
  project: FilmProject;
  selectedNodeId?: string | null;
  currentPath: string;
  onPathChange: (path: string) => void;
  tab: 'all' | AssetCategory;
  onTabChange: (tab: 'all' | AssetCategory) => void;
  query: string;
  onQueryChange: (q: string) => void;
  sortBy: AssetSortMode;
  onSortByChange: (mode: AssetSortMode) => void;
  sortAsc: boolean;
  onSortAscChange: (asc: boolean) => void;
  onUpdateProject: (updated: FilmProject) => void;
  onOpenAsset: (assetId: string) => void;
  onHoverAsset?: (assetId: string | null) => void;
  onClose?: () => void;
}

type DirectoryEntry =
  | {
      kind: 'folder';
      name: string;
      fullPath: string;
      count: number;
      updatedAt: string;
      usage: number;
    }
  | {
      kind: 'asset';
      asset: ProjectAsset;
      usage: number;
    };

const SORT_LABELS: Record<AssetSortMode, string> = {
  name: 'Name',
  updated: 'Recent',
  category: 'Type',
  used: 'Most Used',
};

const SORT_ORDER: AssetSortMode[] = ['name', 'updated', 'category', 'used'];

const CATEGORY_OPTIONS: Array<{ id: 'all' | AssetCategory; label: string }> = [
  { id: 'all', label: 'All Types' },
  { id: 'character', label: 'Cast' },
  { id: 'environment', label: 'Sets' },
  { id: 'prop', label: 'Props' },
  { id: 'product', label: 'Products' },
];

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

function normalizeFolderPath(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .join('/');
}

export const AssetLibraryDrawer: React.FC<AssetLibraryDrawerProps> = ({
  project,
  selectedNodeId,
  currentPath,
  onPathChange,
  tab,
  onTabChange,
  query,
  onQueryChange,
  sortBy,
  onSortByChange,
  sortAsc,
  onSortAscChange,
  onUpdateProject,
  onOpenAsset,
  onHoverAsset,
  onClose,
}) => {
  const [openMenu, setOpenMenu] = useState<'category' | 'sort' | null>(null);
  const [customFolders, setCustomFolders] = useState<string[]>([]);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [bindingBulk, setBindingBulk] = useState(false);
  const [movingBulk, setMovingBulk] = useState(false);
  const [openMoveMenuKey, setOpenMoveMenuKey] = useState<string | null>(null);
  const [moveBrowsePath, setMoveBrowsePath] = useState('');
  const [moveMenuWidth, setMoveMenuWidth] = useState<number | undefined>(undefined);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedFolders, setSelectedFolders] = useState<Set<string>>(new Set());
  const [playingAssetId, setPlayingAssetId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const assets = useMemo(() => Object.values(project.assets ?? {}), [project.assets]);

  const usageMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of Object.values(project.nodes)) {
      for (const b of node.assetBindings ?? []) {
        counts.set(b.assetId, (counts.get(b.assetId) ?? 0) + 1);
      }
    }
    return counts;
  }, [project.nodes]);

  const usageCount = (assetId: string) => usageMap.get(assetId) ?? 0;

  const filteredByTab = useMemo(() => {
    return assets.filter((a) => (tab === 'all' ? true : a.category === tab));
  }, [assets, tab]);

  const sortEntries = useMemo(() => {
    const dir = sortAsc ? 1 : -1;
    return (list: DirectoryEntry[]) =>
      [...list].sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
        if (a.kind === 'folder' && b.kind === 'folder') {
          if (sortBy === 'updated') return a.updatedAt.localeCompare(b.updatedAt) * dir;
          if (sortBy === 'used') return (a.usage - b.usage) * dir;
          return a.name.localeCompare(b.name) * dir;
        }
        if (a.kind === 'asset' && b.kind === 'asset') {
          if (sortBy === 'updated') return a.asset.updatedAt.localeCompare(b.asset.updatedAt) * dir;
          if (sortBy === 'category') return a.asset.category.localeCompare(b.asset.category) * dir;
          if (sortBy === 'used') return (a.usage - b.usage) * dir;
          return a.asset.name.localeCompare(b.asset.name) * dir;
        }
        return 0;
      });
  }, [sortBy, sortAsc]);

  const isSearching = query.trim().length > 0;

  const searchResults = useMemo(() => {
    if (!isSearching) return [] as DirectoryEntry[];
    const q = query.trim().toLowerCase();
    const matched = filteredByTab
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.coreDescription.toLowerCase().includes(q) ||
          normalizeFolderPath(a.folder).toLowerCase().includes(q) ||
          (a.tags ?? []).some((t) => t.toLowerCase().includes(q)),
      )
      .map((asset): DirectoryEntry => ({ kind: 'asset', asset, usage: usageCount(asset.id) }));
    return sortEntries(matched);
  }, [isSearching, query, filteredByTab, sortEntries, usageMap]);

  const directoryEntries = useMemo(() => {
    if (isSearching) return [] as DirectoryEntry[];
    const prefix = currentPath ? `${currentPath}/` : '';
    const folderStats = new Map<string, { count: number; updatedAt: string; usage: number }>();
    const directAssets: DirectoryEntry[] = [];

    for (const folder of customFolders) {
      const norm = normalizeFolderPath(folder);
      if (!norm) continue;
      if (currentPath === '') {
        const top = norm.split('/')[0];
        if (!folderStats.has(top)) folderStats.set(top, { count: 0, updatedAt: '', usage: 0 });
      } else if (norm.startsWith(prefix)) {
        const rest = norm.slice(prefix.length);
        if (rest) {
          const nextSeg = rest.split('/')[0];
          const full = `${currentPath}/${nextSeg}`;
          if (!folderStats.has(full)) folderStats.set(full, { count: 0, updatedAt: '', usage: 0 });
        }
      }
    }

    for (const asset of filteredByTab) {
      const folder = normalizeFolderPath(asset.folder);
      const u = usageCount(asset.id);
      if (folder === currentPath) {
        directAssets.push({ kind: 'asset', asset, usage: u });
      } else if (currentPath === '' && folder !== '') {
        const top = folder.split('/')[0];
        const prev = folderStats.get(top) ?? { count: 0, updatedAt: '', usage: 0 };
        folderStats.set(top, {
          count: prev.count + 1,
          updatedAt: asset.updatedAt > prev.updatedAt ? asset.updatedAt : prev.updatedAt,
          usage: prev.usage + u,
        });
      } else if (currentPath !== '' && folder.startsWith(prefix)) {
        const rest = folder.slice(prefix.length);
        const nextSeg = rest.split('/')[0];
        if (nextSeg) {
          const full = `${currentPath}/${nextSeg}`;
          const prev = folderStats.get(full) ?? { count: 0, updatedAt: '', usage: 0 };
          folderStats.set(full, {
            count: prev.count + 1,
            updatedAt: asset.updatedAt > prev.updatedAt ? asset.updatedAt : prev.updatedAt,
            usage: prev.usage + u,
          });
        }
      }
    }

    const folderEntries: DirectoryEntry[] = Array.from(folderStats.entries()).map(
      ([fullPath, stats]) => ({
        kind: 'folder',
        name: fullPath.split('/').pop() || fullPath,
        fullPath,
        count: stats.count,
        updatedAt: stats.updatedAt,
        usage: stats.usage,
      }),
    );

    return sortEntries([...folderEntries, ...directAssets]);
  }, [isSearching, currentPath, customFolders, filteredByTab, sortEntries, usageMap]);

  const pathSegments = currentPath ? currentPath.split('/') : [];

  const getFolderAssetIds = (folderPath: string): string[] => {
    const prefix = `${folderPath}/`;
    return assets
      .filter((a) => {
        const f = normalizeFolderPath(a.folder);
        return f === folderPath || f.startsWith(prefix);
      })
      .map((a) => a.id);
  };

  const resolvedSelectedAssetIds = useMemo(() => {
    const ids = new Set<string>(selectedIds);
    for (const folder of selectedFolders) {
      for (const id of getFolderAssetIds(folder)) ids.add(id);
    }
    return Array.from(ids);
  }, [selectedIds, selectedFolders, assets]);

  const selectedNode = useMemo(() => {
    if (!selectedNodeId) return undefined;
    const node = project.nodes[selectedNodeId];
    return node && BINDABLE_STAGES.has(node.stage) ? node : undefined;
  }, [project.nodes, selectedNodeId]);

  const handlePlaySample = (e: React.MouseEvent, asset: ProjectAsset) => {
    e.stopPropagation();
    const url = asset.voiceProfile?.sampleAudioUrl;
    if (!url) return;
    if (playingAssetId === asset.id) {
      audioRef.current?.pause();
      setPlayingAssetId(null);
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(mediaUrl(project.id, url));
    audioRef.current = audio;
    setPlayingAssetId(asset.id);
    audio.onended = () => setPlayingAssetId(null);
    audio.onerror = () => setPlayingAssetId(null);
    audio.play().catch(() => setPlayingAssetId(null));
  };

  const handleCreateAsset = async () => {
    setCreating(true);
    try {
      const cat: AssetCategory = tab === 'all' ? 'character' : tab;
      const res = await apiFetch(`/api/projects/${project.id}/assets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: project.revision ?? 0,
          name: `New ${cat.charAt(0).toUpperCase() + cat.slice(1)}`,
          category: cat,
          ...(currentPath ? { folder: currentPath } : {}),
        }),
      });
      const data = await res.json();
      if (data.project) onUpdateProject(data.project);
      if (data.asset?.id) onOpenAsset(data.asset.id);
    } finally {
      setCreating(false);
    }
  };

  const handleDuplicateAsset = async (asset: ProjectAsset) => {
    const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}/duplicate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: project.revision ?? 0 }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || 'Failed to duplicate asset');
      return;
    }
    if (data.project) onUpdateProject(data.project);
    toast.success(`Duplicated "${asset.name}"`);
  };

  const handleDeleteAsset = async (asset: ProjectAsset) => {
    try {
      const res = await apiFetch(`/api/projects/${project.id}/assets/${asset.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to delete asset');
      if (data.project) onUpdateProject(data.project);
      setSelectedIds((prev) => {
        if (!prev.has(asset.id)) return prev;
        const next = new Set(prev);
        next.delete(asset.id);
        return next;
      });
      toast.success(`Deleted "${asset.name}"`);
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to delete asset');
    }
  };

  const handleDuplicateFolder = async (folderPath: string, itemCount: number) => {
    if (itemCount === 0) {
      const copyPath = `${folderPath} Copy`;
      setCustomFolders((prev) => Array.from(new Set([...prev, copyPath])));
      toast.success(`Duplicated folder "${copyPath.split('/').pop()}"`);
      return;
    }
    const res = await apiFetch(`/api/projects/${project.id}/asset-folders/duplicate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: project.revision ?? 0, folder: folderPath }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || 'Failed to duplicate folder');
      return;
    }
    if (data.project) onUpdateProject(data.project);
    toast.success(`Duplicated folder (${data.createdAssets?.length ?? 0} assets)`);
  };

  const handleCreateFolder = async () => {
    const cleaned = normalizeFolderPath(newFolderName);
    if (!cleaned) return;
    const fullPath = currentPath ? `${currentPath}/${cleaned}` : cleaned;
    setCustomFolders((prev) => Array.from(new Set([...prev, fullPath])));
    setNewFolderName('');
    setCreatingFolder(false);
    onPathChange(fullPath);
  };

  const allFolderPaths = useMemo(() => {
    const set = new Set<string>();
    const addPath = (raw?: string) => {
      const norm = normalizeFolderPath(raw ?? '');
      if (!norm) return;
      const parts = norm.split('/');
      for (let i = 1; i <= parts.length; i++) {
        set.add(parts.slice(0, i).join('/'));
      }
    };
    for (const a of assets) addPath(a.folder);
    for (const f of customFolders) addPath(f);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [assets, customFolders]);

  const moveAssetsToFolder = async (assetIds: string[], targetFolder: string) => {
    const uniqueIds = Array.from(new Set(assetIds));
    const normalizedTarget = normalizeFolderPath(targetFolder);
    setMovingBulk(true);
    try {
      let latestProject = project;
      for (const assetId of uniqueIds) {
        const res = await apiFetch(`/api/projects/${project.id}/assets/${assetId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: latestProject.revision ?? 0,
            folder: normalizedTarget,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Failed to move asset');
        if (data.project) latestProject = data.project;
      }
      if (normalizedTarget) {
        setCustomFolders((prev) => Array.from(new Set([...prev, normalizedTarget])));
      }
      onUpdateProject(latestProject);
      toast.success(
        normalizedTarget
          ? `Moved ${uniqueIds.length} to "${normalizedTarget}"`
          : `Moved ${uniqueIds.length} to Root`,
      );
      clearSelection();
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to move assets');
    } finally {
      setMovingBulk(false);
    }
  };

  const renderMoveDropdownContent = (
    targetAssetIds: string[],
    options?: {
      align?: 'start' | 'end';
      side?: 'top' | 'bottom';
      sideOffset?: number;
      width?: number;
    },
  ) => {
    const browsePrefix = moveBrowsePath ? `${moveBrowsePath}/` : '';
    const childFolders = Array.from(
      new Set(
        allFolderPaths
          .filter((p) => (moveBrowsePath ? p.startsWith(browsePrefix) : true))
          .map((p) => (moveBrowsePath ? p.slice(browsePrefix.length) : p).split('/')[0])
          .filter(Boolean),
      ),
    ).sort((a, b) => a.localeCompare(b));

    const currentLeaf = moveBrowsePath ? moveBrowsePath.split('/').pop() : 'Root';

    return (
      <DropdownMenuContent
        align={options?.align ?? 'end'}
        side={options?.side}
        sideOffset={options?.sideOffset ?? 4}
        style={options?.width ? { width: `${options.width}px` } : undefined}
        className={`${options?.width ? '' : 'w-64'} p-2 z-[140] space-y-2`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1.5 border-b border-subtle pb-1.5">
          <button
            type="button"
            disabled={moveBrowsePath === ''}
            onClick={() =>
              setMoveBrowsePath((prev) => prev.split('/').slice(0, -1).join('/'))
            }
            title="Up one folder"
            className="p-1 rounded hover:bg-card text-text-muted hover:text-text-primary disabled:opacity-30 disabled:pointer-events-none"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <Home className="w-3.5 h-3.5 text-text-muted shrink-0" />
          <span className="text-xs font-medium text-text-primary truncate">
            {moveBrowsePath ? moveBrowsePath.replace(/\//g, ' / ') : 'Root'}
          </span>
        </div>

        <div className="max-h-44 overflow-y-auto space-y-0.5">
          {childFolders.length === 0 ? (
            <div className="px-2 py-3 text-center text-[11px] text-text-muted">
              No subfolders here
            </div>
          ) : (
            childFolders.map((name) => {
              const nextPath = moveBrowsePath ? `${moveBrowsePath}/${name}` : name;
              return (
                <button
                  key={nextPath}
                  type="button"
                  onClick={() => setMoveBrowsePath(nextPath)}
                  className="w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-text-primary hover:bg-card transition"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Folder className="w-3.5 h-3.5 text-text-muted shrink-0" />
                    <span className="truncate">{name}</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-text-muted shrink-0" />
                </button>
              );
            })
          )}
        </div>

        <button
          type="button"
          disabled={movingBulk}
          onClick={async () => {
            await moveAssetsToFolder(targetAssetIds, moveBrowsePath);
            setOpenMoveMenuKey(null);
          }}
          className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-text-primary text-surface px-3 py-1.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
        >
          <FolderInput className="w-3.5 h-3.5" />
          <span>{movingBulk ? 'Moving…' : `Move to ${currentLeaf}`}</span>
        </button>
      </DropdownMenuContent>
    );
  };

  const toggleSelectAsset = (assetId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  };

  const toggleSelectFolder = (folderPath: string) => {
    setSelectedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setSelectedFolders(new Set());
  };

  const handleBulkBind = async () => {
    if (!selectedNode || resolvedSelectedAssetIds.length === 0) return;
    setBindingBulk(true);
    try {
      const existing = selectedNode.assetBindings ?? [];
      const existingSet = new Set(existing.map((b) => b.assetId));
      const additions = resolvedSelectedAssetIds
        .filter((id) => !existingSet.has(id))
        .map((assetId) => ({ assetId }));
      const nextBindings = [...existing, ...additions];
      const nextExcluded = (selectedNode.excludedAssetIds ?? []).filter(
        (id) => !resolvedSelectedAssetIds.includes(id),
      );

      const res = await apiFetch(`/api/projects/${project.id}/nodes/${selectedNode.id}/asset-bindings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: project.revision ?? 0,
          assetBindings: nextBindings,
          excludedAssetIds: nextExcluded,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to bind assets');
      if (data.project) onUpdateProject(data.project);
      toast.success(`Bound ${resolvedSelectedAssetIds.length} asset(s) to ${selectedNode.title}`);
      clearSelection();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to bind assets');
    } finally {
      setBindingBulk(false);
    }
  };

  const setDragPayload = (e: React.DragEvent, assetIds: string[]) => {
    e.dataTransfer.setData('application/x-shotgraph-assets', JSON.stringify(assetIds));
    if (assetIds.length === 1) {
      e.dataTransfer.setData('application/x-shotgraph-asset', assetIds[0]);
    }
    e.dataTransfer.effectAllowed = 'copyMove';
  };

  const extractDraggedAssetIds = (e: React.DragEvent): string[] => {
    const multiRaw = e.dataTransfer.getData('application/x-shotgraph-assets');
    if (multiRaw) {
      try {
        const parsed = JSON.parse(multiRaw);
        if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === 'string');
      } catch {
        // ignore
      }
    }
    const single = e.dataTransfer.getData('application/x-shotgraph-asset');
    return single ? [single] : [];
  };

  const renderAssetCard = (asset: ProjectAsset, showFolderSubtitle = false) => {
    const defVar = resolveClientAssetVariant(asset);
    const Icon = CATEGORY_ICON[asset.category] ?? Sparkles;
    const count = usageCount(asset.id);
    const isChecked = selectedIds.has(asset.id);
    const folderLabel = normalizeFolderPath(asset.folder);

    return (
      <div
        key={asset.id}
        role="button"
        tabIndex={0}
        draggable
        onDragStart={(e) => {
          const ids = isChecked && resolvedSelectedAssetIds.length > 0 ? resolvedSelectedAssetIds : [asset.id];
          setDragPayload(e, ids);
        }}
        onMouseEnter={() => onHoverAsset?.(asset.id)}
        onMouseLeave={() => onHoverAsset?.(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenAsset(asset.id);
          }
        }}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) {
            e.preventDefault();
            toggleSelectAsset(asset.id);
            return;
          }
          onOpenAsset(asset.id);
        }}
        data-asset-card="true"
        className={`group flex flex-col rounded-xl p-1.5 cursor-pointer transition ${
          isChecked
            ? 'bg-card ring-1 ring-text-primary shadow-sm'
            : 'bg-card/40 hover:bg-card hover:shadow-sm'
        }`}
      >
        <div className="relative aspect-[4/3] rounded-lg border border-subtle bg-card/80 overflow-hidden mb-1.5 flex items-center justify-center">
          {defVar.media?.mediaUrl ? (
            <img
              src={mediaUrl(project.id, defVar.media.mediaUrl)}
              alt={asset.name}
              className="w-full h-full object-cover transition duration-200 group-hover:scale-[1.03]"
            />
          ) : (
            <Icon className="w-5 h-5 text-text-muted/40" />
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleSelectAsset(asset.id);
            }}
            title="Select for bulk bind or move"
            className={`absolute top-1 left-1 w-4 h-4 rounded flex items-center justify-center transition shadow-sm ${
              isChecked
                ? 'bg-text-primary text-surface border border-text-primary'
                : 'bg-zinc-950/80 border border-white/25 text-transparent opacity-0 group-hover:opacity-100 hover:bg-zinc-900'
            }`}
          >
            <Check className="w-2.5 h-2.5" />
          </button>

          <div className="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
            <DropdownMenu
              open={openMoveMenuKey === asset.id}
              onOpenChange={(o) => {
                if (o) {
                  setMoveBrowsePath(currentPath);
                  setOpenMoveMenuKey(asset.id);
                } else {
                  setOpenMoveMenuKey(null);
                }
              }}
            >
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const w = e.currentTarget
                      .closest('[data-asset-card]')
                      ?.getBoundingClientRect().width;
                    setMoveMenuWidth(w ? Math.round(w) : undefined);
                  }}
                  title="Move to folder"
                  className="p-1 rounded-md bg-zinc-950/80 border border-white/20 text-white hover:bg-zinc-900 shadow-sm"
                >
                  <FolderInput className="w-3 h-3" />
                </button>
              </DropdownMenuTrigger>
              {openMoveMenuKey === asset.id &&
                renderMoveDropdownContent([asset.id], { align: 'end', width: moveMenuWidth })}
            </DropdownMenu>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void handleDuplicateAsset(asset);
              }}
              title="Duplicate asset"
              className="p-1 rounded-md bg-zinc-950/80 border border-white/20 text-white hover:bg-zinc-900 shadow-sm"
            >
              <Copy className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void handleDeleteAsset(asset);
              }}
              title="Delete asset"
              className="p-1 rounded-md bg-zinc-950/80 border border-white/20 text-rose-400 hover:bg-zinc-900 shadow-sm"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="min-w-0 space-y-0.5 px-0.5">
          <div className="flex items-center justify-between gap-1">
            <div className="text-[11px] font-medium text-text-primary truncate">{asset.name}</div>
            {count > 0 && (
              <span
                title={`Used in ${count} ${count === 1 ? 'node' : 'nodes'}`}
                className="inline-flex items-center gap-0.5 text-[10px] text-text-muted shrink-0"
              >
                <Link2 className="w-2.5 h-2.5" />
                {count}
              </span>
            )}
          </div>
          <div className="text-[10px] text-text-muted capitalize flex items-center justify-between gap-1">
            <span className="truncate">
              {asset.category}
              {asset.variants.length > 1 ? ` · ${asset.variants.length} looks` : ''}
              {showFolderSubtitle && folderLabel ? ` in ${folderLabel}` : ''}
            </span>
            {asset.category === 'character' && asset.voiceProfile?.settings.voiceId && (
              asset.voiceProfile.sampleAudioUrl ? (
                <button
                  type="button"
                  onClick={(e) => handlePlaySample(e, asset)}
                  title={playingAssetId === asset.id ? 'Stop sample' : 'Play voice sample'}
                  className="inline-flex items-center gap-1 rounded border border-subtle bg-surface px-1.5 py-0.5 text-[10px] normal-case text-text-primary hover:border-text-primary shrink-0 transition"
                >
                  {playingAssetId === asset.id ? (
                    <Square className="w-2.5 h-2.5 shrink-0" />
                  ) : (
                    <Play className="w-2.5 h-2.5 shrink-0" />
                  )}
                  <AudioLines className="w-2.5 h-2.5 shrink-0 text-text-muted" />
                  <span className="truncate max-w-[64px]">{asset.voiceProfile.settings.voiceId}</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-0.5 normal-case text-text-muted shrink-0">
                  <AudioLines className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate max-w-[64px]">{asset.voiceProfile.settings.voiceId}</span>
                </span>
              )
            )}
          </div>
        </div>
      </div>
    );
  };

  const hasSelection = selectedIds.size > 0 || selectedFolders.size > 0;
  const activeCategoryLabel = CATEGORY_OPTIONS.find((c) => c.id === tab)?.label ?? 'All Types';

  return (
    <aside className="flex-1 flex flex-col min-h-0 overflow-hidden select-none">
      {/* Shared Header (Assets Icon + Title + Search + Close) */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-2.5 border-b border-subtle bg-card/40">
        <div className="flex items-center gap-2 shrink-0">
          <Layers className="w-4 h-4 text-text-muted" />
          <span className="text-sm font-semibold text-text-primary">Assets</span>
          <span className="rounded-full bg-card px-1.5 py-0.5 text-[10px] text-text-muted">
            {assets.length}
          </span>
        </div>

        <div className="relative flex-1 max-w-xs">
          <Search className="w-3.5 h-3.5 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search assets..."
            className="w-full rounded-lg bg-card/60 border border-subtle pl-8 pr-2.5 py-1 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-text-primary"
          />
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="p-1.5 rounded-lg hover:bg-card text-text-muted hover:text-text-primary shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Body with Breadcrumbs (1-A Clean Path Trail) + Type & Sort Controls */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        <div className="flex items-center justify-between gap-2 pb-1">
          <div className="flex items-center gap-1 text-xs text-text-muted overflow-x-auto min-w-0">
            <button
              type="button"
              onClick={() => onPathChange('')}
              onDragOver={(e) => {
                e.preventDefault();
                setDropTargetPath('__root__');
              }}
              onDragLeave={() => setDropTargetPath(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDropTargetPath(null);
                const ids = extractDraggedAssetIds(e);
                if (ids.length > 0) void moveAssetsToFolder(ids, '');
              }}
              title="Library root"
              className={`p-1 rounded transition shrink-0 ${
                dropTargetPath === '__root__'
                  ? 'bg-text-primary text-surface'
                  : currentPath === ''
                    ? 'text-text-primary'
                    : 'text-text-muted hover:text-text-primary hover:bg-card'
              }`}
            >
              <Home className="w-3.5 h-3.5" />
            </button>
            {pathSegments.map((seg, idx) => {
              const segPath = pathSegments.slice(0, idx + 1).join('/');
              const isLast = idx === pathSegments.length - 1;
              return (
                <React.Fragment key={segPath}>
                  <span className="text-text-muted/50 shrink-0">/</span>
                  <button
                    type="button"
                    onClick={() => onPathChange(segPath)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropTargetPath(segPath);
                    }}
                    onDragLeave={() => setDropTargetPath(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDropTargetPath(null);
                      const ids = extractDraggedAssetIds(e);
                      if (ids.length > 0) void moveAssetsToFolder(ids, segPath);
                    }}
                    className={`px-1 py-0.5 rounded truncate max-w-[140px] transition ${
                      dropTargetPath === segPath
                        ? 'bg-text-primary text-surface'
                        : isLast
                          ? 'text-text-primary font-medium'
                          : 'hover:text-text-primary hover:bg-card/60'
                    }`}
                  >
                    {seg}
                  </button>
                </React.Fragment>
              );
            })}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <DropdownMenu
              open={openMenu === 'category'}
              onOpenChange={(o) => setOpenMenu(o ? 'category' : null)}
            >
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-text-muted hover:text-text-primary hover:bg-card transition shrink-0"
                >
                  <span>{activeCategoryLabel}</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[130px] z-[120]">
                <DropdownMenuRadioGroup
                  value={tab}
                  onValueChange={(v) => {
                    onTabChange(v as 'all' | AssetCategory);
                    setOpenMenu(null);
                  }}
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <DropdownMenuRadioItem key={opt.id} value={opt.id} className="text-xs py-1.5">
                      {opt.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="inline-flex items-center rounded-lg overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => onSortAscChange(!sortAsc)}
                title={`Sort by ${SORT_LABELS[sortBy]} (${sortAsc ? 'Ascending' : 'Descending'})`}
                className="inline-flex items-center gap-1 px-2 py-1 hover:bg-card rounded-l-lg text-xs text-text-muted hover:text-text-primary transition"
              >
                {sortAsc ? (
                  <ArrowUp className="w-3 h-3" />
                ) : (
                  <ArrowDown className="w-3 h-3" />
                )}
                <span>{SORT_LABELS[sortBy]}</span>
              </button>
              <DropdownMenu
                open={openMenu === 'sort'}
                onOpenChange={(o) => setOpenMenu(o ? 'sort' : null)}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    title="Choose sort criteria"
                    className="px-1 py-1 hover:bg-card rounded-r-lg text-text-muted hover:text-text-primary transition flex items-center justify-center"
                  >
                    <ChevronDown className="w-3 h-3" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[130px] z-[120]">
                  <DropdownMenuRadioGroup
                    value={sortBy}
                    onValueChange={(val) => {
                      onSortByChange(val as AssetSortMode);
                      setOpenMenu(null);
                    }}
                  >
                    {SORT_ORDER.map((mode) => (
                      <DropdownMenuRadioItem key={mode} value={mode} className="text-xs py-1.5">
                        {SORT_LABELS[mode]}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        {creatingFolder && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateFolder();
            }}
            className="flex items-center gap-2 p-2.5 rounded-xl bg-card ring-1 ring-text-primary"
          >
            <Folder className="w-4 h-4 text-text-muted shrink-0" />
            <input
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setCreatingFolder(false);
                  setNewFolderName('');
                }
              }}
              placeholder="Folder name..."
              className="flex-1 min-w-0 bg-transparent text-xs text-text-primary focus:outline-none placeholder:text-text-muted"
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded-md bg-text-primary text-surface hover:opacity-90 text-[11px] font-medium shrink-0"
            >
              Add
            </button>
          </form>
        )}

        {isSearching ? (
          searchResults.length === 0 ? (
            <div className="rounded-xl bg-card/40 p-8 text-center text-xs text-text-muted">
              No matching assets.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {searchResults.map((entry) =>
                entry.kind === 'asset' ? renderAssetCard(entry.asset, true) : null,
              )}
            </div>
          )
        ) : directoryEntries.length === 0 ? (
          <div className="rounded-xl bg-card/40 p-8 text-center text-xs text-text-muted">
            {currentPath
              ? 'This folder is empty. Add an asset or subfolder below.'
              : 'No assets yet. Click New Asset or Folder below.'}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {directoryEntries.map((entry) => {
              if (entry.kind === 'asset') {
                return renderAssetCard(entry.asset, false);
              }
              const isFolderChecked = selectedFolders.has(entry.fullPath);
              const folderAssetIds = getFolderAssetIds(entry.fullPath);
              return (
                <div
                  key={`folder:${entry.fullPath}`}
                  role="button"
                  tabIndex={0}
                  draggable={folderAssetIds.length > 0 || (isFolderChecked && resolvedSelectedAssetIds.length > 0)}
                  onDragStart={(e) => {
                    const ids =
                      isFolderChecked && resolvedSelectedAssetIds.length > 0
                        ? resolvedSelectedAssetIds
                        : folderAssetIds;
                    setDragPayload(e, ids);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onPathChange(entry.fullPath);
                    }
                  }}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey) {
                      e.preventDefault();
                      toggleSelectFolder(entry.fullPath);
                      return;
                    }
                    onPathChange(entry.fullPath);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropTargetPath(entry.fullPath);
                  }}
                  onDragLeave={() => setDropTargetPath(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropTargetPath(null);
                    const ids = extractDraggedAssetIds(e);
                    const idsToMove = ids.filter((id) => !folderAssetIds.includes(id));
                    if (idsToMove.length > 0) void moveAssetsToFolder(idsToMove, entry.fullPath);
                  }}
                  className={`group flex flex-col justify-between rounded-xl p-1.5 cursor-pointer transition ${
                    dropTargetPath === entry.fullPath || isFolderChecked
                      ? 'bg-card ring-1 ring-text-primary shadow-sm'
                      : 'bg-card/40 hover:bg-card hover:shadow-sm'
                  }`}
                  title="Click to open · Drag onto a Story/Scene/Shot card to bind children"
                >
                  <div className="relative aspect-[4/3] rounded-lg border border-subtle bg-card/80 mb-1.5 flex items-center justify-center">
                    <Folder className="w-6 h-6 text-text-muted group-hover:text-text-primary transition" />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelectFolder(entry.fullPath);
                      }}
                      title="Select folder for bulk bind"
                      className={`absolute top-1.5 left-1.5 w-4 h-4 rounded flex items-center justify-center transition ${
                        isFolderChecked
                          ? 'bg-text-primary text-surface'
                          : 'bg-surface/85 text-transparent opacity-0 group-hover:opacity-100 hover:bg-surface'
                      }`}
                    >
                      <Check className="w-2.5 h-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDuplicateFolder(entry.fullPath, entry.count);
                      }}
                      title="Duplicate folder"
                      className="absolute top-1.5 right-1.5 p-1 rounded-md bg-surface/85 text-text-muted hover:text-text-primary opacity-0 group-hover:opacity-100 transition"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="min-w-0 px-0.5">
                    <div className="text-xs font-medium text-text-primary truncate">{entry.name}</div>
                    <div className="text-[10px] text-text-muted">
                      {entry.count} {entry.count === 1 ? 'item' : 'items'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Shared Footer */}
      <div className="shrink-0 px-4 py-2.5 border-t border-subtle bg-card/40 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {hasSelection ? (
            <>
              <span className="text-xs text-text-primary font-medium">
                {resolvedSelectedAssetIds.length} selected
              </span>
              {selectedNode && resolvedSelectedAssetIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleBulkBind()}
                  disabled={bindingBulk}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-subtle bg-card hover:border-text-primary disabled:opacity-50 text-xs font-medium text-text-primary"
                >
                  <Link2 className="w-3 h-3" />
                  Bind to {selectedNode.title}
                </button>
              )}
              {resolvedSelectedAssetIds.length > 0 && (
                <DropdownMenu
                  open={openMoveMenuKey === 'bulk'}
                  onOpenChange={(o) => {
                    if (o) {
                      setMoveBrowsePath(currentPath);
                      setOpenMoveMenuKey('bulk');
                    } else {
                      setOpenMoveMenuKey(null);
                    }
                  }}
                >
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={movingBulk}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-subtle bg-card hover:border-text-primary disabled:opacity-50 text-xs font-medium text-text-primary"
                    >
                      <FolderInput className="w-3 h-3" />
                      Move
                    </button>
                  </DropdownMenuTrigger>
                  {openMoveMenuKey === 'bulk' &&
                    renderMoveDropdownContent(resolvedSelectedAssetIds, {
                      align: 'start',
                      side: 'top',
                      sideOffset: 14,
                    })}
                </DropdownMenu>
              )}
              <button
                type="button"
                onClick={clearSelection}
                className="px-2 py-1 rounded-lg border border-subtle bg-surface hover:border-text-muted text-xs text-text-muted hover:text-text-primary"
              >
                Clear
              </button>
            </>
          ) : (
            <span className="text-[11px] text-text-muted truncate">
              Drag assets onto Story, Scene, or Shot nodes to bind
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setCreatingFolder((v) => !v)}
            title="New Folder"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-card hover:border-text-muted border border-subtle text-xs font-medium text-text-primary"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Folder
          </button>
          <button
            onClick={() => void handleCreateAsset()}
            disabled={creating}
            className="inline-flex items-center gap-1.5 rounded-lg bg-text-primary text-surface hover:opacity-90 disabled:opacity-50 px-3.5 py-1.5 text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" /> New Asset
          </button>
        </div>
      </div>
    </aside>
  );
};
