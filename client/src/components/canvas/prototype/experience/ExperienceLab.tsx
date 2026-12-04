import { useState, type ComponentType } from 'react';
import { ArrowLeft, AudioLines, Clapperboard, Layers, Volume2, type LucideIcon } from 'lucide-react';
import { buttonVariants } from '../../../ui/button';
import { SegmentedControl } from '../../../ui/segmented-control';
import { cn } from '../../../ui/cn';
import { DialogueVoiceExperience } from './DialogueVoiceExperience';
import { SoundListExperience } from './SoundListExperience';
import { PreviewExperience, TimelineExperience } from './PictureExperiences';
import { Reset } from './ReviewControls';
import { sceneName } from './sceneFixture';

type Surface = 'voice' | 'sound' | 'preview' | 'timeline';
interface Experience {
  label: string;
  icon: LucideIcon;
  review: ComponentType<{ variant: number }>;
  variants: readonly { label: string; purpose: string }[];
}
const designs: Record<Surface, Experience> = {
  voice: { label: 'Voice', icon: AudioLines, review: DialogueVoiceExperience, variants: [
    { label: 'Dialogue card', purpose: 'Follow the words on the canvas. Direct each line and choose a take in the HUD.' },
  ] },
  sound: { label: 'Sound', icon: Volume2, review: SoundListExperience, variants: [
    { label: 'Sound list', purpose: 'Listen from the card. Open a sound to manage its name, type, takes, or generation prompt.' },
  ] },
  preview: { label: 'Preview', icon: Clapperboard, review: PreviewExperience, variants: [
    { label: 'Screening', purpose: 'Watch the scene with minimal controls and switch between Draft and Working Cut.' },
  ] },
  timeline: { label: 'Timeline', icon: Layers, review: TimelineExperience, variants: [
    { label: 'Track edit · Timing', purpose: 'Place dialogue and sound against picture, then listen back with either track muted.' },
  ] },
};
const surfaces = Object.keys(designs) as Surface[];

function reviewLocation() {
  const params = new URLSearchParams(window.location.search);
  const requested = params.get('surface');
  const surface = surfaces.find((entry) => requested === entry) ?? 'voice';
  const variant = Number(params.get('variant'));
  return { surface, variant: Number.isInteger(variant) && variant >= 1 && variant <= designs[surface].variants.length ? variant - 1 : 0 };
}

export function ExperienceLab() {
  const [location, setLocation] = useState(reviewLocation);
  const [version, setVersion] = useState(0);
  const experience = designs[location.surface];
  const Review = experience.review;
  const navigate = (surface: Surface, variant: number) => {
    setLocation({ surface, variant });
    const url = new URL(window.location.href);
    url.searchParams.set('surface', surface);
    url.searchParams.set('variant', String(variant + 1));
    window.history.replaceState(window.history.state, '', url);
  };
  return <div className="min-h-dvh bg-app text-text-primary">
    <header className="sticky top-0 z-20 border-b border-subtle bg-surface">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <a href="/prototypes" aria-label="Return to Prototypes" className={buttonVariants({ size: "icon-sm", variant: "ghost" })}><ArrowLeft /></a>
          <h1 className="text-sm font-semibold tracking-tight">Experience prototypes</h1>
        </div>
        <p className="text-xs text-text-muted">Sample scene · {sceneName}</p>
      </div>
      <nav aria-label="Prototype surfaces" className="mx-auto flex max-w-[1280px] gap-2 overflow-x-auto px-4 sm:px-6">
        {surfaces.map((key) => {
          const { icon: Icon, label } = designs[key];
          return <button type="button" key={key} aria-current={location.surface === key ? 'page' : undefined}
            onClick={() => navigate(key, 0)}
            className={cn('flex shrink-0 items-center gap-2 border-b-2 px-2 py-2 text-sm outline-none focus-visible:ring-1 focus-visible:ring-focus',
              location.surface === key ? 'border-focus font-semibold text-text-primary' : 'border-transparent text-text-muted hover:text-text-primary')}>
            <Icon aria-hidden="true" className="size-3.5" />{label}
          </button>;
        })}
      </nav>
    </header>
    <main className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        {experience.variants.length === 1 ? <h2 className="text-sm font-semibold">{experience.variants[0].label}</h2> : <SegmentedControl label={`${experience.label} variants`} variant="inset"
          value={String(location.variant)} onValueChange={(value) => navigate(location.surface, Number(value))}
          className="max-w-full flex-wrap"
          options={experience.variants.map((variant, index) => ({ value: String(index), label: variant.label }))} />}
        <Reset onClick={() => setVersion((count) => count + 1)} />
      </div>
      <p className="mb-3 text-sm text-text-muted">{experience.variants[location.variant].purpose}</p>
      <Review variant={location.variant} key={`${location.surface}-${location.variant}-${version}`} />
    </main>
  </div>;
}
