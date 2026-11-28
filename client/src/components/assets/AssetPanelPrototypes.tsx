import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  AudioLines,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Folder,
  FolderPlus,
  Home,
  Image as ImageIcon,
  Layers,
  Link2,
  MapPin,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';

type DemoCategory = 'character' | 'environment' | 'prop' | 'product';
type DemoTab = 'visuals' | 'voice' | 'usage';

const CATEGORY_META: Array<{
  id: DemoCategory;
  label: string;
  icon: React.FC<{ className?: string }>;
  dot: string;
}> = [
  { id: 'character', label: 'Character', icon: User, dot: 'bg-sky-400' },
  { id: 'environment', label: 'Environment', icon: MapPin, dot: 'bg-emerald-400' },
  { id: 'prop', label: 'Prop', icon: Box, dot: 'bg-amber-400' },
  { id: 'product', label: 'Product', icon: Sparkles, dot: 'bg-rose-400' },
];

export const AssetPanelPrototypes: React.FC = () => {
  // Interactive demo state shared across variants
  const [crumbPath, setCrumbPath] = useState<string[]>(['Library', 'Act 1', 'Characters']);
  const [sortAsc, setSortAsc] = useState(true);
  const [playingCard, setPlayingCard] = useState<string | null>(null);
  const [selectedCards, setSelectedCards] = useState<Record<string, boolean>>({});
  const [demoTabA, setDemoTabA] = useState<DemoTab>('visuals');
  const [demoTabB, setDemoTabB] = useState<DemoTab>('visuals');
  const [demoTabC, setDemoTabC] = useState<DemoTab>('visuals');
  const [typeA, setTypeA] = useState<DemoCategory>('character');
  const [typeB, setTypeB] = useState<DemoCategory>('character');
  const [typeC, setTypeC] = useState<DemoCategory>('character');
  const [headerState, setHeaderState] = useState<
    'library-root' | 'library-selected' | 'asset-character' | 'asset-prop'
  >('asset-character');
  const [headerTab, setHeaderTab] = useState<DemoTab>('visuals');
  const [headerType, setHeaderType] = useState<DemoCategory>('character');
  const [headerName, setHeaderName] = useState('Elena Vance');
  const [headerSearch, setHeaderSearch] = useState('');

  const toggleCard = (key: string) =>
    setSelectedCards((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <div className="h-full overflow-y-auto p-6 space-y-8 bg-[#0b0c10] text-zinc-100">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-white">
              Assets Panel UI Variants Comparison
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Interactive side-by-side prototypes for Breadcrumbs, Asset Cards, Studio Tabs, and Type Switcher.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[11px] text-emerald-200">
              <span>Locked picks:</span>
              <span className="font-mono font-semibold">1-A · 2-A · 3-C · 4-A</span>
            </div>
            <button
              type="button"
              onClick={() => setCrumbPath(['Library', 'Act 1', 'Characters'])}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
            >
              Reset Demo Path
            </button>
          </div>
        </div>

        {/* 1. ASSET LIBRARY BREADCRUMBS BAR */}
        <section className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            1. Asset Library Breadcrumbs Bar
          </div>
          <div className="grid grid-cols-1 gap-3">
            {/* Variant A */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2">
              <div className="text-[11px] font-medium text-amber-300">
                Variant A — Clean Path Trail (Minimalist)
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0d0e13] px-3 py-2 border border-white/5">
                <div className="flex items-center gap-1.5 text-xs min-w-0">
                  <button
                    type="button"
                    onClick={() => setCrumbPath(['Library'])}
                    className="p-1 rounded hover:bg-white/5 text-zinc-400 hover:text-white"
                  >
                    <Home className="w-3.5 h-3.5" />
                  </button>
                  {crumbPath.map((seg, i) => (
                    <React.Fragment key={seg}>
                      <span className="text-zinc-600">/</span>
                      <button
                        type="button"
                        onClick={() => setCrumbPath(crumbPath.slice(0, i + 1))}
                        className={`truncate transition ${
                          i === crumbPath.length - 1
                            ? 'font-medium text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {seg}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
                <div className="flex items-center gap-2 shrink-0 text-xs">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-zinc-400 hover:text-white px-1.5 py-1 rounded hover:bg-white/5"
                  >
                    <span>All types</span>
                    <ChevronDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSortAsc((v) => !v)}
                    className="inline-flex items-center gap-1 text-zinc-400 hover:text-white px-1.5 py-1 rounded hover:bg-white/5"
                  >
                    {sortAsc ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
                    <span>Name</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Variant B */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2">
              <div className="text-[11px] font-medium text-sky-300">
                Variant B — Pill Crumbs + Unified Toolbar
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0d0e13] px-3 py-2 border border-white/5">
                <div className="flex items-center gap-1 text-xs min-w-0">
                  {crumbPath.map((seg, i) => (
                    <React.Fragment key={seg}>
                      {i > 0 && <ChevronRight className="w-3 h-3 text-zinc-600 shrink-0" />}
                      <button
                        type="button"
                        onClick={() => setCrumbPath(crumbPath.slice(0, i + 1))}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 transition ${
                          i === crumbPath.length - 1
                            ? 'bg-white/10 text-white font-medium'
                            : 'bg-white/[0.04] text-zinc-400 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {i === 0 ? <Home className="w-3 h-3" /> : <Folder className="w-3 h-3" />}
                        <span>{seg}</span>
                      </button>
                    </React.Fragment>
                  ))}
                </div>
                <div className="inline-flex items-center rounded-lg border border-white/10 bg-white/[0.04] divide-x divide-white/10 text-xs shrink-0">
                  <button type="button" className="inline-flex items-center gap-1 px-2.5 py-1 text-zinc-200 hover:bg-white/5">
                    <span>All</span>
                    <ChevronDown className="w-3 h-3 text-zinc-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSortAsc((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-zinc-200 hover:bg-white/5"
                  >
                    {sortAsc ? <ArrowUp className="w-3 h-3 text-zinc-400" /> : <ArrowDown className="w-3 h-3 text-zinc-400" />}
                    <span>Name</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Variant C */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2">
              <div className="text-[11px] font-medium text-emerald-300">
                Variant C — Two-Zone Utility Bar (Back-Up + Current Folder + New Folder)
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0d0e13] px-3 py-2 border border-white/5">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    disabled={crumbPath.length <= 1}
                    onClick={() => setCrumbPath((p) => (p.length > 1 ? p.slice(0, -1) : p))}
                    className="p-1 rounded-md border border-white/10 bg-white/5 text-zinc-300 hover:text-white disabled:opacity-30"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {crumbPath[crumbPath.length - 1]}
                    </div>
                    <div className="text-[10px] text-zinc-500 truncate">
                      {crumbPath.slice(0, -1).join(' › ') || 'Root'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 text-xs">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-zinc-300 hover:text-white"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>Folder</span>
                  </button>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-zinc-300 hover:text-white"
                  >
                    <span>All types</span>
                    <ChevronDown className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. ASSET LIST ITEM */}
        <section className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            2. Asset List Item (Library Card)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
            {/* Card Variant A */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2">
              <div className="text-[11px] font-medium text-amber-300">
                Variant A — Editorial Filmstrip Card
              </div>
              <div className="w-48 group relative flex flex-col gap-1.5 rounded-xl p-1.5 bg-[#0d0e13] border border-white/10">
                <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-gradient-to-br from-slate-700 to-zinc-900 flex items-center justify-center">
                  <ImageIcon className="w-6 h-6 text-white/30" />
                  <button
                    type="button"
                    onClick={() => toggleCard('a')}
                    className={`absolute top-1.5 left-1.5 w-4 h-4 rounded flex items-center justify-center border ${
                      selectedCards['a']
                        ? 'bg-white text-black border-white'
                        : 'bg-black/70 border-white/30 text-transparent opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <Check className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    className="absolute top-1.5 right-1.5 p-1 rounded bg-black/70 border border-white/20 text-white opacity-0 group-hover:opacity-100"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                </div>
                <div className="px-0.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-medium text-white truncate">Elena Vance</span>
                    <span className="inline-flex items-center gap-0.5 text-[10px] text-zinc-400">
                      <Link2 className="w-2.5 h-2.5" />2
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[10px] text-zinc-400">
                    <span>Character · 3 looks</span>
                    <button
                      type="button"
                      onClick={() => setPlayingCard((p) => (p === 'a' ? null : 'a'))}
                      className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:border-white/40"
                    >
                      {playingCard === 'a' ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
                      <span>Kore</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Card Variant B */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2">
              <div className="text-[11px] font-medium text-sky-300">
                Variant B — Compact Inspector Tile
              </div>
              <div className="w-44 group relative flex flex-col gap-1 rounded-xl p-1.5 bg-[#0d0e13] border border-white/10">
                <div className="relative aspect-square rounded-lg overflow-hidden bg-gradient-to-br from-slate-700 to-zinc-900 flex items-center justify-center">
                  <ImageIcon className="w-6 h-6 text-white/30" />
                  <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/80 to-transparent flex items-end justify-between px-1.5 pb-1">
                    <span className="rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-mono text-zinc-200">
                      3
                    </span>
                    <button
                      type="button"
                      onClick={() => setPlayingCard((p) => (p === 'b' ? null : 'b'))}
                      className="inline-flex items-center gap-1 rounded bg-black/75 border border-white/20 px-1.5 py-0.5 text-[9px] text-white"
                    >
                      {playingCard === 'b' ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
                      <span>Kore</span>
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-1 px-0.5">
                  <span className="text-[11px] font-medium text-white truncate">Elena Vance</span>
                  <span className="inline-flex items-center gap-0.5 text-[10px] text-zinc-400">
                    <Link2 className="w-2.5 h-2.5" />2
                  </span>
                </div>
              </div>
            </div>

            {/* Card Variant C */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2">
              <div className="text-[11px] font-medium text-emerald-300">
                Variant C — Split Media Row
              </div>
              <div className="flex items-center justify-between gap-2.5 rounded-xl p-2 bg-[#0d0e13] border border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-11 h-11 rounded-lg bg-gradient-to-br from-slate-700 to-zinc-900 flex items-center justify-center shrink-0">
                    <ImageIcon className="w-4 h-4 text-white/40" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-white truncate">Elena Vance</span>
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-zinc-400">
                        <Link2 className="w-2.5 h-2.5" />2
                      </span>
                    </div>
                    <div className="text-[10px] text-zinc-400">Character · 3 looks</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPlayingCard((p) => (p === 'c' ? null : 'c'))}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-zinc-200 hover:border-white/40 shrink-0"
                >
                  {playingCard === 'c' ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
                  <span>Kore</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* 3. (VISUALS, VOICE, USAGE) TABS BAR */}
        <section className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            3. (Visuals, Voice, Usage) Tabs Bar
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Tabs A */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-amber-300">
                Variant A — Segmented Pill Switcher
              </div>
              <div className="inline-flex items-center rounded-lg border border-white/10 bg-[#0d0e13] p-0.5">
                {(['visuals', 'voice', 'usage'] as DemoTab[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDemoTabA(t)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium capitalize transition ${
                      demoTabA === t ? 'bg-white/15 text-white shadow-sm' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {t === 'visuals' && <ImageIcon className="w-3.5 h-3.5" />}
                    {t === 'voice' && <AudioLines className="w-3.5 h-3.5" />}
                    {t === 'usage' && <Link2 className="w-3.5 h-3.5" />}
                    <span>{t}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Tabs B */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-sky-300">
                Variant B — Underline with Count Pills
              </div>
              <div className="flex items-center gap-2 border-b border-white/10">
                {([
                  { id: 'visuals', label: 'Visuals', count: 3, icon: ImageIcon },
                  { id: 'voice', label: 'Voice', count: 2, icon: AudioLines },
                  { id: 'usage', label: 'Usage', count: 4, icon: Link2 },
                ] as const).map(({ id, label, count, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDemoTabB(id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border-b-2 transition ${
                      demoTabB === id
                        ? 'border-white text-white'
                        : 'border-transparent text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                    <span className="rounded-full bg-white/10 px-1.5 py-0.2 text-[10px] text-zinc-300">
                      {count}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Tabs C */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-emerald-300">
                Variant C — Header-Integrated Center Tabs
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0d0e13] px-2.5 py-1.5 border border-white/10">
                <span className="text-xs font-semibold text-white truncate">Elena Vance</span>
                <div className="inline-flex items-center rounded-md bg-white/5 p-0.5">
                  {(['visuals', 'voice', 'usage'] as DemoTab[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setDemoTabC(t)}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium capitalize transition ${
                        demoTabC === t ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. ASSET TYPE SWITCHER */}
        <section className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            4. Asset Type Switcher
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Switcher A */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-amber-300">
                Variant A — Segmented Icon Bar
              </div>
              <div className="inline-flex items-center rounded-lg border border-white/10 bg-[#0d0e13] p-0.5 gap-0.5">
                {CATEGORY_META.map(({ id, label, icon: Icon }) => {
                  const active = typeA === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTypeA(id)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition ${
                        active ? 'bg-white/15 text-white font-medium' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {active && <span>{label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Switcher B */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-sky-300">
                Variant B — Ghost Pill Selector
              </div>
              <div className="flex items-center gap-2">
                {(() => {
                  const meta = CATEGORY_META.find((c) => c.id === typeB) ?? CATEGORY_META[0];
                  const Icon = meta.icon;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        const idx = CATEGORY_META.findIndex((c) => c.id === typeB);
                        setTypeB(CATEGORY_META[(idx + 1) % CATEGORY_META.length].id);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-white/15 px-3 py-1 text-xs font-medium text-white transition"
                    >
                      <Icon className="w-3.5 h-3.5 text-zinc-300" />
                      <span>{meta.label}</span>
                      <ChevronDown className="w-3 h-3 text-zinc-400" />
                    </button>
                  );
                })()}
                <span className="text-[10px] text-zinc-500">(click to cycle)</span>
              </div>
            </div>

            {/* Switcher C */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-emerald-300">
                Variant C — Color-Coded Category Pill
              </div>
              <div className="flex items-center gap-2">
                {(() => {
                  const meta = CATEGORY_META.find((c) => c.id === typeC) ?? CATEGORY_META[0];
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        const idx = CATEGORY_META.findIndex((c) => c.id === typeC);
                        setTypeC(CATEGORY_META[(idx + 1) % CATEGORY_META.length].id);
                      }}
                      className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#0d0e13] hover:border-white/30 px-2.5 py-1 text-xs font-medium text-white transition"
                    >
                      <span className={`w-2 h-2 rounded-full ${meta.dot}`} />
                      <span>{meta.label}</span>
                      <ChevronDown className="w-3 h-3 text-zinc-400" />
                    </button>
                  );
                })()}
                <span className="text-[10px] text-zinc-500">(click to cycle)</span>
              </div>
            </div>
          </div>
        </section>

        {/* 5. ASSET PANEL HEADER (LIBRARY & ASSET STATES) */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              5. Asset Header Prototypes (Combining 3-C Center Tabs + 4-A Type Switcher)
            </div>
            <div className="inline-flex items-center rounded-lg border border-white/10 bg-[#12141a] p-0.5 text-xs">
              {([
                { id: 'library-root', label: 'Library: Default' },
                { id: 'library-selected', label: 'Library: 2 Selected' },
                { id: 'asset-character', label: 'Asset: Character' },
                { id: 'asset-prop', label: 'Asset: Prop' },
              ] as const).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setHeaderState(s.id);
                    if (s.id === 'asset-character') setHeaderType('character');
                    if (s.id === 'asset-prop') {
                      setHeaderType('prop');
                      if (headerTab === 'voice') setHeaderTab('visuals');
                    }
                  }}
                  className={`rounded-md px-2.5 py-1 transition ${
                    headerState === s.id
                      ? 'bg-white text-black font-semibold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {/* Header Variant A: Balanced 3-Zone Studio Header */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2">
              <div className="text-[11px] font-medium text-amber-300">
                Header Variant A — Balanced 3-Zone (Left Title/Name · Center Tabs/Search · Right Actions)
              </div>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#0d0e13] px-4 py-2.5">
                {headerState === 'library-root' && (
                  <>
                    <div className="flex items-center gap-2 shrink-0">
                      <Layers className="w-4 h-4 text-zinc-400" />
                      <span className="text-sm font-semibold text-white">Assets</span>
                      <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] text-zinc-300">
                        12
                      </span>
                    </div>
                    <div className="relative flex-1 max-w-xs">
                      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        value={headerSearch}
                        onChange={(e) => setHeaderSearch(e.target.value)}
                        placeholder="Search assets..."
                        className="w-full rounded-lg border border-white/10 bg-white/[0.04] pl-8 pr-3 py-1 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/10"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>Folder</span>
                      </button>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-lg bg-white text-black px-2.5 py-1 text-xs font-semibold hover:opacity-90"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>New Asset</span>
                      </button>
                      <button type="button" className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                )}

                {headerState === 'library-selected' && (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-white text-black px-2 py-0.5 text-xs font-semibold">
                        2 selected
                      </span>
                      <button
                        type="button"
                        onClick={() => setHeaderState('library-root')}
                        className="text-xs text-zinc-400 hover:text-white"
                      >
                        Clear
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-lg bg-white text-black px-2.5 py-1 text-xs font-semibold"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>Bind to Shot</span>
                      </button>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/10"
                      >
                        <Folder className="w-3.5 h-3.5" />
                        <span>Move</span>
                      </button>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                      <button type="button" className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                )}

                {(headerState === 'asset-character' || headerState === 'asset-prop') && (
                  <>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => setHeaderState('library-root')}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <div className="inline-grid items-center max-w-[180px] min-w-0">
                        <span className="invisible whitespace-pre col-start-1 row-start-1 px-1 text-sm font-semibold">
                          {headerName || ' '}
                        </span>
                        <input
                          size={1}
                          value={headerName}
                          onChange={(e) => setHeaderName(e.target.value)}
                          className="col-start-1 row-start-1 w-full min-w-0 bg-transparent text-sm font-semibold text-white focus:outline-none border-b border-transparent focus:border-white px-1"
                        />
                      </div>
                      <Pencil className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    </div>

                    {/* 3-C Center Tabs */}
                    <div className="inline-flex items-center rounded-lg bg-white/[0.05] p-0.5 border border-white/10">
                      {(['visuals', ...(headerType === 'character' ? ['voice'] : []), 'usage'] as DemoTab[]).map(
                        (t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setHeaderTab(t)}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition ${
                              headerTab === t ? 'bg-white text-black font-semibold' : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {t}
                          </button>
                        ),
                      )}
                    </div>

                    {/* 4-A Type Switcher + Close */}
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="inline-flex items-center rounded-lg border border-white/10 bg-white/[0.03] p-0.5 gap-0.5">
                        {CATEGORY_META.map(({ id, label, icon: Icon }) => {
                          const active = headerType === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                setHeaderType(id);
                                if (id !== 'character' && headerTab === 'voice') setHeaderTab('visuals');
                              }}
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition ${
                                active ? 'bg-white/15 text-white font-medium' : 'text-zinc-400 hover:text-white'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              {active && <span>{label}</span>}
                            </button>
                          );
                        })}
                      </div>
                      <button type="button" className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Header Variant B: Compact Split-Right Header */}
            <div className="rounded-xl border border-white/10 bg-[#12141a] p-3 space-y-2">
              <div className="text-[11px] font-medium text-sky-300">
                Header Variant B — Left Identity + Right Controls & Tabs Cluster
              </div>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#0d0e13] px-4 py-2.5">
                {headerState.startsWith('library') ? (
                  <>
                    <div className="flex items-center gap-2.5">
                      <Layers className="w-4 h-4 text-zinc-400" />
                      <span className="text-sm font-semibold text-white">
                        {headerState === 'library-selected' ? '2 Assets Selected' : 'Project Assets'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {headerState === 'library-selected' ? (
                        <>
                          <button type="button" className="rounded-lg bg-white text-black px-2.5 py-1 text-xs font-semibold">
                            Bind (2)
                          </button>
                          <button type="button" className="rounded-lg border border-white/10 px-2.5 py-1 text-xs text-rose-300">
                            Delete
                          </button>
                        </>
                      ) : (
                        <>
                          <input
                            value={headerSearch}
                            onChange={(e) => setHeaderSearch(e.target.value)}
                            placeholder="Filter..."
                            className="w-44 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-white placeholder:text-zinc-500"
                          />
                          <button type="button" className="rounded-lg bg-white text-black px-2.5 py-1 text-xs font-semibold">
                            + New
                          </button>
                        </>
                      )}
                      <button type="button" className="p-1.5 rounded-lg text-zinc-400 hover:text-white">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setHeaderState('library-root')}
                        className="p-1 rounded-lg text-zinc-400 hover:text-white"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <span className="text-sm font-semibold text-white">{headerName}</span>
                      <span className="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] capitalize text-zinc-300">
                        {headerType}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center rounded-lg bg-white/[0.05] p-0.5 border border-white/10">
                        {(['visuals', ...(headerType === 'character' ? ['voice'] : []), 'usage'] as DemoTab[]).map(
                          (t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setHeaderTab(t)}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize ${
                                headerTab === t ? 'bg-white text-black font-semibold' : 'text-zinc-400 hover:text-white'
                              }`}
                            >
                              {t}
                            </button>
                          ),
                        )}
                      </div>
                      <button type="button" className="p-1.5 rounded-lg text-zinc-400 hover:text-white">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
