import React, { useState } from 'react';
import type { AssetCategory, FilmProject } from '../../types';
import { AssetLibraryDrawer, type AssetSortMode } from './AssetLibraryDrawer';
import { AssetStudioModal } from './AssetStudioModal';

export interface AssetPanelProps {
  project: FilmProject;
  activeAssetId: string | null;
  selectedNodeId?: string | null;
  onUpdateProject: (updated: FilmProject) => void;
  onSelectAsset: (assetId: string | null) => void;
  onHoverAsset?: (assetId: string | null) => void;
  onClose: () => void;
}

export const AssetPanel: React.FC<AssetPanelProps> = ({
  project,
  activeAssetId,
  selectedNodeId,
  onUpdateProject,
  onSelectAsset,
  onHoverAsset,
  onClose,
}) => {
  const [libraryPath, setLibraryPath] = useState('');
  const [libraryTab, setLibraryTab] = useState<'all' | AssetCategory>('all');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [librarySortBy, setLibrarySortBy] = useState<AssetSortMode>('name');
  const [librarySortAsc, setLibrarySortAsc] = useState(true);

  const activeAsset = activeAssetId ? project.assets?.[activeAssetId] : undefined;

  return (
    <div className="w-[760px] max-w-[calc(100vw-2rem)] h-[min(560px,calc(100vh-5.5rem))] flex flex-col rounded-2xl border border-subtle bg-surface text-text-primary shadow-dialog overflow-hidden">
      {activeAsset ? (
        <AssetStudioModal
          key={activeAsset.id}
          project={project}
          asset={activeAsset}
          onUpdateProject={onUpdateProject}
          onBack={() => onSelectAsset(null)}
          onClose={onClose}
        />
      ) : (
        <AssetLibraryDrawer
          project={project}
          selectedNodeId={selectedNodeId}
          currentPath={libraryPath}
          onPathChange={setLibraryPath}
          tab={libraryTab}
          onTabChange={setLibraryTab}
          query={libraryQuery}
          onQueryChange={setLibraryQuery}
          sortBy={librarySortBy}
          onSortByChange={setLibrarySortBy}
          sortAsc={librarySortAsc}
          onSortAscChange={setLibrarySortAsc}
          onUpdateProject={onUpdateProject}
          onOpenAsset={(assetId) => onSelectAsset(assetId)}
          onHoverAsset={onHoverAsset}
          onClose={onClose}
        />
      )}
    </div>
  );
};
