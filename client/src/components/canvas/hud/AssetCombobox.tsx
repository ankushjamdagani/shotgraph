import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import type { FilmProject, ProjectAsset } from '../../../types';
import { apiJson } from '../../../services/api';
import { toast } from 'sonner';
import { Popover, PopoverAnchor, PopoverContent } from '../../ui/popover';

export interface AssetComboboxProps {
  valueId: string;
  displayValue: string;
  assets: ProjectAsset[];
  category: 'character' | 'environment';
  projectId: string;
  preferStoryId?: string;
  storyFolder?: string;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  onSelect: (asset: ProjectAsset) => void;
  onAssetCreated: (asset: ProjectAsset, updatedProject?: FilmProject) => void;
  onCreatingChange?: (creating: boolean) => void;
}

export const AssetCombobox: React.FC<AssetComboboxProps> = ({
  valueId,
  displayValue,
  assets,
  category,
  projectId,
  preferStoryId,
  storyFolder,
  placeholder,
  ariaLabel,
  className = '',
  onFocus,
  onBlur,
  onSelect,
  onAssetCreated,
  onCreatingChange,
}) => {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [creating, setCreating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectionVersionRef = useRef(0);
  const prevValueIdRef = useRef(valueId);

  useEffect(() => {
    if (prevValueIdRef.current !== valueId) {
      prevValueIdRef.current = valueId;
      selectionVersionRef.current += 1;
    }
  }, [valueId]);

  const selectedAsset = useMemo(
    () => assets.find((asset) => asset.id === valueId),
    [assets, valueId],
  );
  const currentLabel = selectedAsset?.name ?? displayValue;

  const sortedAssets = useMemo(() => {
    const filtered = assets.filter((asset) => asset.category === category);
    return [...filtered].sort((a, b) => {
      if (category === 'character' && preferStoryId) {
        const aInStory = a.storyId === preferStoryId ? 0 : 1;
        const bInStory = b.storyId === preferStoryId ? 0 : 1;
        if (aInStory !== bInStory) return aInStory - bInStory;
      }
      return a.name.localeCompare(b.name);
    });
  }, [assets, category, preferStoryId]);

  const trimmedQuery = query.trim();
  const matchingAssets = useMemo(() => {
    if (!trimmedQuery) return sortedAssets;
    const needle = trimmedQuery.toLowerCase();
    return sortedAssets.filter(
      (asset) =>
        asset.name.toLowerCase().includes(needle) ||
        asset.aliases?.some((alias) => alias.toLowerCase().includes(needle)),
    );
  }, [sortedAssets, trimmedQuery]);

  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return true;
    const needle = trimmedQuery.toLowerCase();
    return sortedAssets.some((asset) => asset.name.trim().toLowerCase() === needle);
  }, [sortedAssets, trimmedQuery]);

  const showCreateOption = Boolean(trimmedQuery) && !hasExactMatch;
  const totalOptions = matchingAssets.length + (showCreateOption ? 1 : 0);

  useEffect(() => {
    if (activeIndex >= totalOptions) {
      setActiveIndex(Math.max(0, totalOptions - 1));
    }
  }, [activeIndex, totalOptions]);

  useEffect(() => {
    if (!open || totalOptions === 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeIndex, totalOptions]);

  const optionIdAt = (idx: number): string | undefined => {
    if (idx < 0 || idx >= totalOptions) return undefined;
    return idx < matchingAssets.length ? `${listboxId}-opt-${idx}` : `${listboxId}-create`;
  };
  const activeOptionId = open ? optionIdAt(activeIndex) : undefined;

  const handleSelectAsset = (asset: ProjectAsset) => {
    selectionVersionRef.current += 1;
    onSelect(asset);
    setQuery('');
    setOpen(false);
  };

  const handleCreateAsset = async () => {
    if (!trimmedQuery || creating) return;
    const startVersion = selectionVersionRef.current;
    setCreating(true);
    onCreatingChange?.(true);
    try {
      const payload: Record<string, unknown> = {
        name: trimmedQuery,
        category,
      };
      if (category === 'character' && preferStoryId) {
        payload.storyId = preferStoryId;
        payload.folder = storyFolder || 'Story';
      } else if (category === 'environment') {
        payload.folder = 'Locations';
      }
      const res = await apiJson<{ success: boolean; asset: ProjectAsset; project?: FilmProject }>(
        `/api/projects/${projectId}/assets`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      onAssetCreated(res.asset, res.project);
      if (selectionVersionRef.current === startVersion) {
        onSelect(res.asset);
        setQuery('');
        setOpen(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to create ${category}`);
    } finally {
      setCreating(false);
      onCreatingChange?.(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (creating) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(0);
      } else if (totalOptions > 0) {
        setActiveIndex((prev) => (prev + 1) % totalOptions);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(Math.max(0, totalOptions - 1));
      } else if (totalOptions > 0) {
        setActiveIndex((prev) => (prev - 1 + totalOptions) % totalOptions);
      }
      return;
    }
    if (e.key === 'Enter') {
      if (!open) return;
      e.preventDefault();
      e.stopPropagation();
      if (activeIndex < matchingAssets.length) {
        handleSelectAsset(matchingAssets[activeIndex]);
      } else if (showCreateOption) {
        void handleCreateAsset();
      }
      return;
    }
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setQuery('');
        setOpen(false);
      }
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setQuery('');
        }
      }}
    >
      <PopoverAnchor asChild>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          disabled={creating}
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          aria-label={ariaLabel}
          value={open ? query : currentLabel}
          placeholder={open ? (currentLabel || placeholder) : placeholder}
          onFocus={() => {
            onFocus?.();
            setQuery('');
            setActiveIndex(0);
            setOpen(true);
          }}
          onBlur={() => {
            onBlur?.();
          }}
          onPointerDown={() => {
            // A click on the already-focused input fires no focus event: open here too.
            if (!open && !creating) {
              setQuery('');
              setActiveIndex(0);
              setOpen(true);
            }
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={className}
        />
      </PopoverAnchor>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={4}
        onOpenAutoFocus={(e) => e.preventDefault()}
        // The input is the anchor, outside the content: clicking it must not dismiss.
        onInteractOutside={(e) => {
          if (e.target instanceof Node && inputRef.current?.contains(e.target)) e.preventDefault();
        }}
        className="w-56 p-1 font-sans text-xs"
      >
        <div id={listboxId} role="listbox" className="max-h-52 overflow-y-auto space-y-0.5">
          {matchingAssets.length === 0 && !showCreateOption && (
            <div className="px-2 py-1.5 text-[11px] text-text-muted">
              Type a name to create a {category === 'character' ? 'character' : 'location'}.
            </div>
          )}
          {matchingAssets.map((asset, idx) => {
            const isSelected = asset.id === valueId;
            const isActive = idx === activeIndex;
            return (
              <button
                key={asset.id}
                ref={(el) => {
                  optionRefs.current[idx] = el;
                }}
                id={`${listboxId}-opt-${idx}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={isSelected}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelectAsset(asset);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition ${
                  isActive ? 'bg-hover text-text-primary' : 'text-text-primary hover:bg-hover'
                }`}
              >
                <span className="truncate font-medium">{asset.name}</span>
                <span className="flex items-center gap-1 shrink-0">
                  {category === 'character' && preferStoryId && asset.storyId === preferStoryId && (
                    <span className="text-[10px] text-text-muted">Story</span>
                  )}
                  {isSelected && <Check className="size-3 text-text-primary" />}
                </span>
              </button>
            );
          })}
          {showCreateOption && (
            <button
              ref={(el) => {
                optionRefs.current[matchingAssets.length] = el;
              }}
              id={`${listboxId}-create`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={false}
              disabled={creating}
              onMouseDown={(e) => {
                e.preventDefault();
                void handleCreateAsset();
              }}
              onMouseEnter={() => setActiveIndex(matchingAssets.length)}
              className={`w-full flex items-center gap-1.5 rounded-md px-2 py-1.5 text-left transition ${
                activeIndex === matchingAssets.length
                  ? 'bg-hover text-text-primary'
                  : 'text-text-primary hover:bg-hover'
              }`}
            >
              <Plus className="size-3 shrink-0" />
              <span className="truncate">
                Create {category === 'character' ? 'character' : 'location'} &ldquo;{trimmedQuery}&rdquo;
              </span>
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};
