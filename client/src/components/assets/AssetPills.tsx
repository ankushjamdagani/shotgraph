import React from 'react';
import { Box, MapPin, Sparkles, User } from 'lucide-react';
import type { AssetCategory, FilmProject } from '../../types';
import { resolveClientNodeAssets } from '../../utils/resolveClientAssets';
import { mediaUrl } from '../timeline/productionAssembly';

interface AssetPillsProps {
  project: FilmProject;
  nodeId: string;
  onOpenAsset?: (assetId: string) => void;
}

const CATEGORY_ICON: Record<AssetCategory, React.FC<{ className?: string }>> = {
  character: User,
  prop: Box,
  environment: MapPin,
  product: Sparkles,
};

export const AssetPills: React.FC<AssetPillsProps> = ({ project, nodeId, onOpenAsset }) => {
  const { active } = resolveClientNodeAssets(project, nodeId);
  if (active.length === 0) return null;

  return (
    <div
      className="flex flex-wrap gap-1 mt-1.5 nodrag nopan"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {active.slice(0, 5).map(({ asset, variant }) => {
        const Icon = CATEGORY_ICON[asset.category] ?? Sparkles;
        const thumb = variant.media?.mediaUrl;
        return (
          <button
            key={asset.id}
            type="button"
            onClick={() => onOpenAsset?.(asset.id)}
            title={`${asset.name} (${variant.label})`}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-purple-500/15 border border-purple-500/30 text-[10px] text-purple-200 hover:bg-purple-500/25 transition max-w-[140px]"
          >
            {thumb ? (
              <img
                src={mediaUrl(project.id, thumb)}
                alt={asset.name}
                className="w-3.5 h-3.5 rounded-sm object-cover shrink-0"
              />
            ) : (
              <Icon className="w-3 h-3 text-purple-300 shrink-0" />
            )}
            <span className="truncate font-medium">{asset.name}</span>
            {variant.label !== 'Default' && (
              <span className="text-[9px] text-purple-300/80 truncate">· {variant.label}</span>
            )}
          </button>
        );
      })}
      {active.length > 5 && (
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-zinc-400">
          +{active.length - 5}
        </span>
      )}
    </div>
  );
};
