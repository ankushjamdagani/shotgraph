import React, { useEffect } from 'react';
import { PanelLeftClose, BookOpen, FileText, Lightbulb } from 'lucide-react';
export interface OutlineItem {
  id: string;
  label: string;
  meta?: string;
  depth?: number;
  production?: boolean;
  kind?: 'story' | 'script' | 'idea';
  active?: boolean;
  onSelect: () => void;
}

interface WritingSidebarProps {
  open: boolean;
  onClose: () => void;
  outlineTitle: string;
  outlineItems: OutlineItem[];
}

export const WritingSidebar: React.FC<WritingSidebarProps> = ({
  open,
  onClose,
  outlineTitle,
  outlineItems,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close outline drawer"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity"
      />

      {/* Drawer */}
      <aside
        data-art-exclusion
        aria-label="Writing outline and variants"
        className="relative z-10 flex h-full w-[340px] max-w-[85vw] flex-col border-r border-subtle bg-surface text-text-primary shadow-2xl"
      >
        <div className="flex h-14 items-center justify-between border-b border-subtle px-5">
          <span className="text-sm font-medium text-text-primary">Outline</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close outline"
            title="Close outline"
            className="flex size-8 items-center justify-center rounded-lg text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-white"
          >
            <PanelLeftClose className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 space-y-6">
          {/* Contextual Outline */}
          <section className="space-y-2">
            <h2 className="px-2 text-xs font-medium text-text-muted">{outlineTitle}</h2>

            {outlineItems.length > 0 ? (
              <ul className="space-y-0.5">
                {outlineItems.map((item) => (
                  <li
                    key={item.id}
                    className={item.depth ? 'border-l border-subtle pl-2' : 'mt-2'}
                    style={{ marginLeft: (item.depth ?? 0) * 14 }}
                  >
                    <button
                      type="button"
                      aria-current={item.active || undefined}
                      onClick={() => {
                        item.onSelect();
                        onClose();
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-white ${
                        item.active
                          ? 'bg-white/[0.08] text-text-primary font-medium'
                          : 'text-text-muted hover:bg-white/[0.05] hover:text-text-primary'
                      }`}
                    >
                      {item.kind === 'idea' && <Lightbulb className="size-4 shrink-0" />}
                      {item.kind === 'story' && <BookOpen className="size-4 shrink-0" />}
                      {item.kind === 'script' && <FileText className="size-4 shrink-0" />}
                      <span className="flex-1 truncate" title={item.label}>
                        {item.label}
                      </span>
                      {item.production && <span className="text-[11px] text-text-primary">Active</span>}
                      {item.meta && (
                        <span className="shrink-0 text-xs tabular-nums text-text-muted">{item.meta}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-2 text-xs text-text-muted">No items yet.</p>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};
