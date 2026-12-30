import type { CSSProperties, ReactNode } from "react";

/** Big enough for a finger on a phone. */
const TOUCH = "max-sm:[&_button:not([role=switch],[role=checkbox])]:min-h-11 max-sm:[&_summary]:min-h-11";

/** What lies over the picture is dark and light on it in every theme (`on-cover`), and lets a little of it through. */
const OVER_PICTURE = { "--bg-surface": "rgb(9 8 7 / .86)", "--border-subtle": "transparent" } as CSSProperties;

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
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] gap-x-7 overflow-y-auto sm:px-7 min-[900px]:grid-cols-[minmax(0,1fr)_320px] min-[900px]:grid-rows-1">
      <div className="flex min-w-0 flex-col min-[900px]:min-h-0">
        <div className="relative min-h-60 flex-1 overflow-hidden bg-black sm:rounded-lg min-[900px]:min-h-0">
          {picture}
          {bar && <div style={OVER_PICTURE} className="on-cover pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-start justify-center gap-2 p-3 text-text-primary [container-type:inline-size] [&>*]:pointer-events-auto">{bar}</div>}
        </div>
        {playBar && <div className={`shrink-0 py-2 max-sm:px-3 ${TOUCH}`}>{playBar}</div>}
        {tray && (
          <div className={`shrink-0 py-1 empty:hidden max-sm:px-3 ${TOUCH} max-sm:[&_button[aria-label]]:min-w-11`}>
            {tray}
          </div>
        )}
      </div>
      <div className="flex flex-col min-[900px]:min-h-0">
        <div className={`flex-1 space-y-5 py-1 text-sm max-sm:p-4 min-[900px]:-mr-2 min-[900px]:pr-2 min-[900px]:overflow-y-auto ${TOUCH}`}>
          {fields}
        </div>
        <div className={`space-y-2 py-3 text-sm empty:hidden max-sm:px-4 max-sm:border-t max-sm:border-subtle max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:bg-surface ${TOUCH}`}>
          {action}
        </div>
      </div>
    </div>
  );
}
