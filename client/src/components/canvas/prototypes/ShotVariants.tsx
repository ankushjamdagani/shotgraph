import { useState } from 'react';
import { Camera, ChevronDown, ChevronRight, Lock, Sparkles, Star } from 'lucide-react';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { beats, panels, shotInherits, takes } from './sampleFilm';
import { CardMeta, Chips, Field, FrameSketch, HudGroup, InheritsLine, Note, ProtoCard, ProtoHud, UpstreamList } from './primitives';
import type { PrototypeVariant } from './variantTypes';

const panel = panels[1];
const title = '1B · Phone buzzes';
const preferred = takes.find((t) => t.preferred)!;
const facts = shotInherits.reduce((n, g) => n + g.items.length, 0);

function LockedCamera() {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-subtle bg-card px-2.5 py-1.5 font-mono text-[11px]">
      <Lock className="size-3 text-text-muted" /><span className="flex-1">40mm · f/2 · push 0.4 m · 3.0s · 2.39:1</span><span className="text-[10px] text-text-muted">Previs</span>
    </div>
  );
}

function GenerationFields() {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Model" value="Wan 2.2 · image to video" />
      <Field label="Workflow" value="i2v-ref-frame.json" mono />
      <Chips label="Variation" value="New seed" options={['Keep seed', 'New seed', 'Batch ×3']} />
      <Field label="Action wording" value="She stops under the lamp, phone buzzing in her hand; rain catches the light." span />
    </div>
  );
}

function ShotCardBody({ children }: { children: React.ReactNode }) {
  return <div className="space-y-2.5">{children}</div>;
}

/* ============================================================== A · Brief */

function BriefCard() {
  return (
    <ProtoCard kind="shot" title={title}
      body={
        <ShotCardBody>
          <figure className="overflow-hidden rounded-md border border-white/10 bg-black">
            <FrameSketch panel={panel} ratio={16 / 9} />
            <figcaption className="px-2 py-1 text-xs text-zinc-300">Storyboard reference</figcaption>
          </figure>
          <p className="line-clamp-2 text-xs leading-relaxed text-zinc-200">She stops under the lamp, phone buzzing in her hand.</p>
          <InheritsLine from={[`${facts} facts`, 'Previs camera', 'Scene', 'Look']} />
          <CardMeta left="Ready to generate" right="0 takes" />
        </ShotCardBody>
      }
    />
  );
}

function BriefHud() {
  const [open, setOpen] = useState<string[]>(['Previs']);
  const toggle = (g: string) => setOpen((o) => (o.includes(g) ? o.filter((x) => x !== g) : [...o, g]));
  return (
    <ProtoHud icon={Camera} type="Shot" title={title}
      tabs={[
        { value: 'generate', label: 'Generate', content: (
          <>
            <div className="flex items-center justify-between text-xs"><span>Approved rehearsal linked</span><Button size="sm" variant="quiet">Open Previs</Button></div>
            <HudGroup title="Owned by Shot"><GenerationFields /></HudGroup>
            <HudGroup title="Brief context" hint={`${facts} facts · nearest owner first`}>
              <div className="space-y-1.5">
                {shotInherits.map((g) => (
                  <div key={g.group} className="rounded-lg border border-subtle bg-card">
                    <button type="button" onClick={() => toggle(g.group)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-[11px]">
                      {open.includes(g.group) ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                      <span className="font-medium">{g.group}</span><span className="text-text-muted">{g.items.length}</span>
                      <Lock className="ml-auto size-3 text-text-muted" />
                    </button>
                    {open.includes(g.group) && <div className="px-2 pb-2"><UpstreamList items={g.items} /></div>}
                  </div>
                ))}
              </div>
            </HudGroup>
          </>
        ) },
        { value: 'prompt', label: 'Prompt', content: (
          <>
            <Note>Compiled from the brief. Edit the inputs above or upstream, not this text.</Note>
            <pre className="whitespace-pre-wrap rounded-lg border border-subtle bg-app p-3 font-mono text-[10.5px] leading-relaxed text-text-muted">
{`camera  40mm, f/2, slow push-in 0.4m, eye level, MS, 2.39:1
subject Mara (Scrubs v2), coat soaked, phone in right hand
action  She stops under the lamp, phone buzzing; rain catches the light.
set     Iron footbridge, puddled deck · 3am drizzle, low fog
light   Single sodium lamp camera-left, cool bounce off water
look    Sodium-vapour night, 35mm grain, crushed teal shadows
tone    Quiet ache, withheld warmth
ref     storyboard 1B frame`}
            </pre>
          </>
        ) },
        { value: 'takes', label: 'Takes (3)', content: <p className="text-text-muted">See variant B for take review.</p> },
      ]}
      footer={<Button size="sm" className="ml-auto"><Sparkles />Generate Shot</Button>}
    />
  );
}

/* ========================================================== B · Takes reel */

function TakesCard() {
  return (
    <ProtoCard kind="shot" title={title} isStale staleReason="Scene lighting changed after Take 1"
      body={
        <ShotCardBody>
          <div className="relative overflow-hidden rounded-md bg-black">
            <FrameSketch panel={{ ...panel, hue: preferred.hue }} ratio={16 / 9} />
            <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-zinc-200"><Star className="size-2.5 fill-amber-300 text-amber-300" />{preferred.label}</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {takes.map((t) => (
              <div key={t.id} className={cn('relative overflow-hidden rounded border', t.preferred ? 'border-indigo-400/70' : 'border-white/10')}>
                <FrameSketch panel={{ ...panel, hue: t.hue }} ratio={16 / 9} className={cn(t.stale && 'opacity-40')} />
                {t.stale && <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-amber-400" />}
              </div>
            ))}
          </div>
          <CardMeta left="Rehearsal approved" right={`${takes.length} takes`} />
        </ShotCardBody>
      }
    />
  );
}

function TakesHud() {
  const [sel, setSel] = useState('t1');
  const take = takes.find((t) => t.id === sel)!;
  return (
    <ProtoHud icon={Camera} type="Shot" title={title}
      tabs={[
        { value: 'takes', label: `Takes (${takes.length})`, content: (
          <>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {takes.map((t) => (
                <Button key={t.id} size="sm" variant="secondary" aria-pressed={sel === t.id} onClick={() => setSel(t.id)}
                  className={cn(sel === t.id && 'border-text-primary')}>
                  {t.label}{t.preferred ? ' · Preferred' : ''}{t.stale ? ' · Outdated' : ''}
                </Button>
              ))}
            </div>
            <div className="overflow-hidden rounded-md bg-black"><FrameSketch panel={{ ...panel, hue: take.hue }} ratio={16 / 9} /></div>
            {take.stale && <Note tone="warn">Outdated: Scene lighting changed after this take. Regenerate to pick it up — the change is made on the Scene node, not here.</Note>}
            <HudGroup title="Provenance">
              <dl className="grid grid-cols-[80px_1fr] gap-y-1 rounded-lg border border-subtle bg-card p-2.5 text-[11px]">
                <dt className="text-text-muted">Model</dt><dd>{take.model}</dd>
                <dt className="text-text-muted">Seed</dt><dd className="font-mono">{take.seed}</dd>
                <dt className="text-text-muted">Brief</dt><dd className="font-mono">{take.stale ? '#a91f · outdated' : '#c04e · current'}</dd>
                <dt className="text-text-muted">Note</dt><dd>{take.note}</dd>
              </dl>
            </HudGroup>
          </>
        ) },
        { value: 'generate', label: 'Generate', content: (<><LockedCamera /><GenerationFields /></>) },
      ]}
      footer={<><Button size="sm" variant="quiet">Prefer take</Button><Button size="sm" variant="secondary">Archive</Button><Button size="sm" className="ml-auto">Use in timeline</Button></>}
    />
  );
}

/* ========================================================= C · Performance */

function PerformanceCard() {
  return (
    <ProtoCard kind="shot" title={title}
      body={
        <ShotCardBody>
          <div className="space-y-1">
            {beats.slice(0, 4).map((b) => (
              <div key={b.id} className="flex items-center gap-1.5 rounded px-1.5 py-1">
                <span className={cn('size-1.5 shrink-0 rounded-full', b.id === 'b2' ? 'bg-indigo-400' : 'bg-zinc-600')} />
                <span className={cn('truncate text-[10.5px]', b.id === 'b2' ? 'text-zinc-100' : 'text-zinc-500')}>{b.text}</span>
              </div>
            ))}
          </div>
          <CardMeta left="1 beat performed" right="3.0s" />
        </ShotCardBody>
      }
    />
  );
}

function PerformanceHud() {
  const [picked, setPicked] = useState<string[]>(['b2']);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <ProtoHud icon={Camera} type="Shot" title={title}
      tabs={[
        { value: 'perform', label: 'Performance', content: (
          <>
            <HudGroup title="Beats this shot performs" hint="from Script · select only">
              <ul className="space-y-1">
                {beats.map((b) => (
                  <li key={b.id}>
                    <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-subtle bg-card px-2.5 py-1.5">
                      <input type="checkbox" checked={picked.includes(b.id)} onChange={() => toggle(b.id)} className="mt-0.5" />
                      <span className="font-mono text-[9px] uppercase text-text-muted">{b.kind}</span>
                      <span className="text-[11px] leading-snug">{b.text}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </HudGroup>
            {picked.includes('b4') && <Note tone="warn">“Not tonight.” is already covered by panel 1D. Selecting it here duplicates it in the edit.</Note>}
            <LockedCamera />
          </>
        ) },
        { value: 'generate', label: 'Generate', content: (<><GenerationFields /><HudGroup title="Set & look" hint="locked"><UpstreamList items={[...shotInherits[2].items.slice(0, 3), ...shotInherits[5].items]} /></HudGroup></>) },
      ]}
      footer={<><span className="text-[11px] text-text-muted">{picked.length} beat(s) · 3.0s</span><Button size="sm" className="ml-auto"><Sparkles />Generate Shot</Button></>}
    />
  );
}

export const shotVariants: PrototypeVariant[] = [
  { id: 'brief', name: 'A · Context brief', idea: 'Shot is a compiler: every upstream owner is a collapsible group feeding a visible prompt. Shot owns only model, variation and action wording.', Card: BriefCard, Panel: BriefHud },
  { id: 'takes', name: 'B · Takes reel', idea: 'Review-first. Takes carry provenance; outdated takes name the upstream node that changed.', Card: TakesCard, Panel: TakesHud },
  { id: 'performance', name: 'C · Performance', idea: 'Shot chooses which screenplay beats it performs and warns when another panel already covers them.', Card: PerformanceCard, Panel: PerformanceHud },
];
