import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, Lock, PenLine } from 'lucide-react';
import { cn } from '../../ui/cn';
import { SegmentedControl } from '../../ui/segmented-control';
import { contractById, laneLabels, nodeContracts, type NodeContract, type NodeLane, type NodeTypeId } from './nodeContracts';
import { ProtoCard } from './primitives';
import type { GraphNodeKind } from '../graph/GraphNodeCard';
import { storyboardVariants } from './StoryboardVariants';
import { storyboardStripVariants } from './StoryboardStripVariants';
import { storyboardFormVariants } from './StoryboardFormVariants';
import { previsVariants } from './PrevisVariants';
import { shotVariants } from './ShotVariants';
import type { PrototypeVariant } from './variantTypes';

const variantsByNode: Partial<Record<NodeTypeId, PrototypeVariant[]>> = {
  storyboard: [...storyboardFormVariants, ...storyboardStripVariants, ...storyboardVariants],
  previs: previsVariants,
  shot: shotVariants,
};

const lanes: NodeLane[] = ['direction', 'narrative', 'picture', 'audio', 'finish'];

function ancestry(id: NodeTypeId): NodeContract[] {
  const chain: NodeContract[] = [];
  let current: NodeContract | undefined = contractById[id];
  while (current) {
    chain.unshift(current);
    current = current.parent ? contractById[current.parent] : undefined;
  }
  return chain;
}

/** Spine: the primary hierarchy ending at the selected node. Each step lists what it owns. */
function ContextSpine({ id }: { id: NodeTypeId }) {
  const chain = ancestry(id);
  const roots = id === 'mood' || id === 'look' || id === 'asset' ? [] : nodeContracts.filter((c) => c.lane === 'direction');
  return (
    <div className="rounded-xl border border-subtle bg-surface p-4">
      <div className="mb-3 flex items-center gap-2 text-xs font-semibold">Context reaching {contractById[id].label}
        <span className="font-normal text-text-muted">· each fact has one owner, downstream reads it locked</span>
      </div>
      {roots.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
          <span>Applied globally:</span>
          {roots.map((r) => <span key={r.id} className="inline-flex items-center gap-1 rounded-md border border-subtle px-2 py-0.5"><r.icon className="size-3" />{r.label}</span>)}
        </div>
      )}
      <ol className="flex flex-wrap items-stretch gap-2">
        {chain.map((c, i) => (
          <li key={c.id} className="flex items-stretch gap-2">
            <div className={cn('w-44 rounded-lg border p-2', c.id === id ? 'border-text-primary bg-card' : 'border-subtle')}>
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold"><c.icon className="size-3.5 text-text-muted" />{c.label}
                {c.id !== id && <Lock className="ml-auto size-3 text-text-muted" />}
              </div>
              <ul className="space-y-0.5 text-[11px] text-text-muted">{c.owns.slice(0, 4).map((o) => <li key={o}>· {o}</li>)}</ul>
            </div>
            {i < chain.length - 1 && <ArrowRight className="size-4 self-center text-text-muted" />}
          </li>
        ))}
      </ol>
    </div>
  );
}

function ContractPanel({ c }: { c: NodeContract }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <div className="rounded-xl border border-subtle bg-surface p-4">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold"><PenLine className="size-3.5" />Owns (editable here only)</div>
        <ul className="space-y-1 text-xs">{c.owns.map((o) => <li key={o}>{o}</li>)}</ul>
      </div>
      <div className="rounded-xl border border-dashed border-subtle bg-surface p-4">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold"><Lock className="size-3.5" />Inherits (read-only)</div>
        {c.inherits.length ? <ul className="space-y-1 text-xs text-text-muted">{c.inherits.map((o) => <li key={o}>{o}</li>)}</ul> : <p className="text-xs text-text-muted">Root node — nothing upstream.</p>}
        <div className="mt-3 flex items-center gap-1.5 border-t border-subtle pt-2 text-xs"><ArrowDown className="size-3.5 text-text-muted" />Emits: {c.emits}</div>
      </div>
      <div className={cn('rounded-xl border p-4', c.overlap ? 'border-amber-500/40 bg-amber-500/5' : 'border-subtle bg-surface')}>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold"><AlertTriangle className={cn('size-3.5', c.overlap ? 'text-amber-500' : 'text-text-muted')} />Overlap in current build</div>
        <p className="text-xs leading-relaxed text-text-muted">{c.overlap ?? 'None found.'}</p>
      </div>
    </div>
  );
}

const kindFor: Record<NodeTypeId, GraphNodeKind> = {
  idea: 'idea', mood: 'mood', look: 'look', asset: 'asset', story: 'story', script: 'script', scene: 'scene',
  storyboard: 'storyboard', previs: 'previs', shot: 'shot', take: 'take', voice: 'voice', sound: 'sound',
  motionTake: 'motionTake', motion: 'motion', vfx: 'vfx', video: 'workingCut', export: 'export',
};

/** Baseline card (real chrome) for node types without bespoke variants yet. */
function ContractCard({ c }: { c: NodeContract }) {
  return (
    <ProtoCard kind={kindFor[c.id]} title={`Untitled ${c.label.toLowerCase()}`} hudOpen={false}
      body={
        <div className="space-y-1 rounded-lg border border-white/[0.08] bg-black/65 p-2.5">
          {c.owns.map((o) => (
            <p key={o} className="flex items-center gap-1.5 text-[10.5px] text-zinc-200"><span className="size-1.5 shrink-0 rounded-full bg-zinc-500" />{o}</p>
          ))}
        </div>
      }
    />
  );
}

function VariantStage({ variants }: { variants: PrototypeVariant[] }) {
  const [vid, setVid] = useState(variants[0].id);
  const v = variants.find((x) => x.id === vid) ?? variants[0];
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl label="Variant" value={v.id} onValueChange={setVid} variant="inset"
          options={variants.map((x) => ({ value: x.id, label: x.name }))} />
        <p className="max-w-xl text-xs text-text-muted">{v.idea}</p>
      </div>
      <div className="canvas-dots flex flex-wrap items-start gap-10 rounded-2xl border border-subtle bg-app p-10">
        <figure className="space-y-2">
          <figcaption className="font-mono text-[10px] uppercase tracking-wider text-text-muted">Node card</figcaption>
          <v.Card />
        </figure>
        <figure className="min-w-0 space-y-2">
          <figcaption className="font-mono text-[10px] uppercase tracking-wider text-text-muted">HUD panel</figcaption>
          <v.Panel key={v.id} />
        </figure>
      </div>
    </section>
  );
}

export function NodePrototypesPage({ onClose }: { onClose: () => void }) {
  const [selected, setSelected] = useState<NodeTypeId>('storyboard');
  const contract = contractById[selected];
  const variants = variantsByNode[selected];
  const grouped = useMemo(() => lanes.map((lane) => ({ lane, items: nodeContracts.filter((c) => c.lane === lane) })), []);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-app text-text-primary">
      <aside className="flex w-60 shrink-0 flex-col border-r border-subtle">
        <div className="flex items-center gap-2 border-b border-subtle px-3 py-3">
          <button type="button" onClick={onClose} aria-label="Back to projects" className="grid size-7 place-items-center rounded-md hover:bg-hover"><ArrowLeft className="size-3.5" /></button>
          <div>
            <div className="text-sm font-semibold">Node prototypes</div>
            <div className="text-[11px] text-text-muted">{nodeContracts.length} node types</div>
          </div>
        </div>
        <nav className="flex-1 overflow-auto p-2" aria-label="Node types">
          {grouped.map(({ lane, items }) => (
            <div key={lane} className="mb-3">
              <div className="px-2 pb-1 font-mono text-[10px] uppercase tracking-wider text-text-muted">{laneLabels[lane]}</div>
              {items.map((c) => (
                <button type="button" key={c.id} onClick={() => setSelected(c.id)} aria-current={selected === c.id}
                  className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs', selected === c.id ? 'bg-card font-semibold ring-1 ring-subtle' : 'text-text-muted hover:bg-hover hover:text-text-primary')}>
                  <c.icon className="size-3.5" />{c.label}
                  {variantsByNode[c.id] && <span className="ml-auto rounded bg-hover px-1 font-mono text-[10px]">{variantsByNode[c.id]!.length}</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <main className="min-w-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-[1400px] space-y-6 p-8">
          <header>
            <div className="font-mono text-[10px] uppercase tracking-wider text-text-muted">{laneLabels[contract.lane]}</div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold"><contract.icon className="size-5" />{contract.label}</h1>
          </header>
          <ContextSpine id={selected} />
          <ContractPanel c={contract} />
          {variants ? (
            <VariantStage key={selected} variants={variants} />
          ) : (
            <section className="space-y-2">
              <div className="font-mono text-[10px] uppercase tracking-wider text-text-muted">Baseline card · variants not designed yet</div>
              <ContractCard c={contract} />
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
