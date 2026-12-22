import { Camera, Move3d, Sun } from 'lucide-react';
import { Tabs } from 'radix-ui';

export function PrevisTabs({ tab, locked, recording }: { tab: string; locked: boolean; recording: boolean }) {
  return (
    <Tabs.List aria-label="Previs workspace" className="flex shrink-0 items-center gap-1 p-1">
      {(
        [
          ['spline', 'Camera', Camera],
          ['stage', 'Set and people', Move3d],
          ['lighting', 'Light', Sun],
        ] as const
      ).map(([id, label, Icon]) => (
        <Tabs.Trigger
          disabled={recording || (locked && id !== tab)}
          key={id}
          value={id}
          className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs text-text-secondary hover:bg-card hover:text-text-primary disabled:opacity-60 data-[state=active]:bg-card data-[state=active]:font-medium data-[state=active]:text-text-primary"
        >
          <Icon className="size-3.5" />
          {label}
        </Tabs.Trigger>
      ))}
    </Tabs.List>
  );
}
