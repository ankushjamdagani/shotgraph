import { createContext, useContext, type ReactNode } from "react";

/** Big enough for a finger on a phone. */
const TOUCH = "max-sm:[&_button:not([role=switch],[role=checkbox])]:min-h-11 max-sm:[&_summary]:min-h-11";

/** The filmstrip, which every step of the room shows under its picture. */
export const RoomStripContext = createContext<ReactNode>(null);

export function RoomLayout({
  picture,
  bar,
  playBar,
  tray,
  fields,
  action,
}: {
  picture: ReactNode;
  /** Lies over the top of the picture. */
  bar?: ReactNode;
  /** Play and scrub, right under the picture. */
  playBar?: ReactNode;
  tray?: ReactNode;
  fields: ReactNode;
  action: ReactNode;
}) {
  const strip = useContext(RoomStripContext);
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] overflow-y-auto min-[900px]:grid-cols-[minmax(0,1fr)_360px] min-[900px]:grid-rows-1">
      <div className="flex min-w-0 flex-col bg-canvas min-[900px]:min-h-0">
        <div className="relative min-h-60 flex-1 overflow-hidden min-[900px]:min-h-0">
          {picture}
          {bar && <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-start justify-center gap-2 p-3 [&>*]:pointer-events-auto">{bar}</div>}
        </div>
        {playBar && <div className={`shrink-0 bg-canvas px-3 py-2 ${TOUCH}`}>{playBar}</div>}
        {tray && (
          <div className={`shrink-0 border-t border-subtle bg-surface px-3 py-1 empty:hidden ${TOUCH} max-sm:[&_button[aria-label]]:min-w-11`}>
            {tray}
          </div>
        )}
        {strip}
      </div>
      <div className="flex flex-col border-subtle min-[900px]:min-h-0 min-[900px]:border-l">
        <div className={`flex-1 space-y-5 p-5 text-sm max-sm:p-4 min-[900px]:overflow-y-auto ${TOUCH}`}>
          {fields}
        </div>
        <div className={`space-y-2 border-t border-subtle p-4 text-sm empty:hidden max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:bg-surface ${TOUCH}`}>
          {action}
        </div>
      </div>
    </div>
  );
}
