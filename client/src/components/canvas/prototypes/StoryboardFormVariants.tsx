import { useState } from 'react';
import { Aperture, Camera, Eye, MoveRight, PanelsTopLeft, PencilLine, Volume2 } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { SegmentedControl } from '../../ui/segmented-control';
import { storyboardStripVariants } from './StoryboardStripVariants';
import type { PrototypeVariant } from './variantTypes';

const options = {
  framing: ['Wide shot', 'Medium shot', 'Medium close-up', 'Close-up', 'Insert'],
  lens: ['24mm', '35mm', '50mm', '85mm'],
  movement: ['Static', 'Push-In', 'Pan', 'Tilt'],
  cut: ['Cut', 'Match Cut', 'J-Cut', 'L-Cut', 'Dissolve', 'Whip Pan'],
};
const initial = {
  framing: 'Medium close-up', lens: '50mm', movement: 'Push-In',
  action: 'Mara lifts the ticket and looks past her reflection toward the signal.',
  cue: 'The signal bell rings across the tracks.', cut: 'J-Cut',
  eyeline: 'Through the glass, toward the signal', notes: 'Keep the warm lamp behind her. Let the window carry the cool light.',
};
type Key = keyof typeof initial;
type Treatment = 'direction' | 'camera' | 'continuity';
const inputClass = 'min-w-0 w-full rounded-md border border-control bg-canvas px-2.5 py-2 text-xs leading-relaxed text-text-primary focus-visible:outline-focus';

function FormVariant({ treatment }: { treatment: Treatment }) {
  const [values, setValues] = useState(initial);
  const [focus, setFocus] = useState('picture');
  const set = (key: Key, value: string) => setValues((previous) => ({ ...previous, [key]: value }));
  const select = (label: string, key: keyof typeof options) => (
    <div className="min-w-0 space-y-1">
      <p className="text-xs text-text-muted">{label}</p>
      <Select value={values[key]} onValueChange={(value) => set(key, value)}>
        <SelectTrigger aria-label={label} className="h-8 w-full min-w-0 gap-1 px-2 text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>
          {options[key].map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
  const text = (label: string, key: Key, rows?: number) => (
    <label className="block min-w-0 space-y-1 text-xs text-text-muted">
      <span>{label}</span>
      {rows ? <textarea className={inputClass} rows={rows} value={values[key]} onChange={(event) => set(key, event.target.value)} />
        : <input className={inputClass} value={values[key]} onChange={(event) => set(key, event.target.value)} />}
    </label>
  );
  const cameraRow = <div className="grid grid-cols-[1.4fr_.85fr_1fr] gap-2">{select('Framing', 'framing')}{select('Lens', 'lens')}{select('Movement', 'movement')}</div>;
  const transition = <div className="grid grid-cols-[1.45fr_1fr] gap-2">{text('Dialogue / Audio Cue', 'cue')}{select('Audio Cut', 'cut')}</div>;

  return (
    <section aria-label="Shot and continuity form prototype" className="w-[460px] max-w-full overflow-hidden rounded-xl border border-subtle bg-surface text-text-primary shadow-dialog">
      <header className="flex items-center gap-2 border-b border-subtle px-4 py-3 text-xs">
        <PanelsTopLeft aria-hidden className="size-4 text-text-muted" />
        <h2 className="font-semibold">Shot &amp; continuity</h2>
        <span className="ml-auto text-text-muted">Mara at the window</span>
      </header>
      <div className="space-y-4 p-4">
        {treatment === 'direction' && (
          <>
            <div className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-3">
              <img src="/experience-lab/frame-2.webp" alt="Mara holds a ticket at the rain-streaked window" className="aspect-video w-full rounded-md border border-subtle object-cover" />
              {text('Action in frame', 'action', 3)}
            </div>
            <div className="space-y-2 border-t border-subtle pt-3">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold"><Camera aria-hidden className="size-3.5" /> Camera direction</h3>
              {cameraRow}
            </div>
            <div className="space-y-3 border-t border-subtle pt-3">
              {text('Composition & lighting', 'notes', 2)}
              {text('Eyeline', 'eyeline')}
              {transition}
            </div>
          </>
        )}
        {treatment === 'camera' && (
          <>
            <div className="overflow-hidden rounded-lg border border-subtle">
              <img src="/experience-lab/frame-2.webp" alt="Mara at the signal box window" className="h-28 w-full object-cover object-[center_42%]" />
              <div className="grid grid-cols-[1.4fr_.85fr_1fr] divide-x divide-subtle bg-card">
                {([{ key: 'framing', label: 'Framing', icon: Camera }, { key: 'lens', label: 'Lens', icon: Aperture }, { key: 'movement', label: 'Movement', icon: MoveRight }] as const).map(({ key, label, icon: Icon }) => (
                  <div key={key} className="min-w-0 space-y-1 p-2"><Icon aria-hidden className="size-3.5 text-text-muted" />{select(label, key)}</div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">{text('Action in frame', 'action', 4)}{text('Composition & lighting', 'notes', 4)}</div>
            <div className="space-y-3 border-t border-subtle pt-3">{transition}{text('Eyeline', 'eyeline')}</div>
          </>
        )}
        {treatment === 'continuity' && (
          <>
            <SegmentedControl label="Edit fields" variant="inset" value={focus} onValueChange={setFocus}
              options={[{ value: 'picture', label: 'Picture' }, { value: 'continuity', label: 'Continuity' }]} />
            {focus === 'picture' ? (
              <div className="space-y-3">
                <h3 className="flex items-center gap-2 text-xs font-semibold"><PencilLine aria-hidden className="size-3.5" /> Picture direction</h3>
                {text('Action in frame', 'action', 3)}
                {cameraRow}
                {text('Composition & lighting', 'notes', 2)}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-md bg-card p-3 text-xs">
                  <span className="text-text-muted">Eli looks up</span><MoveRight aria-hidden className="size-4 text-text-muted" /><span className="text-right font-medium">Mara at the window</span>
                </div>
                <h3 className="flex items-center gap-2 text-xs font-semibold"><Eye aria-hidden className="size-3.5" /> Screen direction</h3>
                {text('Eyeline', 'eyeline')}
                <h3 className="flex items-center gap-2 text-xs font-semibold"><Volume2 aria-hidden className="size-3.5" /> Sound across the cut</h3>
                {transition}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

const SampleCard = storyboardStripVariants[0].Card;

export const storyboardFormVariants: PrototypeVariant[] = [
  { id: 'form-direction', name: 'Director’s brief', idea: 'The action leads. Camera direction and continuity follow in the order you would brief a shot.', Card: SampleCard, Panel: () => <FormVariant treatment="direction" /> },
  { id: 'form-camera', name: 'Camera slate', idea: 'Framing, lens, and movement sit directly beneath the image for quick iteration.', Card: SampleCard, Panel: () => <FormVariant treatment="camera" /> },
  { id: 'form-continuity', name: 'Picture / continuity', idea: 'Two views keep image choices separate from eyelines, dialogue cues, and the audio cut.', Card: SampleCard, Panel: () => <FormVariant treatment="continuity" /> },
];
