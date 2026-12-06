import type { ReactNode } from 'react';
import { Tabs } from 'radix-ui';
import { Lock, X, type LucideIcon } from 'lucide-react';
import { cn } from '../../ui/cn';
import { GraphNodeCard, type GraphNodeKind } from '../graph/GraphNodeCard';
import type { ContextItem, Panel } from './sampleFilm';

const noop = () => {};

/* ------------------------------------------------------------------ cards */

/** Real canvas card chrome; prototypes only vary the body/footer content. */
export function ProtoCard({
  kind, title, body, footer, versionLabel = 'v1', isStale, staleReason, hudOpen = true, width,
}: {
  kind: GraphNodeKind; title: string; body: ReactNode; footer?: ReactNode; versionLabel?: string;
  isStale?: boolean; staleReason?: string; hudOpen?: boolean; width?: number;
}) {
  return (
    <GraphNodeCard
      kind={kind}
      title={title}
      versionLabel={versionLabel}
      isHudOpen={hudOpen}
      onEdit={noop}
      onBranch={kind === 'storyboard' ? noop : undefined}
      onDelete={noop}
      isStale={isStale}
      staleReason={staleReason}
      onResyncStale={isStale ? noop : undefined}
      width={width}
      body={body}
      footer={footer}
    />
  );
}

/** Image slot used by real Storyboard/Shot bodies (h-32, bg-app). */
export function CardFrame({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="relative grid h-32 place-items-center overflow-hidden rounded-lg border border-subtle bg-app">
      <div className="absolute inset-0 grid place-items-center">{children}</div>
      {label && <span className="absolute bottom-2 left-2 rounded bg-surface px-1.5 py-0.5 text-xs text-text-primary">{label}</span>}
    </div>
  );
}

/** Telemetry strip as used on the real Previs card. */
export function TelemetryStrip({ items, accent }: { items: string[]; accent?: string }) {
  return (
    <div className="flex items-center justify-between gap-1.5 rounded-lg border border-white/[0.08] bg-black/50 px-2.5 py-1.5 font-mono text-[9px] uppercase text-zinc-400">
      {accent && <span className="font-semibold text-amber-300">{accent}</span>}
      {items.map((item, i) => (
        <span key={item} className="flex items-center gap-1.5">{(accent || i > 0) && <span>·</span>}<span className="text-zinc-300">{item}</span></span>
      ))}
    </div>
  );
}

/** Small "inherits from" line in muted card text. */
export function InheritsLine({ from }: { from: string[] }) {
  return (
    <p className="flex items-center gap-1 truncate text-[10px] text-zinc-500">
      <Lock className="size-2.5 shrink-0" />Inherits {from.join(' · ')}
    </p>
  );
}

export function CardMeta({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[11px] text-zinc-300">
      <span className="min-w-0 truncate">{left}</span>
      {right !== undefined && <span className="shrink-0 tabular-nums">{right}</span>}
    </div>
  );
}

/* -------------------------------------------------------------------- HUD */

export function ProtoHud({
  icon: Icon, type, title, version = 'v1', tabs, children, footer, width = 460,
}: {
  icon: LucideIcon; type: string; title: string; version?: string;
  tabs?: { value: string; label: string; content: ReactNode }[];
  children?: ReactNode; footer?: ReactNode; width?: number;
}) {
  return (
    <div className="flex max-h-[720px] min-h-0 max-w-full flex-col overflow-hidden rounded-2xl border border-subtle bg-surface text-text-primary shadow-2xl" style={{ width }}>
      <div className="flex shrink-0 items-center justify-between border-b border-subtle px-4 pb-2.5 pt-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex size-6 shrink-0 items-center justify-center rounded-md border border-subtle bg-card"><Icon className="size-3.5" /></div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5"><span className="text-xs font-semibold">{type}</span><span className="font-mono text-[10px] text-text-muted">{version}</span></div>
            <h2 className="truncate text-sm font-semibold" title={title}>{title}</h2>
          </div>
        </div>
        <button type="button" title="Close" className="rounded-md p-1 text-text-muted transition hover:bg-card hover:text-text-primary"><X className="size-3.5" /></button>
      </div>
      {tabs ? (
        <Tabs.Root defaultValue={tabs[0].value} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Tabs.List aria-label={`${type} workspace`} className="flex shrink-0 gap-4 border-b border-subtle px-4">
            {tabs.map((t) => (
              <Tabs.Trigger key={t.value} value={t.value} className="border-b-2 border-transparent px-1 py-2 text-xs text-text-muted data-[state=active]:border-focus data-[state=active]:text-text-primary">{t.label}</Tabs.Trigger>
            ))}
          </Tabs.List>
          {tabs.map((t) => (
            <Tabs.Content key={t.value} value={t.value} className="min-h-0 space-y-3 overflow-y-auto p-4 text-xs">{t.content}</Tabs.Content>
          ))}
        </Tabs.Root>
      ) : (
        <div className="min-h-0 space-y-3 overflow-y-auto p-4 text-xs">{children}</div>
      )}
      {footer && <div className="flex shrink-0 items-center gap-2 border-t border-subtle px-4 py-3">{footer}</div>}
    </div>
  );
}

export function HudGroup({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold">{title}</h3>
        {hint && <span className="text-[10px] text-text-muted">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/** Read-only inherited context: compact rows inside a bordered card, source named in mono. */
export function UpstreamList({ items }: { items: ContextItem[] }) {
  return (
    <ul className="divide-y divide-subtle rounded-lg border border-subtle bg-card">
      {items.map((item) => (
        <li key={item.owner + item.label} className="grid grid-cols-[72px_1fr_auto] items-start gap-2 px-2.5 py-1.5">
          <span className="text-[10px] text-text-muted">{item.label}</span>
          <span className="text-[11px] leading-snug">{item.value}</span>
          <span className="flex items-center gap-1 font-mono text-[10px] text-text-muted"><Lock className="size-2.5" />{item.owner}</span>
        </li>
      ))}
    </ul>
  );
}

export function Field({ label, value, mono, span }: { label: string; value: string; mono?: boolean; span?: boolean }) {
  return (
    <label className={cn('block', span && 'col-span-2')}>
      <span className="text-[10px] text-text-muted">{label}</span>
      <div className={cn('mt-1 flex min-h-7 items-center rounded-lg border border-subtle bg-app px-2.5 py-1 text-[11px]', mono && 'font-mono')}>{value}</div>
    </label>
  );
}

export function Chips({ label, value, options, span = true }: { label: string; value: string; options: string[]; span?: boolean }) {
  return (
    <div className={cn(span && 'col-span-2')}>
      <span className="text-[10px] text-text-muted">{label}</span>
      <div className="mt-1 flex flex-wrap gap-1">
        {options.map((o) => (
          <span key={o} className={cn('inline-flex h-6 items-center rounded-md border px-2 font-mono text-[10px]', o === value ? 'border-text-primary bg-app text-text-primary' : 'border-subtle text-text-muted')}>{o}</span>
        ))}
      </div>
    </div>
  );
}

export function Note({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'warn' }) {
  return (
    <p className={cn('rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed', tone === 'warn' ? 'border-amber-500/30 bg-amber-500/10 text-amber-300' : 'border-subtle bg-card text-text-muted')}>{children}</p>
  );
}

/* --------------------------------------------------------------- sketches */

const figureScale: Record<Panel['shotSize'], number> = { EWS: 0.18, WS: 0.42, MS: 0.85, MCU: 1.2, CU: 1.7, ECU: 2.6, OTS: 1.1, Insert: 0 };

/** Placeholder for a storyboard frame image (stands in for generated media). */
export function FrameSketch({ panel, ratio = 2.39, className, empty }: { panel: Pick<Panel, 'shotSize' | 'hue' | 'angle'>; ratio?: number; className?: string; empty?: boolean }) {
  const w = 240, h = Math.round(w / ratio);
  const s = figureScale[panel.shotSize];
  const horizon = panel.angle === 'High' ? h * 0.32 : panel.angle === 'Low' ? h * 0.78 : h * 0.55;
  const headR = 7 * s, cx = w * 0.56, top = h * 0.9 - 46 * s;
  const id = `g${panel.hue}${panel.shotSize}`;
  if (empty) {
    return <div className={cn('grid w-full place-items-center bg-app text-[10px] text-text-muted', className)} style={{ aspectRatio: ratio }}>No frame yet</div>;
  }
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cn('block w-full', className)} role="img" aria-label={`${panel.shotSize} frame`}>
      <defs>
        <radialGradient id={id} cx="0.25" cy="0.2" r="0.8">
          <stop offset="0" stopColor={`hsl(${panel.hue} 45% 48%)`} />
          <stop offset="1" stopColor="hsl(220 15% 8%)" />
        </radialGradient>
      </defs>
      <rect width={w} height={h} fill={`url(#${id})`} />
      <line x1="0" x2={w} y1={horizon} y2={horizon} stroke="white" strokeOpacity="0.18" />
      {panel.shotSize === 'Insert' ? (
        <g transform={`translate(${w / 2 - 22} ${h / 2 - 30}) rotate(-8 22 30)`}>
          <rect width="44" height="68" rx="6" fill="#0b0b0b" stroke="white" strokeOpacity="0.4" />
          <rect x="4" y="8" width="36" height="46" rx="2" fill={`hsl(${panel.hue} 40% 50%)`} opacity="0.7" />
        </g>
      ) : (
        <g fill="#060606" fillOpacity="0.85">
          <circle cx={cx} cy={top} r={headR} />
          <path d={`M${cx - 14 * s} ${top + headR + 2 * s} q${14 * s} ${-6 * s} ${28 * s} 0 l${4 * s} ${40 * s} h${-36 * s} z`} />
        </g>
      )}
    </svg>
  );
}

/** Top-down blocking plan (stand-in for the Previs god view). */
export function BlockingPlan({ lens = 40, push = 0.4, className }: { lens?: number; push?: number; className?: string }) {
  const half = Math.max(8, 60 - lens * 0.7);
  const camX = 70, camY = 150, tx = 175, ty = 72;
  const ang = Math.atan2(ty - camY, tx - camX);
  const len = 90, rad = (half * Math.PI) / 360;
  const p = (a: number) => `${camX + Math.cos(a) * len},${camY + Math.sin(a) * len}`;
  return (
    <svg viewBox="0 0 260 180" className={cn('block w-full bg-black', className)} role="img" aria-label="Top-down blocking plan">
      <pattern id="pgrid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="rgba(255,255,255,0.06)" /></pattern>
      <rect width="260" height="180" fill="url(#pgrid)" />
      <rect x="20" y="52" width="220" height="44" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.18)" />
      <text x="26" y="48" fontSize="8" fill="#71717a" fontFamily="monospace">BRIDGE DECK</text>
      <rect x="0" y="110" width="260" height="70" fill="rgba(56,189,248,0.07)" />
      <text x="214" y="172" fontSize="8" fill="#71717a" fontFamily="monospace">CANAL</text>
      <line x1="20" x2="240" y1="104" y2="104" stroke="#f87171" strokeDasharray="3 3" strokeOpacity="0.5" />
      <text x="196" y="101" fontSize="7" fill="#f87171" fontFamily="monospace">180° AXIS</text>
      <circle cx="140" cy="56" r="4" fill="#fbbf24" />
      <polygon points={`${camX},${camY} ${p(ang - rad)} ${p(ang + rad)}`} fill="rgba(251,191,36,0.12)" stroke="#fbbf24" strokeOpacity="0.5" />
      <line x1={camX} y1={camY} x2={camX + Math.cos(ang) * push * 60} y2={camY + Math.sin(ang) * push * 60} stroke="#fbbf24" strokeWidth="2" />
      <rect x={camX - 6} y={camY - 5} width="12" height="10" rx="2" fill="#f59e0b" />
      <circle cx={tx} cy={ty} r="6" fill="#e4e4e7" /><text x={tx + 10} y={ty + 3} fontSize="8" fill="#e4e4e7" fontFamily="monospace">MARA · B</text>
    </svg>
  );
}
