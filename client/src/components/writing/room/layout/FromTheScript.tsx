import type { ReactNode } from 'react';

/** The lines a shot covers, under its picture, with the rating and the menu of that picture beside them. */
export function FromTheScript({ lines, children }: { lines: ReadonlyArray<{ id: string; speaker?: string; text: string }>; children?: ReactNode }) {
  return (
    <div className="flex min-h-9 items-start gap-3 text-xs">
      {lines.length > 0 && <>
        <span className="shrink-0 pt-2 text-text-secondary">From the script</span>
        <div className="max-h-20 min-w-0 flex-1 overflow-y-auto pt-1.5 font-screenplay text-sm text-text-primary">
          {lines.map((line) => <p key={line.id} className="whitespace-pre-wrap">{line.speaker && <strong className="mr-2 uppercase">{line.speaker}</strong>}{line.text}</p>)}
        </div>
      </>}
      <div className="ml-auto flex shrink-0 items-center gap-1">{children}</div>
    </div>
  );
}
