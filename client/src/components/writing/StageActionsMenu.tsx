import React, { useEffect, useId, useRef } from 'react';
import { MoreHorizontal } from 'lucide-react';

interface StageActionsMenuProps {
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}

export const StageActionsMenu: React.FC<StageActionsMenuProps> = ({
  label,
  open,
  onOpenChange,
  children,
}) => {
  const menuId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        onOpenChange(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        onOpenChange(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [open, onOpenChange]);

  return (
    <div
      ref={containerRef}
      data-art-exclusion
      className="relative z-20 flex items-center justify-end"
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-haspopup="dialog"
        onClick={() => onOpenChange(!open)}
        className={`flex size-8 items-center justify-center rounded-full border transition focus-visible:outline-2 focus-visible:outline-focus ${
          open
            ? 'border-subtle bg-surface text-text-primary opacity-100 shadow-sm'
            : 'border-transparent bg-surface text-text-primary opacity-75 [@media(hover:hover)]:opacity-0 group-hover/doc:opacity-100 group-focus-within/doc:opacity-100 focus-visible:opacity-100 hover:border-subtle hover:bg-surface'
        }`}
      >
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={menuId}
          role="dialog"
          aria-label={label}
          className="absolute right-0 top-full z-30 mt-2 w-72 rounded-2xl border border-subtle bg-surface p-3 text-text-primary shadow-2xl"
        >
          {children}
        </div>
      )}
    </div>
  );
};
