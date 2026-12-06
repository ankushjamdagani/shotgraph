import { useState } from 'react';
import { AlertTriangle, Camera, ChevronLeft, ChevronRight, ImageIcon, PanelsTopLeft, Plus, Sparkles } from 'lucide-react';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { beats, film, panels, storyboardInherits, type Panel } from './sampleFilm';
import { CardFrame, CardMeta, Chips, Field, FrameSketch, HudGroup, InheritsLine, Note, ProtoCard, ProtoHud, UpstreamList } from './primitives';
import type { PrototypeVariant } from './variantTypes';

const SHOT_SIZES = ['EWS', 'WS', 'MS', 'MCU', 'CU', 'ECU', 'OTS', 'Insert'];
const ANGLES = ['Eye', 'High', 'Low', 'Dutch'];
const totalSec = panels.reduce((s, p) => s + p.durationSec, 0);
const staleCount = panels.filter((p) => p.status === 'stale').length;
const pad = (n: number) => String(n).padStart(2, '0');

function AnimaticFooter({ at = 4.6 }: { at?: number }) {
  return (
    <div className="space-y-1">
      <div className="h-0.5 overflow-hidden rounded-full bg-subtle"><div className="h-full bg-text-primary" style={{ width: `${(at / totalSec) * 100}%` }} /></div>
      <div className="flex justify-between font-mono text-xs tabular-nums text-text-muted"><span>{at.toFixed(1)}s / {totalSec.toFixed(1)}s</span><span>2.39:1</span></div>
    </div>
  );
}

/** Composition is all Storyboard decides about the camera. Lens/move moved to Previs. */
function CompositionFields({ panel }: { panel: Panel }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Beat" value={panel.beat} span />
      <Chips label="Shot size" value={panel.shotSize} options={SHOT_SIZES} />
      <Chips label="Angle" value={panel.angle} options={ANGLES} />
      <Field label="Subject" value={panel.subject} />
      <Field label="Eyeline" value={panel.eyeline} />
      <Field label="Transition in" value={panel.transition} />
      <Field label="Panel time" value={`${panel.durationSec.toFixed(1)}s`} mono />
    </div>
  );
}

function PanelThumb({ panel, index, active, onClick }: { panel: Panel; index: number; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className={cn('w-28 shrink-0 rounded-lg border bg-card p-1 text-left transition-colors hover:bg-app', active ? 'border-text-primary bg-app' : 'border-subtle')}>
      <span className="relative block overflow-hidden rounded-md border border-subtle">
        <FrameSketch panel={panel} ratio={16 / 9} empty={panel.status === 'empty'} />
        <span className="absolute left-1 top-1 rounded bg-surface/90 px-1 font-mono text-[10px] tabular-nums">{pad(index + 1)}</span>
        {panel.status === 'stale' && <span className="absolute right-1 top-1 grid size-4 place-items-center rounded bg-surface/90"><span className="size-1.5 rounded-full bg-amber-400" /></span>}
        {panel.previs === 'approved' && <span className="absolute right-1 top-1 grid size-4 place-items-center rounded bg-surface/90"><Camera className="size-3" /></span>}
      </span>
      <span className="mt-1 block truncate px-0.5 text-xs font-medium">{panel.label}</span>
      <span className="block px-0.5 font-mono text-[10px] tabular-nums text-text-muted">{panel.durationSec.toFixed(1)}s</span>
    </button>
  );
}

function previsLabel(panel: Panel) {
  return panel.previs === 'approved' ? 'Previs approved' : panel.previs === 'drift' ? 'Previs needs review' : panel.previs === 'draft' ? 'Previs draft' : 'No Previs';
}

/* ======================================================= A · Panel focus */
// Matches today's card: one panel at a time with prev/next; HUD separates owned vs inherited.

function FocusCard() {
  const panel = panels[1];
  return (
    <ProtoCard kind="storyboard" title={film.scene.slug} isStale={staleCount > 0} staleReason="Panel 1C frame older than its composition"
      body={
        <div className="space-y-2.5">
          <CardFrame>
            <FrameSketch panel={panel} />
            {[{ l: 'Previous panel', I: ChevronLeft, c: 'left-2' }, { l: 'Next panel', I: ChevronRight, c: 'right-2' }].map(({ l, I, c }) => (
              <span key={l} aria-label={l} className={`absolute top-2 ${c} z-10 grid size-7 place-items-center rounded-md border border-subtle bg-surface/90 text-text-muted`}><I className="size-4" /></span>
            ))}
          </CardFrame>
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2"><p className="truncate text-sm font-semibold">Panel {panel.label}</p><span className="font-mono text-xs tabular-nums text-text-muted">{panel.durationSec.toFixed(1)}s</span></div>
            <p className="truncate text-xs text-text-muted">{panel.shotSize} · {panel.angle} level · eyeline {panel.eyeline.toLowerCase()}</p>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-text-secondary">{panel.beat}</p>
          </div>
          <InheritsLine from={['Scene', 'Script', 'Look', 'Assets']} />
        </div>
      }
      footer={<AnimaticFooter />}
    />
  );
}

function FocusHud() {
  const [sel, setSel] = useState(1);
  const panel = panels[sel];
  return (
    <ProtoHud icon={PanelsTopLeft} type="Storyboard" title={film.scene.slug}
      tabs={[
        { value: 'panel', label: 'Panel', content: (
          <>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1.5">
              {panels.map((p, i) => <PanelThumb key={p.id} panel={p} index={i} active={i === sel} onClick={() => setSel(i)} />)}
            </div>
            <div className="rounded-lg border border-subtle bg-card">
              <div className="flex items-center gap-2 border-b border-subtle px-3 py-2">
                <span className="font-mono text-[10px] tabular-nums text-text-muted">{pad(sel + 1)}/{pad(panels.length)}</span>
                <span className="text-xs font-semibold">{panel.label}</span>
                <span className="ml-auto text-[10px] text-text-muted">{previsLabel(panel)}</span>
              </div>
              <div className="space-y-3 p-3">
                <div className="overflow-hidden rounded-lg border border-subtle"><FrameSketch panel={panel} empty={panel.status === 'empty'} /></div>
                <CompositionFields panel={panel} />
              </div>
            </div>
          </>
        ) },
        { value: 'context', label: 'Context', content: (
          <>
            <HudGroup title="From upstream" hint="read-only"><UpstreamList items={storyboardInherits} /></HudGroup>
            <Note>Lens, camera move and exact timing are set in Previs. Location and lighting belong to Scene.</Note>
          </>
        ) },
      ]}
      footer={<><Button size="sm" variant="secondary">Import frame</Button><Button size="sm" className="ml-auto"><Sparkles />Draw frame</Button></>}
    />
  );
}

/* ====================================================== B · Contact sheet */

function SheetCard() {
  return (
    <ProtoCard kind="storyboard" title={film.scene.slug}
      body={
        <div className="space-y-2.5">
          <div className="grid grid-cols-3 gap-1">
            {panels.map((p, i) => (
              <div key={p.id} className="relative overflow-hidden rounded-md border border-subtle">
                <FrameSketch panel={p} ratio={16 / 9} empty={p.status === 'empty'} />
                <span className="absolute left-1 top-1 rounded bg-surface/90 px-1 font-mono text-[9px] tabular-nums">{pad(i + 1)}</span>
                {p.status === 'stale' && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-amber-400" />}
              </div>
            ))}
            <div className="grid place-items-center rounded-md border border-dashed border-subtle text-text-muted"><Plus className="size-3.5" /></div>
          </div>
          <CardMeta left={`${panels.length} panels · ${staleCount} outdated`} right={`${totalSec.toFixed(0)}s`} />
        </div>
      }
    />
  );
}

function SheetHud() {
  const [sel, setSel] = useState(3);
  const panel = panels[sel];
  return (
    <ProtoHud icon={PanelsTopLeft} type="Storyboard" title="Contact sheet"
      footer={<><Button size="sm" variant="secondary">Redraw outdated ({staleCount})</Button><Button size="sm" className="ml-auto"><Sparkles />Draw missing (1)</Button></>}>
      <Note>Frames draw from <b className="text-text-primary">Scene</b> lighting and <b className="text-text-primary">Look</b>. Change those upstream; outdated frames are flagged here.</Note>
      <div className="grid grid-cols-3 gap-2">
        {panels.map((p, i) => (
          <button type="button" key={p.id} onClick={() => setSel(i)} className={cn('rounded-lg border bg-card p-1 text-left', i === sel ? 'border-text-primary' : 'border-subtle hover:bg-app')}>
            <span className="relative block overflow-hidden rounded-md"><FrameSketch panel={p} ratio={16 / 9} empty={p.status === 'empty'} />
              {p.status === 'stale' && <AlertTriangle className="absolute right-1 top-1 size-3 text-amber-400" />}
            </span>
            <span className="mt-1 flex justify-between px-0.5 font-mono text-[10px] text-text-muted"><span>{p.label} · {p.shotSize}</span><span>{p.durationSec}s</span></span>
          </button>
        ))}
      </div>
      <HudGroup title={`Panel ${panel.label}`} hint={previsLabel(panel)}><CompositionFields panel={panel} /></HudGroup>
    </ProtoHud>
  );
}

/* ===================================================== C · Beat coverage */

const coverage = (id: string) => panels.filter((p) => p.beatIds.includes(id));

function BeatCard() {
  const covered = beats.filter((b) => coverage(b.id).length).length;
  return (
    <ProtoCard kind="storyboard" title={film.scene.slug}
      body={
        <div className="space-y-2">
          <div className="space-y-1">
            {beats.map((b) => {
              const ps = coverage(b.id);
              return (
                <div key={b.id} className="flex items-center justify-between gap-2 rounded px-1.5 py-1">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className={cn('size-1.5 shrink-0 rounded-full', ps.length ? 'bg-emerald-400' : 'bg-zinc-500')} />
                    <span className="truncate text-[10.5px] text-zinc-200">{b.text}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[9px] tabular-nums text-zinc-500">{ps.map((p) => p.label).join(' ') || '—'}</span>
                </div>
              );
            })}
          </div>
          <CardMeta left="Screenplay coverage" right={`${covered}/${beats.length} beats`} />
        </div>
      }
    />
  );
}

function BeatHud() {
  return (
    <ProtoHud icon={PanelsTopLeft} type="Storyboard" title={film.scene.slug}
      footer={<><span className="text-[11px] text-text-muted">All beats covered</span><Button size="sm" className="ml-auto">Send to Previs</Button></>}>
      <HudGroup title="Screenplay beats" hint="from Script · locked">
        <ul className="space-y-1.5">
          {beats.map((b) => {
            const ps = coverage(b.id);
            return (
              <li key={b.id} className="rounded-lg border border-subtle bg-card p-2">
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 font-mono text-[9px] uppercase text-text-muted">{b.kind}</span>
                  <span className="flex-1 text-[11px] leading-snug">{b.text}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {ps.map((p) => (
                    <span key={p.id} className="inline-flex h-6 items-center gap-1.5 rounded-md border border-subtle bg-app pl-0.5 pr-2">
                      <span className="w-8 overflow-hidden rounded"><FrameSketch panel={p} ratio={16 / 9} empty={p.status === 'empty'} /></span>
                      <span className="font-mono text-[10px]">{p.label} · {p.shotSize}</span>
                    </span>
                  ))}
                  <button type="button" className="inline-flex h-6 items-center gap-1 rounded-md border border-dashed border-subtle px-2 text-[10px] text-text-muted"><Plus className="size-3" />Panel</button>
                </div>
              </li>
            );
          })}
        </ul>
      </HudGroup>
      <Note><ImageIcon className="mr-1 inline size-3" />Panels own composition only. A beat with two panels means two shots in the edit.</Note>
    </ProtoHud>
  );
}

export const storyboardVariants: PrototypeVariant[] = [
  { id: 'focus', name: 'A · Panel focus', idea: 'Closest to today: one panel on the card, HUD splits Panel (owned composition) from Context (locked upstream).', Card: FocusCard, Panel: FocusHud },
  { id: 'sheet', name: 'B · Contact sheet', idea: 'Whole scene at a glance on the card; HUD grid with one inspector, upstream context named in a banner.', Card: SheetCard, Panel: SheetHud },
  { id: 'coverage', name: 'C · Beat coverage', idea: 'Board is organised by screenplay beat, so every scripted moment visibly lands in a panel.', Card: BeatCard, Panel: BeatHud },
];
