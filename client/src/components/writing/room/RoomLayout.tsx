import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { usePhone } from "../../ui/usePhone";
import { Button } from "../../ui/button";

/** Big enough for a finger on a phone. */
const TOUCH = "[&_button:not([role=switch],[role=checkbox],[data-on-track])]:min-h-11 [&_summary]:min-h-11";

/** What lies over the picture is dark and light on it in every theme (`on-cover`), and lets a little of it through. */
const OVER_PICTURE = { "--bg-surface": "rgb(9 8 7 / .86)", "--border-subtle": "transparent" } as CSSProperties;

/** Tools that lie over the picture on a wide page become rows of equal buttons under it. */
const TOOL_ROWS = "[&_[role=group]]:flex [&_[role=group]]:w-full [&_[role=group]]:flex-wrap [&_[role=group]]:gap-1.5 [&_[role=group]]:border-0 [&_[role=group]]:bg-transparent [&_[role=group]]:p-0 [&_[role=group]>span[aria-hidden]]:hidden [&_[role=group]>button]:h-11 [&_[role=group]>button]:flex-1 [&_[role=group]>button]:bg-card [&_[role=group]>button[aria-pressed=true]]:bg-text-primary [&_[role=group]>button[aria-pressed=true]]:text-app";

export interface RoomLayoutProps {
  /** Narrow script column on the left (Plan step). */
  script?: ReactNode;
  picture?: ReactNode;
  /** Camera step: scene list column on the left. */
  scene?: ReactNode;
  /** Camera step: 3D stage filling the centre column above the play bar. */
  stage?: ReactNode;
  /** Camera step: toolbar overlaid on the stage. */
  tools?: ReactNode;
  /** Camera step: the camera's picture and its footer at the top of the right column. */
  corner?: ReactNode;
  /** What can be done with the picture. */
  bar?: ReactNode;
  /** Which of its versions this is. */
  versions?: ReactNode;
  /** A few words about this one, on the picture. */
  badge?: ReactNode;
  /** Play and scrub, right under the picture. */
  playBar?: ReactNode;
  lists?: ReactNode;
  fields: ReactNode;
  /** Two texts under the picture and facts (Plan step). */
  texts?: ReactNode;
  /** Status notes, failures, and alerts at the end of the panel's fields. */
  status?: ReactNode;
  action: ReactNode;
}

export function RoomLayout(props: RoomLayoutProps) {
  return usePhone() ? <PhoneLayout {...props} /> : <WideLayout {...props} />;
}

/** The drawing confirmation can wrap. Keep both the last field and portalled toasts above it. */
function RoomAction({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current!;
    const layout = panel.parentElement!;
    const root = document.documentElement;
    const measure = () => {
      layout.style.setProperty("--action-space", `${panel.offsetHeight + 40}px`);
      const bottom = window.innerHeight - panel.getBoundingClientRect().top;
      root.style.setProperty("--room-toast-bottom", `${panel.offsetHeight ? Math.ceil(bottom) + 16 : 104}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(layout);
    window.addEventListener("resize", measure);
    measure();
    return () => {
      window.removeEventListener("resize", measure);
      observer.disconnect();
      root.style.removeProperty("--room-toast-bottom");
      layout.style.removeProperty("--action-space");
    };
  }, []);
  return <div ref={ref} className={className}>{children}</div>;
}

const FLOATING_ACTION =
  "pointer-events-auto absolute bottom-5 right-5 z-30 flex items-center gap-1 rounded-xl border border-subtle bg-surface p-1.5 shadow-[0_12px_36px_rgb(0_0_0/0.45)] empty:hidden [&_button]:min-h-9 [&_button]:whitespace-nowrap";

function WideLayout({ script, picture, scene, stage, tools, corner, bar, versions, badge, playBar, lists, fields, texts, status, action }: RoomLayoutProps) {
  if (stage !== undefined) {
    return (
      <div className="relative h-full min-h-0 overflow-hidden">
        <div
          className={
            scene
              ? "grid h-full min-h-0 grid-cols-[200px_minmax(0,1fr)_346px] grid-rows-[minmax(0,1fr)_auto] gap-x-5 px-5"
              : !corner && !fields ? "grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)_auto] px-5"
              : "grid h-full min-h-0 grid-cols-[minmax(0,1fr)_346px] grid-rows-[minmax(0,1fr)_auto] gap-x-5 px-5"
          }
        >
          {scene && (
            <div className="row-span-2 min-h-0 overflow-y-auto py-2">
              {scene}
            </div>
          )}
          <div className="relative min-h-0 min-w-0 overflow-hidden rounded-lg bg-black">
            {stage}
            {tools && (
              <div
                style={OVER_PICTURE}
                className="on-cover pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-start justify-between gap-2 p-3 text-text-primary [&>*]:pointer-events-auto"
              >
                {tools}
              </div>
            )}
          </div>
          <div className={scene ? "col-start-2 row-start-2 shrink-0 py-2" : "col-start-1 row-start-2 shrink-0 py-2"}>
            {playBar}
          </div>
          <div className={!corner && !fields ? "hidden" : scene ? "col-start-3 row-span-2 row-start-1 flex min-h-0 flex-col py-2" : "col-start-2 row-span-2 row-start-1 flex min-h-0 flex-col py-2"}>
            {corner && <div className="shrink-0">{corner}</div>}
            <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pb-[var(--action-space,7rem)] pr-1 text-sm">
              {fields}
              {status && <div className="space-y-2 empty:hidden">{status}</div>}
            </div>
          </div>
        </div>
        <RoomAction className={FLOATING_ACTION}>{action}</RoomAction>
      </div>
    );
  }

  if (script) {
    return (
      <div className="relative h-full min-h-0">
        <div className="grid h-full min-h-0 grid-cols-[clamp(270px,23vw,340px)_minmax(0,1fr)] gap-x-8 px-6">
          <div className="min-h-0 overflow-y-auto py-3 pb-[var(--action-space,7rem)] [scrollbar-width:none]">
            {script}
          </div>
          <div className="min-h-0 overflow-y-auto py-4 pb-[var(--action-space,7rem)]">
            <div className="grid min-[900px]:grid-cols-[minmax(240px,max(240px,min(100%,calc((100dvh-370px)*var(--shot-ratio,1.78)))))_minmax(200px,240px)] items-start gap-x-9 gap-y-5">
              <div className="min-w-0">
                <div className="relative aspect-[var(--shot-ratio,1.78)] w-full overflow-hidden rounded-lg bg-black">
                  {picture}
                  {badge && (
                    <div style={OVER_PICTURE} className="on-cover pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start gap-2 p-3 text-text-primary [&>*]:pointer-events-auto">
                      {badge}
                    </div>
                  )}
                </div>
                {(bar || versions) && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    {versions}
                    {bar}
                  </div>
                )}
                {playBar && <div className="mt-2">{playBar}</div>}
              </div>
              <div className="min-w-0 space-y-4 pt-1 text-sm">
                {fields}
                {status && <div className="space-y-2 pt-2 empty:hidden">{status}</div>}
              </div>
            </div>
            {texts && <div className="mt-5 max-w-[calc(max(240px,min(100%,calc((100dvh-370px)*var(--shot-ratio,1.78))))+276px)]">{texts}</div>}
          </div>
        </div>
        <RoomAction className={FLOATING_ACTION}>{action}</RoomAction>
      </div>
    );
  }

  return (
    <div className="relative h-full min-h-0">
      <div className="grid h-full grid-cols-[minmax(0,1fr)] gap-x-7 overflow-y-auto px-7 pb-[var(--action-space,7rem)] min-[900px]:grid-cols-[minmax(0,1fr)_320px] min-[900px]:grid-rows-1 min-[900px]:pb-0">
        <div className={`flex min-w-0 flex-col min-[900px]:min-h-0 ${lists ? "min-[900px]:[container-type:size]" : ""}`}>
          <div className={lists ? "relative min-[900px]:min-h-60 min-[900px]:[container-type:size] min-[900px]:[flex:0_1_calc(100cqw/var(--shot-ratio,1.78))]" : "relative min-h-60 flex-1 overflow-hidden rounded-lg bg-black min-[900px]:min-h-0"}>
            {/* As wide as the column, and smaller when what is under it needs the height. */}
            {lists && <div className="relative aspect-[var(--shot-ratio,1.78)] w-full overflow-hidden rounded-lg min-[900px]:max-w-[calc(100cqh*var(--shot-ratio,1.78))]">{picture}</div>}
            {!lists && picture}
            {(bar || versions || badge) && <div style={OVER_PICTURE} className="on-cover pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-start justify-center gap-2 p-3 text-text-primary [container-type:inline-size] [&>*]:pointer-events-auto">
              {badge && <div className="flex items-start gap-2 empty:hidden [@container_(min-width:900px)]:absolute [@container_(min-width:900px)]:left-3 [@container_(min-width:900px)]:top-3">{badge}</div>}
              {bar}{versions}
            </div>}
          </div>
          {playBar && <div className="shrink-0 py-2">{playBar}</div>}
          {lists && <div className="shrink-0 pb-4">{lists}</div>}
        </div>
        <div className="flex flex-col min-[900px]:min-h-0">
          <div className="flex-1 space-y-5 py-1 pb-[var(--action-space,7rem)] text-sm min-[900px]:-mr-2 min-[900px]:pr-2 min-[900px]:overflow-y-auto">
            {fields}
            {status && <div className="space-y-2 empty:hidden">{status}</div>}
          </div>
        </div>
      </div>
      <RoomAction className={FLOATING_ACTION}>{action}</RoomAction>
    </div>
  );
}

/**
 * The picture stays on top while what is under it scrolls, unless the phone is too low for both. While somebody writes,
 * only the picture and what they write in are left; while two pictures are compared, only those.
 */
function PhoneLayout({ script, picture, stage, tools, corner, bar, versions, badge, playBar, lists, fields, texts, status, action }: RoomLayoutProps) {
  const shownPicture = stage ?? picture;
  return (
    <div className="group/phone flex h-full flex-col [@media(max-height:699px)]:block [@media(max-height:699px)]:overflow-y-auto">
      {script && (
        <div className="h-[200px] shrink-0 overflow-y-auto px-2 [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)] group-data-[typing]/room:hidden group-has-[[data-compare]]/phone:hidden">
          {script}
        </div>
      )}
      <div
        data-room-picture
        className={
          lists ? "relative mx-auto aspect-[var(--shot-ratio,1.78)] w-[min(100%,calc(46dvh*var(--shot-ratio,1.78)))] shrink-0 overflow-hidden group-data-[typing]/room:max-h-[38%]" : script
            ? "relative mx-auto mt-3 aspect-[var(--shot-ratio,1.78)] w-[min(calc(100%-32px),calc(46dvh*var(--shot-ratio,1.78)))] has-[[data-compare]]:w-full has-[[data-compare]]:aspect-auto shrink-0 overflow-hidden rounded-lg bg-black group-data-[typing]/room:h-[38%] has-[[data-compare]]:mx-0 has-[[data-compare]]:mt-0 has-[[data-compare]]:h-auto has-[[data-compare]]:max-h-full has-[[data-compare]]:rounded-none has-[[data-compare]]:overflow-y-auto"
            : "relative h-[clamp(200px,calc(100vw/var(--shot-ratio,1.78)),46dvh)] shrink-0 overflow-hidden bg-black group-data-[typing]/room:h-[38%] has-[[data-compare]]:h-auto has-[[data-compare]]:max-h-full has-[[data-compare]]:overflow-y-auto"
        }
      >
        {shownPicture}
        {tools && <div style={OVER_PICTURE} className="on-cover pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-2 text-text-primary [&>*]:pointer-events-auto group-has-[[data-compare]]/phone:hidden">{tools}</div>}
        {versions && <div style={OVER_PICTURE} className="on-cover absolute right-2 top-2 z-20 max-w-[calc(100%-16px)] text-text-primary group-has-[[data-compare]]/phone:hidden">{versions}</div>}
        {badge && <div style={OVER_PICTURE} className="on-cover pointer-events-none absolute bottom-2 left-2 z-20 text-text-primary group-has-[[data-compare]]/phone:hidden">{badge}</div>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [@media(max-height:699px)]:overflow-visible">
        {playBar && <div className={`px-4 pt-2 group-data-[typing]/room:hidden ${TOUCH}`}>{playBar}</div>}
        {corner && <div className={`px-4 pt-2 group-data-[typing]/room:hidden ${TOUCH}`}>{corner}</div>}
        {lists && <div className={`px-4 group-data-[typing]/room:hidden ${TOUCH}`}>{lists}</div>}
        {bar && <div className={`px-4 pt-2 group-data-[typing]/room:hidden group-has-[[data-compare]]/phone:hidden ${TOUCH} ${TOOL_ROWS}`}>{bar}</div>}
        <div data-room-fields className={`space-y-5 p-4 text-sm ${TOUCH}`}>
          {/* Plan is written in its texts. In the other steps the field somebody writes in is among these. */}
          <div className={`space-y-5 group-has-[[data-compare]]/phone:hidden ${texts ? "group-data-[typing]/room:hidden" : ""}`}>{fields}</div>
          {texts}
          {status && <div className="space-y-2 empty:hidden group-data-[typing]/room:hidden group-has-[[data-compare]]/phone:hidden">{status}</div>}
        </div>
      </div>
      <RoomAction className={`sticky bottom-0 z-10 flex shrink-0 items-center gap-2 border-t border-subtle bg-app px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 text-sm empty:hidden group-data-[typing]/room:hidden group-has-[[data-compare]]/phone:hidden [&>button:last-child]:flex-1 [&>button]:h-12 [&>button]:text-sm ${TOUCH}`}>
        {action}
      </RoomAction>
      {/* It only takes the focus away, which puts the keyboard away. */}
      <div className="hidden shrink-0 justify-end border-t border-subtle bg-app px-4 py-2 group-data-[typing]/room:flex">
        <Button className="h-11 px-5 text-sm" onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>Done</Button>
      </div>
    </div>
  );
}
