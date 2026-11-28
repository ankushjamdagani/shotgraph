import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Folder,
  FolderPlus,
  Link2,
  MapPin,
  Plus,
  Search,
  Sparkles,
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
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

interface AssetLibraryDrawerProps {
  project: FilmProject;
  selectedNodeId?: string | null;
  onUpdateProject: (updated: FilmProject) => void;
  onOpenAsset: (assetId: string) => void;
  onHoverAsset?: (assetId: string | null) => void;
  onClose?: () => void;
}

type SortMode = 'name' | 'updated' | 'category' | 'used';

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

const SORT_LABELS: Record<SortMode, string> = {
  name: 'Name',
  updated: 'Recent',
  category: 'Type',
  used: 'Most Used',
};

const SORT_ORDER: SortMode[] = ['name', 'updated', 'category', 'used'];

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

const CATEGORY_TABS: Array<{ id: 'all' | AssetCategory; label: string }> = [
  { id: 'all', label: 'All' },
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
  onUpdateProject,
  onOpenAsset,
  onHoverAsset,
  onClose,
}) => {
  const [tab, setTab] = useState<'all' | AssetCategory>('all');
  const [sortBy, setSortBy] = useState<SortMode>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [currentPath, setCurrentPath] = useState<string>('');
  const [customFolders, setCustomFolders] = useState<string[]>([]);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [bindingBulk, setBindingBulk] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedFolders, setSelectedFolders] = useState<Set<string>>(new Set());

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

  const categoryAssets = useMemo(
    () => assets.filter((a) => tab === 'all' || a.category === tab),
    [assets, tab],
  );

  const selectedNode = useMemo(() => {
    if (!selectedNodeId) return null;
    const node = project.nodes[selectedNodeId];
    return node && BINDABLE_STAGES.has(node.stage) ? node : null;
  }, [project.nodes, selectedNodeId]);

  const sortEntries = useMemo(() => {
    const dir = sortAsc ? 1 : -1;
    const entryName = (e: DirectoryEntry) => (e.kind === 'folder' ? e.name : e.asset.name);
    const entryUpdatedAt = (e: DirectoryEntry) => (e.kind === 'folder' ? e.updatedAt : e.asset.updatedAt ?? '');
    const entryType = (e: DirectoryEntry) => (e.kind === 'folder' ? 'folder' : e.asset.category);

    return (list: DirectoryEntry[]) =>
      [...list].sort((a, b) => {
        if (sortBy === 'name') {
          return dir * entryName(a).localeCompare(entryName(b));
        }
        if (sortBy === 'category') {
          const c = entryType(a).localeCompare(entryType(b));
          return c !== 0 ? dir * c : entryName(a).localeCompare(entryName(b));
        }
        if (sortBy === 'used') {
          const diff = a.usage - b.usage;
          return diff !== 0 ? dir * diff : entryName(a).localeCompare(entryName(b));
        }
        const tDiff = entryUpdatedAt(a).localeCompare(entryUpdatedAt(b));
        return tDiff !== 0 ? dir * tDiff : entryName(a).localeCompare(entryName(b));
      });
  }, [sortBy, sortAsc]);

  const isSearching = query.trim().length > 0;

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const matched: DirectoryEntry[] = categoryAssets
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.coreDescription.toLowerCase().includes(q) ||
          normalizeFolderPath(a.folder).toLowerCase().includes(q) ||
          (a.tags ?? []).some((t) => t.toLowerCase().includes(q)),
      )
      .map((asset) => ({ kind: 'asset', asset, usage: usageMap.get(asset.id) ?? 0 }));
    return sortEntries(matched);
  }, [categoryAssets, query, sortEntries, usageMap]);

  const getFolderAssetIds = (folderPath: string): string[] => {
    const normTarget = normalizeFolderPath(folderPath);
    if (!normTarget) return [];
    const prefix = `${normTarget}/`;
    return categoryAssets
      .filter((a) => {
        const norm = normalizeFolderPath(a.folder);
        return norm === normTarget || norm.startsWith(prefix);
      })
      .map((a) => a.id);
  };

  const directoryEntries = useMemo(() => {
    const folderMeta = new Map<string, { count: number; updatedAt: string; usage: number }>();
    const prefix = currentPath ? `${currentPath}/` : '';

    for (const rawFolder of customFolders) {
      const norm = normalizeFolderPath(rawFolder);
      if (!norm) continue;
      if (prefix && !norm.startsWith(prefix)) continue;
      const rest = prefix ? norm.slice(prefix.length) : norm;
      const childName = rest.split('/')[0];
      if (childName && !folderMeta.has(childName)) {
        folderMeta.set(childName, { count: 0, updatedAt: '', usage: 0 });
      }
    }

    const entries: DirectoryEntry[] = [];
    for (const a of categoryAssets) {
      const norm = normalizeFolderPath(a.folder);
      const itemUsage = usageMap.get(a.id) ?? 0;
      if (norm === currentPath) {
        entries.push({ kind: 'asset', asset: a, usage: itemUsage });
        continue;
      }
      if (prefix ? norm.startsWith(prefix) : norm.length > 0) {
        const rest = prefix ? norm.slice(prefix.length) : norm;
        const childName = rest.split('/')[0];
        if (childName) {
          const prev = folderMeta.get(childName) ?? { count: 0, updatedAt: '', usage: 0 };
          const nextUpdated = (a.updatedAt ?? '') > prev.updatedAt ? (a.updatedAt ?? '') : prev.updatedAt;
          folderMeta.set(childName, {
            count: prev.count + 1,
            updatedAt: nextUpdated,
            usage: prev.usage + itemUsage,
          });
        }
      }
    }

    for (const [name, meta] of folderMeta.entries()) {
      entries.push({
        kind: 'folder',
        name,
        fullPath: currentPath ? `${currentPath}/${name}` : name,
        count: meta.count,
        updatedAt: meta.updatedAt,
        usage: meta.usage,
      });
    }

    return sortEntries(entries);
  }, [categoryAssets, customFolders, currentPath, sortEntries, usageMap]);

  const resolvedSelectedAssetIds = useMemo(() => {
    const set = new Set<string>(selectedIds);
    for (const folderPath of selectedFolders) {
      for (const aid of getFolderAssetIds(folderPath)) {
        set.add(aid);
      }
    }
    return Array.from(set);
  }, [selectedIds, selectedFolders, categoryAssets]);

  const pathSegments = useMemo(
    () => (currentPath ? currentPath.split('/').filter(Boolean) : []),
    [currentPath],
  );

  const handleSelectSortMode = (mode: SortMode) => {
    if (mode === sortBy) {
      setSortAsc((prev) => !prev);
      return;
    }
    setSortBy(mode);
    setSortAsc(mode === 'name' || mode === 'category');
  };

  const moveAssetsToFolder = async (assetIds: string[], targetFolder: string) => {
    if (assetIds.length === 0) return;
    const normalized = normalizeFolderPath(targetFolder);
    let latestProject = project;
    for (const aid of assetIds) {
      const res = await apiFetch(`/api/projects/${project.id}/assets/${aid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: latestProject.revision ?? 0,
          folder: normalized || null,
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) {
        latestProject = data.project;
      }
    }
    onUpdateProject(latestProject);
    toast.success(
      normalized
        ? `Moved ${assetIds.length} asset${assetIds.length === 1 ? '' : 's'} to "${normalized}"`
        : `Moved ${assetIds.length} asset${assetIds.length === 1 ? '' : 's'} to Root`,
    );
  };

  const handleCreateFolder = async () => {
    const cleanSegment = newFolderName
      .trim()
      .replace(/^\/+|\/+$/g, '')
      .replace(/\s*\/\s*/g, '/');
    if (!cleanSegment) {
      setCreatingFolder(false);
      return;
    }
    const fullPath = currentPath ? `${currentPath}/${cleanSegment}` : cleanSegment;
    setCustomFolders((prev) => (prev.includes(fullPath) ? prev : [...prev, fullPath]));
    setNewFolderName('');
    setCreatingFolder(false);
    if (selectedIds.size > 0) {
      await moveAssetsToFolder(Array.from(selectedIds), fullPath);
      setSelectedIds(new Set());
    }
  };

  const handleCreateAsset = async () => {
    setCreating(true);
    try {
      const cat: AssetCategory = tab !== 'all' ? tab : 'character';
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
    if (res.ok && data.project) {
      onUpdateProject(data.project);
      toast.success(`Duplicated "${asset.name}"`);
    }
  };

  const handleDuplicateFolder = async (folderPath: string, itemCount: number) => {
    if (itemCount === 0) {
      const copyPath = `${folderPath} (Copy)`;
      setCustomFolders((prev) => (prev.includes(copyPath) ? prev : [...prev, copyPath]));
      toast.success(`Duplicated folder "${folderPath}"`);
      return;
    }
    const res = await apiFetch(`/api/projects/${project.id}/asset-folders/duplicate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: project.revision ?? 0, folderPath }),
    });
    const data = await res.json();
    if (res.ok && data.project) {
      onUpdateProject(data.project);
      toast.success(`Duplicated folder to "${data.targetFolder}"`);
    }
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
      const nextBindings = [...(selectedNode.assetBindings ?? [])];
      for (const aid of resolvedSelectedAssetIds) {
        if (!nextBindings.some((b) => b.assetId === aid)) {
          nextBindings.push({ assetId: aid });
        }
      }
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${selectedNode.id}/asset-bindings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: project.revision ?? 0,
          assetBindings: nextBindings,
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) {
        onUpdateProject(data.project);
        toast.success(
          `Bound ${resolvedSelectedAssetIds.length} asset${resolvedSelectedAssetIds.length === 1 ? '' : 's'} to ${selectedNode.title}`,
        );
        clearSelection();
      }
    } finally {
      setBindingBulk(false);
    }
  };

  const setDragPayload = (e: React.DragEvent, ids: string[]) => {
    if (ids.length === 0) {
      e.preventDefault();
      return;
    }
    if (ids.length > 1) {
      e.dataTransfer.setData('application/x-shotgraph-assets', JSON.stringify(ids));
    } else {
      e.dataTransfer.setData('application/x-shotgraph-asset', ids[0]);
    }
    e.dataTransfer.effectAllowed = 'copyMove';
  };

  const extractDraggedAssetIds = (e: React.DragEvent): string[] => {
    const multiJson = e.dataTransfer.getData('application/x-shotgraph-assets');
    if (multiJson) {
      try {
        const parsed = JSON.parse(multiJson);
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
      } catch {
        // ignore malformed drag payload
      }
    }
    const single = e.dataTransfer.getData('application/x-shotgraph-asset');
    return single ? [single] : [];
  };

  const renderAssetRow = (asset: ProjectAsset, showFolderSubtitle = false) => {
    const defVar = resolveClientAssetVariant(asset);
    const Icon = CATEGORY_ICON[asset.category] ?? Sparkles;
    const count = usageCount(asset.id);
    const isChecked = selectedIds.has(asset.id);
    const folderLabel = normalizeFolderPath(asset.folder);

    return (
      <div
        key={asset.id}
        draggable
        onDragStart={(e) => {
          const ids = isChecked && resolvedSelectedAssetIds.length > 0 ? resolvedSelectedAssetIds : [asset.id];
          setDragPayload(e, ids);
        }}
        onMouseEnter={() => onHoverAsset?.(asset.id)}
        onMouseLeave={() => onHoverAsset?.(null)}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) {
            e.preventDefault();
            toggleSelectAsset(asset.id);
            return;
          }
          onOpenAsset(asset.id);
        }}
        className={`group flex items-center gap-2 p-2 rounded-xl border cursor-pointer transition ${
          isChecked
            ? 'border-purple-500/60 bg-purple-500/10'
            : 'border-white/10 bg-black/35 hover:border-purple-500/40'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleSelectAsset(asset.id);
          }}
          title="Select for bulk bind or move"
          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
            isChecked
              ? 'bg-purple-600 border-purple-500 text-white'
              : 'border-white/15 bg-black/30 text-transparent opacity-0 group-hover:opacity-100'
          }`}
        >
          <Check className="w-2.5 h-2.5" />
        </button>
        {defVar.media?.mediaUrl ? (
          <img
            src={mediaUrl(project.id, defVar.media.mediaUrl)}
            alt={asset.name}
            className="w-9 h-9 rounded-lg object-cover border border-white/10 shrink-0"
          />
        ) : (
          <div className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4 text-zinc-500" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-zinc-100 truncate">{asset.name}</div>
          <div className="text-[10px] text-zinc-400 capitalize flex items-center gap-1.5 truncate">
            <span>{asset.category}</span>
            <span>·</span>
            <span>{asset.variants.length} var{asset.variants.length === 1 ? '' : 's'}</span>
            {count > 0 && (
              <>
                <span>·</span>
                <span className="text-purple-300">{count} used</span>
              </>
            )}
          </div>
          {showFolderSubtitle && folderLabel && (
            <div className="text-[9px] text-zinc-500 truncate">{folderLabel}</div>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void handleDuplicateAsset(asset);
          }}
          title="Duplicate asset"
          className="p-1 rounded-md text-zinc-500 hover:text-zinc-100 hover:bg-white/10 opacity-0 group-hover:opacity-100 transition shrink-0"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  const hasSelection = selectedIds.size > 0 || selectedFolders.size > 0;

  return (
    <aside className="w-80 max-h-[calc(100vh-6rem)] h-[560px] flex flex-col rounded-2xl border border-white/10 bg-[#0d0e14]/95 backdrop-blur-xl shadow-2xl text-zinc-100 select-none overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-purple-400" />
          <span className="text-xs font-semibold tracking-wide uppercase text-zinc-200">Asset Library</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-zinc-400">{assets.length}</span>
        </div>
        {onClose && (
          <button onClick={onClose} className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="p-2.5 space-y-2 border-b border-white/10">
        <div className="flex items-center gap-1">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search cast, props, sets..."
              className="w-full rounded-lg bg-black/40 border border-white/10 pl-8 pr-2 py-1.5 text-xs focus:outline-none focus:border-purple-500"
            />
          </div>

          <div className="inline-flex items-center rounded-lg bg-black/40 border border-white/10 overflow-hidden shrink-0">
            <button
              type="button"
              onClick={() => setSortAsc((prev) => !prev)}
              title={`Sort by ${SORT_LABELS[sortBy]} (${sortAsc ? 'Ascending' : 'Descending'}) — click to reverse`}
              className="inline-flex items-center gap-1 px-2 py-1.5 hover:bg-white/10 text-[10px] text-zinc-200 transition"
            >
              {sortAsc ? (
                <ArrowUp className="w-3 h-3 text-purple-300" />
              ) : (
                <ArrowDown className="w-3 h-3 text-purple-300" />
              )}
              <span>{SORT_LABELS[sortBy]}</span>
            </button>
            <div className="w-px self-stretch bg-white/10" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  title="Choose sort criteria"
                  className="px-1.5 py-1.5 hover:bg-white/10 text-zinc-400 hover:text-zinc-200 transition flex items-center justify-center"
                >
                  <ChevronDown className="w-3 h-3" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[130px]">
                {SORT_ORDER.map((mode) => (
                  <DropdownMenuItem
                    key={mode}
                    onClick={() => handleSelectSortMode(mode)}
                    className="flex items-center justify-between text-xs"
                  >
                    <span>{SORT_LABELS[mode]}</span>
                    {sortBy === mode && <Check className="w-3 h-3 text-purple-400" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="flex flex-wrap gap-1">
          {CATEGORY_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-2 py-0.5 rounded text-[10px] font-medium transition ${
                tab === t.id
                  ? 'bg-purple-500/25 text-purple-200 border border-purple-500/40'
                  : 'bg-white/5 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 text-[11px] text-zinc-400 pt-0.5 overflow-x-auto">
          <button
            type="button"
            disabled={currentPath === ''}
            onClick={() => {
              const parent = pathSegments.slice(0, -1).join('/');
              setCurrentPath(parent);
            }}
            className="p-0.5 rounded hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none text-zinc-300 shrink-0"
            title="Up one folder"
          >
            <ArrowLeft className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setCurrentPath('')}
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
            className={`px-1 rounded hover:text-white shrink-0 ${
              dropTargetPath === '__root__'
                ? 'bg-purple-500/40 text-white'
                : currentPath === ''
                  ? 'text-zinc-100 font-medium'
                  : ''
            }`}
          >
            Root
          </button>
          {pathSegments.map((seg, idx) => {
            const segPath = pathSegments.slice(0, idx + 1).join('/');
            const isLast = idx === pathSegments.length - 1;
            return (
              <React.Fragment key={segPath}>
                <ChevronRight className="w-3 h-3 text-zinc-600 shrink-0" />
                <button
                  type="button"
                  onClick={() => setCurrentPath(segPath)}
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
                  className={`px-1 rounded truncate max-w-[90px] ${
                    dropTargetPath === segPath
                      ? 'bg-purple-500/40 text-white'
                      : isLast
                        ? 'text-zinc-100 font-medium'
                        : 'hover:text-white'
                  }`}
                >
                  {seg}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {creatingFolder && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateFolder();
            }}
            className="flex items-center gap-1.5 p-2 rounded-xl border border-purple-500/50 bg-purple-500/10"
          >
            <Folder className="w-4 h-4 text-amber-400 shrink-0" />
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
              className="flex-1 min-w-0 bg-transparent text-xs text-zinc-100 focus:outline-none placeholder:text-zinc-500"
            />
            <button
              type="submit"
              className="px-2 py-0.5 rounded bg-purple-600 hover:bg-purple-500 text-[10px] font-medium text-white shrink-0"
            >
              Add
            </button>
          </form>
        )}

        {isSearching ? (
          searchResults.length === 0 ? (
            <p className="text-xs text-zinc-500 text-center py-6">No matching assets.</p>
          ) : (
            searchResults.map((entry) =>
              entry.kind === 'asset' ? renderAssetRow(entry.asset, true) : null,
            )
          )
        ) : directoryEntries.length === 0 ? (
          <p className="text-xs text-zinc-500 text-center py-6">
            {currentPath
              ? 'This folder is empty. Add an asset or subfolder below.'
              : 'No assets yet. Click + New Asset or Folder below.'}
          </p>
        ) : (
          directoryEntries.map((entry) => {
            if (entry.kind === 'asset') {
              return renderAssetRow(entry.asset, false);
            }
            const isFolderChecked = selectedFolders.has(entry.fullPath);
            const folderAssetIds = getFolderAssetIds(entry.fullPath);
            return (
              <div
                key={`folder:${entry.fullPath}`}
                draggable={folderAssetIds.length > 0 || (isFolderChecked && resolvedSelectedAssetIds.length > 0)}
                onDragStart={(e) => {
                  const ids =
                    isFolderChecked && resolvedSelectedAssetIds.length > 0
                      ? resolvedSelectedAssetIds
                      : folderAssetIds;
                  setDragPayload(e, ids);
                }}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) {
                    e.preventDefault();
                    toggleSelectFolder(entry.fullPath);
                    return;
                  }
                  setCurrentPath(entry.fullPath);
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
                className={`group flex items-center gap-2 p-2 rounded-xl border cursor-pointer transition ${
                  dropTargetPath === entry.fullPath
                    ? 'border-purple-400 bg-purple-500/20'
                    : isFolderChecked
                      ? 'border-purple-500/60 bg-purple-500/10'
                      : 'border-white/10 bg-white/[0.03] hover:border-amber-400/40 hover:bg-white/[0.06]'
                }`}
                title="Click to open · Drag onto a Story/Scene/Shot card to bind children"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSelectFolder(entry.fullPath);
                  }}
                  title="Select folder for bulk bind"
                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                    isFolderChecked
                      ? 'bg-purple-600 border-purple-500 text-white'
                      : 'border-white/15 bg-black/30 text-transparent opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <Check className="w-2.5 h-2.5" />
                </button>
                <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0">
                  <Folder className="w-4 h-4 text-amber-400" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-zinc-100 truncate">{entry.name}</div>
                  <div className="text-[10px] text-zinc-400">
                    {entry.count} {entry.count === 1 ? 'item' : 'items'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDuplicateFolder(entry.fullPath, entry.count);
                  }}
                  title="Duplicate folder"
                  className="p-1 rounded-md text-zinc-500 hover:text-zinc-100 hover:bg-white/10 opacity-0 group-hover:opacity-100 transition shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              </div>
            );
          })
        )}
      </div>

      {hasSelection && (
        <div className="px-2.5 py-2 border-t border-white/10 bg-purple-950/25 flex items-center justify-between gap-2">
          <span className="text-[11px] text-purple-200 font-medium">
            {resolvedSelectedAssetIds.length} asset{resolvedSelectedAssetIds.length === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-1.5">
            {selectedNode && resolvedSelectedAssetIds.length > 0 && (
              <button
                type="button"
                onClick={() => void handleBulkBind()}
                disabled={bindingBulk}
                className="flex items-center gap-1 px-2 py-1 rounded bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-[10px] font-medium text-white"
              >
                <Link2 className="w-3 h-3" />
                Bind to {selectedNode.title}
              </button>
            )}
            <button
              type="button"
              onClick={clearSelection}
              className="px-1.5 py-1 rounded bg-white/5 hover:bg-white/10 text-[10px] text-zinc-300"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      <div className="p-2.5 border-t border-white/10 flex gap-1.5">
        <button
          onClick={() => void handleCreateAsset()}
          disabled={creating}
          className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 py-1.5 text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> New Asset
        </button>
        <button
          type="button"
          onClick={() => setCreatingFolder((v) => !v)}
          title="New Folder"
          className="flex items-center justify-center gap-1 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-zinc-200"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          Folder
        </button>
      </div>
    </aside>
  );
};
