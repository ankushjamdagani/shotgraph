import type { ReactNode } from "react";

export function RoomLayout({
  picture,
  tray,
  fields,
  action,
}: {
  picture: ReactNode;
  tray: ReactNode;
  fields: ReactNode;
  action: ReactNode;
}) {
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] overflow-y-auto min-[900px]:grid-cols-[minmax(0,1fr)_360px] min-[900px]:grid-rows-1">
      <div className="flex min-w-0 flex-col bg-canvas">
        <div className="relative min-h-80 flex-1 overflow-hidden min-[900px]:min-h-0">
          {picture}
        </div>
        {tray && (
          <div className="shrink-0 border-t border-subtle bg-surface p-3">
            {tray}
          </div>
        )}
      </div>
      <div className="flex flex-col border-subtle min-[900px]:min-h-0 min-[900px]:border-l">
        <div className="flex-1 space-y-5 p-5 text-sm min-[900px]:overflow-y-auto">
          {fields}
        </div>
        <div className="space-y-2 border-t border-subtle p-4 text-sm">
          {action}
        </div>
      </div>
    </div>
  );
}
