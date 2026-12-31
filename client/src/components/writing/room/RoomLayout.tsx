import type { CSSProperties, ReactNode } from "react";
import { usePhone } from "../../ui/usePhone";
import { Button } from "../../ui/button";

/** Big enough for a finger on a phone. */
const TOUCH = "[&_button:not([role=switch],[role=checkbox])]:min-h-11 [&_summary]:min-h-11";

/** What lies over the picture is dark and light on it in every theme (`on-cover`), and lets a little of it through. */
const OVER_PICTURE = { "--bg-surface": "rgb(9 8 7 / .86)", "--border-subtle": "transparent" } as CSSProperties;

/** Tools that lie over the picture on a wide page become rows of equal buttons under it. */
const TOOL_ROWS = "[&_[role=group]]:flex [&_[role=group]]:w-full [&_[role=group]]:flex-wrap [&_[role=group]]:gap-1.5 [&_[role=group]]:border-0 [&_[role=group]]:bg-transparent [&_[role=group]]:p-0 [&_[role=group]>span[aria-hidden]]:hidden [&_[role=group]>button]:h-11 [&_[role=group]>button]:flex-1 [&_[role=group]>button]:bg-card [&_[role=group]>button[aria-pressed=true]]:bg-text-primary [&_[role=group]>button[aria-pressed=true]]:text-app";

export interface RoomLayoutProps {
  picture: ReactNode;
  /** What can be done with the picture. */
  bar?: ReactNode;
  /** Which of its versions this is. */
  versions?: ReactNode;
  /** What there is to know about this shot, behind one icon on the picture. */
  warnings?: ReactNode;
  /** A few words about this one, on the picture. */
  badge?: ReactNode;
  /** Play and scrub, right under the picture. */
  playBar?: ReactNode;
  fields: ReactNode;
  action: ReactNode;
}

export function RoomLayout(props: RoomLayoutProps) {
  return usePhone() ? <PhoneLayout {...props} /> : <WideLayout {...props} />;
}

function WideLayout({ picture, bar, versions, warnings, badge, playBar, fields, action }: RoomLayoutProps) {
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] gap-x-7 overflow-y-auto px-7 min-[900px]:grid-cols-[minmax(0,1fr)_320px] min-[900px]:grid-rows-1">
      <div className="flex min-w-0 flex-col min-[900px]:min-h-0">
        <div className="relative min-h-60 flex-1 overflow-hidden rounded-lg bg-black min-[900px]:min-h-0">
          {picture}
          {(bar || versions || warnings || badge) && <div style={OVER_PICTURE} className="on-cover pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-start justify-center gap-2 p-3 text-text-primary [container-type:inline-size] [&>*]:pointer-events-auto">
            {(warnings || badge) && <div className="flex items-start gap-2 empty:hidden [@container_(min-width:900px)]:absolute [@container_(min-width:900px)]:left-3 [@container_(min-width:900px)]:top-3">{warnings}{badge}</div>}
            {bar}{versions}
          </div>}
        </div>
        {playBar && <div className="shrink-0 py-2">{playBar}</div>}
      </div>
      <div className="flex flex-col min-[900px]:min-h-0">
        <div className="flex-1 space-y-5 py-1 text-sm min-[900px]:-mr-2 min-[900px]:pr-2 min-[900px]:overflow-y-auto">
          {fields}
        </div>
        <div className="space-y-2 py-3 text-sm empty:hidden">
          {action}
        </div>
      </div>
    </div>
  );
}

/**
 * The picture stays on top while what is under it scrolls, unless the phone is too low for both. While somebody writes,
 * only the picture and what they write in are left; while two pictures are compared, only those.
 */
function PhoneLayout({ picture, bar, versions, warnings, badge, playBar, fields, action }: RoomLayoutProps) {
  return (
    <div className="group/phone flex h-full flex-col [@media(max-height:699px)]:block [@media(max-height:699px)]:overflow-y-auto">
      <div data-room-picture className="relative h-[clamp(200px,calc(100vw/var(--shot-ratio,1.78)),46dvh)] shrink-0 overflow-hidden bg-black group-data-[typing]/room:h-[38%] has-[[data-compare]]:h-auto has-[[data-compare]]:max-h-full has-[[data-compare]]:overflow-y-auto">
        {picture}
        {versions && <div style={OVER_PICTURE} className="on-cover absolute right-2 top-2 z-20 max-w-[calc(100%-16px)] text-text-primary group-has-[[data-compare]]/phone:hidden">{versions}</div>}
        {warnings && <div style={OVER_PICTURE} className="on-cover absolute left-2 top-2 z-20 text-text-primary group-has-[[data-compare]]/phone:hidden">{warnings}</div>}
        {badge && <div style={OVER_PICTURE} className="on-cover pointer-events-none absolute bottom-2 left-2 z-20 text-text-primary group-has-[[data-compare]]/phone:hidden">{badge}</div>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [@media(max-height:699px)]:overflow-visible">
        {playBar && <div className={`px-4 pt-2 group-data-[typing]/room:hidden ${TOUCH}`}>{playBar}</div>}
        {bar && <div className={`px-4 pt-2 group-data-[typing]/room:hidden group-has-[[data-compare]]/phone:hidden ${TOUCH} ${TOOL_ROWS}`}>{bar}</div>}
        <div data-room-fields className={`space-y-5 p-4 text-sm group-has-[[data-compare]]/phone:hidden ${TOUCH}`}>
          {fields}
        </div>
      </div>
      <div className={`sticky bottom-0 z-10 shrink-0 space-y-2 border-t border-subtle bg-app px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 text-sm empty:hidden group-data-[typing]/room:hidden group-has-[[data-compare]]/phone:hidden [&>button]:h-12 [&>button]:text-sm ${TOUCH}`}>
        {action}
      </div>
      {/* It only takes the focus away, which puts the keyboard away. */}
      <div className="hidden shrink-0 justify-end border-t border-subtle bg-app px-4 py-2 group-data-[typing]/room:flex">
        <Button className="h-11 px-5 text-sm" onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>Done</Button>
      </div>
    </div>
  );
}
