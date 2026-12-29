import { useRef, type ReactNode } from 'react';
import { Activity, CircleDot, Compass, HardDrive, History, Images, Moon, MoreHorizontal, Settings, Share, Sun, Users } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { PopoverAnchor, PopoverTrigger } from '../ui/popover';
import type { StudioTheme } from '../ui-ux/ThemeCustomizer';

/** Boxes that open from the menu and hang under its button. */
export type HeaderPanel = 'history' | 'activity' | 'size' | 'system';

const MORE = 'data-header-more';
/** Pass as `onCloseAutoFocus` of a box the menu opened: its item is gone, so the menu's button gets the focus. */
export const backToMore = (event: Event) => {
  const more = document.querySelector<HTMLElement>(`[${MORE}]`);
  if (!more) return;
  event.preventDefault();
  more.focus();
};

/** The button of a status box. In the header it only shows while it has something to say; the menu opens the box anyway. */
export function StatusTrigger({ shown, children }: { shown: boolean; children: ReactNode }) {
  return shown
    ? <PopoverTrigger asChild>{children}</PopoverTrigger>
    : <PopoverAnchor asChild><span aria-hidden="true" className="h-8 w-0" /></PopoverAnchor>;
}

interface Item { label: string; detail?: string; icon: ReactNode; run: () => void; testId?: string; className?: string }

/** Everything of the header that is not needed every minute. */
export function HeaderMore({ onOpenPanel, status, theme, onThemeChange, onOpenGenerations, onOpenSettings, narrow }: {
  onOpenPanel: (panel: HeaderPanel) => void;
  /** Set where no status bar shows these. */
  status?: { activity: string; size?: string; system: string };
  theme: StudioTheme;
  onThemeChange: (theme: StudioTheme) => void;
  onOpenGenerations: () => void;
  onOpenSettings: () => void;
  /** What a narrow header has no room for. */
  narrow: { openCast?: () => void; switchLabel: string; switchWorkspace: () => void; export: () => void };
}) {
  /** A box opened while the menu closes would lose the focus to the menu's button and close again. */
  const next = useRef<(() => void) | undefined>(undefined);
  const light = theme === 'paper-ink';
  const item = ({ label, detail, icon, run, testId, className }: Item) => (
    <DropdownMenuItem key={label} data-testid={testId} className={className} onSelect={() => { next.current = run; }}>
      {icon}<span className="flex-1">{label}</span>{detail && <span className="text-xs tabular-nums text-text-muted">{detail}</span>}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button {...{ [MORE]: '' }} type="button" aria-label="More" title="More"
          className="grid size-8 shrink-0 place-items-center rounded-lg text-text-muted transition-colors duration-fast hover:bg-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus data-[state=open]:bg-hover data-[state=open]:text-text-primary max-md:size-11">
          <MoreHorizontal aria-hidden="true" className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="More" data-preserve-canvas-draft className="w-64"
        onCloseAutoFocus={(event) => {
          const run = next.current;
          next.current = undefined;
          if (!run) return;
          event.preventDefault();
          document.querySelector<HTMLElement>(`[${MORE}]`)?.focus();
          run();
        }}>
        <div className="md:hidden">
          {narrow.openCast && item({ label: 'Cast and places', icon: <Users />, run: narrow.openCast, className: 'sm:hidden' })}
          {item({ label: narrow.switchLabel, icon: <Compass />, run: narrow.switchWorkspace })}
          {item({ label: 'Export', icon: <Share />, run: narrow.export })}
          <DropdownMenuSeparator />
        </div>
        {item({ label: 'History', icon: <History />, run: () => onOpenPanel('history') })}
        {item({ label: 'All generations', icon: <Images />, run: onOpenGenerations })}
        {status && item({ label: 'Activity', detail: status.activity, icon: <Activity />, run: () => onOpenPanel('activity') })}
        {status && item({ label: 'Project folder', detail: status.size, icon: <HardDrive />, run: () => onOpenPanel('size') })}
        {status && item({ label: 'System status', detail: status.system, icon: <CircleDot />, run: () => onOpenPanel('system') })}
        <DropdownMenuSeparator />
        {item({ label: light ? 'Dark theme' : 'Light theme', icon: light ? <Moon /> : <Sun />, testId: 'theme-toggle', run: () => onThemeChange(light ? 'film-lab-mono' : 'paper-ink') })}
        {item({ label: 'Settings', detail: '⌘,', icon: <Settings />, run: onOpenSettings })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
