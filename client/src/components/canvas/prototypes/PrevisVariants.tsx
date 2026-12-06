import { AlertTriangle, Box, Check, Diamond, Play } from 'lucide-react';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { panels, previsInherits } from './sampleFilm';
import { BlockingPlan, CardFrame, CardMeta, Chips, Field, FrameSketch, HudGroup, InheritsLine, Note, ProtoCard, ProtoHud, TelemetryStrip, UpstreamList } from './primitives';
import type { PrototypeVariant } from './variantTypes';

const panel = panels[1];
const title = '1B · Phone buzzes';

function CameraFields() {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Chips label="Lens (mm)" value="40" options={['24', '32', '40', '50', '75']} />
      <Chips label="Move" value="Push-in" options={['Static', 'Push-in', 'Pull-out', 'Pan', 'Track', 'Crane']} />
      <Field label="Aperture" value="f/2.0" mono />
      <Field label="Camera height" value="1.5 m" mono />
      <Field label="Travel" value="0.4 m" mono />
      <Field label="Duration" value="3.0s @ 24fps" mono />
    </div>
  );
}

function ApproveFooter({ blocked }: { blocked?: boolean }) {
  return (
    <>
      <Button size="sm" variant="quiet">Reset to panel</Button>
      <Button size="sm" className="ml-auto" disabled={blocked}><Check />Approve rehearsal</Button>
    </>
  );
}

/* ============================================================ A · God view */

function GodCard() {
  return (
    <ProtoCard kind="previs" title={title} isStale staleReason="Storyboard 1B frame redrawn after approval"
      body={
        <div className="space-y-2.5">
          <div className="overflow-hidden rounded-lg border border-subtle"><BlockingPlan /></div>
          <TelemetryStrip accent="Push-in spline" items={['40mm · f/2', '3.0s animatic', 'God view']} />
          <InheritsLine from={['Storyboard 1B', 'Scene axis', 'Voice timing']} />
        </div>
      }
    />
  );
}

function GodHud() {
  return (
    <ProtoHud icon={Box} type="Previs" title={title}
      tabs={[
        { value: 'stage', label: 'Staging', content: (
          <>
            <div className="overflow-hidden rounded-lg border border-subtle"><BlockingPlan /></div>
            <HudGroup title="Blocking" hint="owned here">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Mara mark" value="B · under lamp, faces cam-left 20°" span />
                <Field label="Props" value="Phone, right hand" />
                <Field label="Extras" value="None" />
              </div>
            </HudGroup>
          </>
        ) },
        { value: 'camera', label: 'Camera', content: <CameraFields /> },
        { value: 'context', label: 'Context', content: (
          <>
            <HudGroup title="From upstream" hint="read-only"><UpstreamList items={previsInherits} /></HudGroup>
            <Note>The 180° axis comes from Scene and is drawn as a hard line; the camera cannot be placed across it.</Note>
          </>
        ) },
      ]}
      footer={<ApproveFooter />}
    />
  );
}

/* ====================================================== B · Match the board */

function MatchCard() {
  return (
    <ProtoCard kind="previs" title={title}
      body={
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            {[{ l: 'Board', p: panel }, { l: 'Through lens', p: { ...panel, shotSize: 'MCU' as const, hue: 40 } }].map(({ l, p }) => (
              <figure key={l} className="overflow-hidden rounded-md border border-subtle">
                <FrameSketch panel={p} />
                <figcaption className="px-1.5 py-0.5 text-[10px] text-zinc-400">{l}</figcaption>
              </figure>
            ))}
          </div>
          <CardMeta left={<span className="flex items-center gap-1 text-amber-300"><AlertTriangle className="size-3" />Tighter than board</span>} right="40mm · 3.0s" />
        </div>
      }
    />
  );
}

function MatchHud() {
  return (
    <ProtoHud icon={Box} type="Previs" title={title} footer={<ApproveFooter />} tabs={[
      { value: 'compare', label: 'Compare frames', content: (<>
      <div className="grid grid-cols-2 gap-2">
        <figure className="space-y-1">
          <figcaption className="flex justify-between text-[10px] text-text-muted"><span>Storyboard intent</span><span className="font-mono">locked</span></figcaption>
          <div className="overflow-hidden rounded-lg border border-subtle"><FrameSketch panel={panel} /></div>
          <p className="text-[10px] text-text-muted">MS · Eye level · eyeline down</p>
        </figure>
        <figure className="space-y-1">
          <figcaption className="flex justify-between text-[10px] text-text-muted"><span>Rehearsal frame</span><span className="font-mono">0.0s</span></figcaption>
          <div className="overflow-hidden rounded-lg border border-subtle"><FrameSketch panel={{ ...panel, shotSize: 'MCU', hue: 40 }} /></div>
          <p className="text-[10px] text-amber-300">Reads as MCU</p>
        </figure>
      </div>
      <Note tone="warn">Frame is tighter than the board asks for. Widen to 32mm or pull back 0.6 m.</Note>
      </>) },
      { value: 'camera', label: 'Camera', content: <CameraFields /> },
      { value: 'changes', label: 'Revision', content: (
      <HudGroup title="Since last approval">
        <ul className="space-y-1 rounded-lg border border-subtle bg-card p-2.5 text-[11px]">
          <li className="flex items-center gap-2"><AlertTriangle className="size-3 text-amber-400" />Storyboard 1B frame redrawn</li>
          <li className="flex items-center gap-2 text-text-muted"><Check className="size-3" />Camera unchanged</li>
          <li className="flex items-center gap-2 text-text-muted"><Check className="size-3" />Scene blocking unchanged</li>
        </ul>
      </HudGroup>
      ) },
    ]} />
  );
}

/* ====================================================== C · Timed rehearsal */

const keys = [
  { t: 0, label: 'Start push', lane: 'Camera' }, { t: 3, label: 'End push', lane: 'Camera' },
  { t: 0, label: 'At mark B', lane: 'Actor' }, { t: 1.1, label: 'Looks down', lane: 'Actor' },
  { t: 0.4, label: 'Ring', lane: 'Audio' },
];

function Lanes({ compact }: { compact?: boolean }) {
  return (
    <div className={cn('relative rounded-lg border', compact ? 'border-white/[0.08] bg-black/50 p-2' : 'border-subtle bg-card p-2.5')}>
      <div className={cn('mb-1 flex justify-between font-mono text-[9px] tabular-nums text-text-muted', !compact && 'pl-14')}><span>0s</span><span>1s</span><span>2s</span><span>3s</span></div>
      {['Camera', 'Actor', 'Audio'].map((lane) => (
        <div key={lane} className="flex h-5 items-center">
          {!compact && <span className="w-14 font-mono text-[9px] uppercase text-text-muted">{lane}</span>}
          <div className="relative h-full flex-1 border-t border-white/[0.06]">
            {lane === 'Camera' && <div className="absolute inset-x-0 top-1.5 h-2 rounded bg-amber-400/20" />}
            {keys.filter((k) => k.lane === lane).map((k) => (
              <Diamond key={k.label} aria-label={k.label} className={cn('absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2', lane === 'Audio' ? 'fill-sky-400 text-sky-400' : 'fill-amber-300 text-amber-300')} style={{ left: `${(k.t / 3) * 100}%` }} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TimedCard() {
  return (
    <ProtoCard kind="previs" title={title}
      body={
        <div className="space-y-2.5">
          <CardFrame label="Rehearsal approved"><FrameSketch panel={{ ...panel, hue: 40 }} /></CardFrame>
          <Lanes compact />
          <TelemetryStrip accent="Push-in" items={['3.0s', '5 keys', 'POV']} />
        </div>
      }
    />
  );
}

function TimedHud() {
  return (
    <ProtoHud icon={Box} type="Previs" title={title}
      tabs={[
        { value: 'rehearse', label: 'Rehearsal', content: (
          <>
            <div className="overflow-hidden rounded-lg border border-subtle"><FrameSketch panel={{ ...panel, hue: 40 }} /></div>
            <div className="flex items-center gap-2">
              <Button size="icon-sm" variant="secondary" aria-label="Play"><Play /></Button>
              <span className="font-mono text-[11px] tabular-nums text-text-muted">01.12 / 03.00</span>
            </div>
            <HudGroup title="Timing" hint="Audio lane from Voice · locked"><Lanes /></HudGroup>
          </>
        ) },
        { value: 'camera', label: 'Camera', content: <CameraFields /> },
        { value: 'context', label: 'Context', content: <UpstreamList items={previsInherits} /> },
      ]}
      footer={<ApproveFooter />}
    />
  );
}

export const previsVariants: PrototypeVariant[] = [
  { id: 'god', name: 'A · Blocking-first', idea: 'Top-down staging is the card. HUD tabs: Staging (marks) · Camera (lens/move) · Context (locked Storyboard, Scene axis, Voice).', Card: GodCard, Panel: GodHud },
  { id: 'match', name: 'B · Match the board', idea: 'Previs exists to realise the Storyboard frame: board vs lens view side by side, with drift since approval.', Card: MatchCard, Panel: MatchHud },
  { id: 'timed', name: 'C · Timing-first', idea: 'Previs owns time. Keyframe lanes for camera and actor, with the dialogue lane inherited from Voice.', Card: TimedCard, Panel: TimedHud },
];
