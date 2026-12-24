import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, MoreHorizontal, Play, Plus, Square, Upload, X } from 'lucide-react';
import type { AssetCategory, FilmProject, ProjectAsset } from '../../types';
import { resolveAssetVariant } from '../../../../server/src/domain/assets';
import { mediaUrl } from '../timeline/productionAssembly';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  cn,
} from '../ui';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import { AssetFace } from './AssetFace';
import type { CastActions, CastResult } from './castApi';
import { allTags, assetUses, lookRows, whereUsed } from './castModel';
import { DeleteAssetDialog } from './DeleteAssetDialog';
import { LooksByScene } from './LooksByScene';
import { PlaceSection } from '../places/PlaceSection';
import { TagInput } from './TagInput';
import { useSavedText } from './useSavedText';

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="text-sm font-semibold">{title}</h3>
      {hint && <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">{hint}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="mt-1.5 text-xs text-danger">{children}</p> : null;
}

/** A sample of the voice, with the way to change it. */
function Voice({ project, asset, onChange }: { project: FilmProject; asset: ProjectAsset; onChange: () => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const profile = asset.voiceProfile;
  const label = asset.voiceVariants?.find((entry) => entry.id === asset.defaultVoiceVariantId)?.label ?? 'Voice';
  if (!profile) return <Button variant="secondary" onClick={onChange}>Choose a voice</Button>;
  return (
    <div className="flex items-center gap-1">
      {profile.sampleAudioUrl ? (
        <Button
          variant="secondary"
          className="min-w-0 shrink"
          aria-label={playing ? `Stop ${label}` : `Play ${label}`}
          onClick={() => (playing ? audio.current?.pause() : void audio.current?.play().catch(() => {}))}
        >
          {playing ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}<span className="truncate">{label}</span>
          <audio
            ref={audio}
            src={mediaUrl(project.id, profile.sampleAudioUrl)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={(event) => { setPlaying(false); event.currentTarget.currentTime = 0; }}
          />
        </Button>
      ) : <span className="truncate text-sm">{label}</span>}
      <Button variant="quiet" onClick={onChange}>Change</Button>
    </div>
  );
}

/** Everything about one person, place or prop. Each change saves by itself. */
export function CastEditor({
  project,
  flow,
  asset,
  actions,
  onOpen,
  onBack,
  onClose,
  onOpenShot,
  guard,
}: {
  project: FilmProject;
  flow: PipelineFlowModel;
  asset: ProjectAsset;
  actions: CastActions & { busy: boolean };
  onOpen: (view: { kind: 'editor' | 'studio'; assetId: string; tab?: 'visuals' | 'voice' }) => void;
  onBack: () => void;
  onClose: () => void;
  onOpenShot?: (sceneIndex: number, planId: string | null) => void;
  /** Asked before the editor goes away: false while something typed is not saved. */
  guard: { current: (() => Promise<boolean>) | null };
}) {
  const [problem, setProblem] = useState<{ at: 'looks' | 'aliases' | 'tags' | 'kind'; text: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [renaming, setRenaming] = useState<{ to: string; revision: number; lines: number; shots: number; dialogue: number; update: boolean } | null>(null);
  const [lookId, setLookId] = useState<string | null>(null);
  const upload = useRef<HTMLInputElement>(null);

  const uses = assetUses(project, flow, asset.id);
  const shots = uses.reduce((count, use) => count + use.planIds.length, 0);
  const defaultLook = resolveAssetVariant(asset);
  const look = asset.variants.find((variant) => variant.id === lookId) ?? defaultLook;

  const name = useSavedText(asset.name, async (to) => {
    if (!to) return { ok: false, reason: 'refused', message: 'A name is needed.' };
    const ready = await actions.prepareRename(asset.id);
    if (!ready.ok) return ready;
    const { revision, uses: said } = ready.value;
    if (!said.lines && !said.shots && !said.dialogue) return actions.rename(asset.id, to, false, revision);
    setRenaming({ to, revision, ...said, update: said.lines + said.shots > 0 });
    return 'later';
  });
  const description = useSavedText(asset.coreDescription, (coreDescription) => actions.patchAsset(asset.id, { coreDescription }));
  const lookName = useSavedText(look.label, (label) =>
    label
      ? actions.patchAsset(asset.id, { variantPatch: { id: look.id, label } })
      : Promise.resolve<CastResult>({ ok: false, reason: 'refused', message: 'A look needs a name.' }));

  const commits = useRef<Array<() => Promise<boolean>>>([]);
  commits.current = [name.commit, description.commit, lookName.commit];
  useEffect(() => {
    guard.current = async () => {
      for (const commit of commits.current) if (!(await commit())) return false;
      return true;
    };
    return () => { guard.current = null; };
  }, [guard]);

  const attempt = async (at: NonNullable<typeof problem>['at'], work: Promise<CastResult<unknown>>) => {
    setProblem(null);
    const result = await work;
    if (!result.ok) setProblem({ at, text: result.message });
    return result.ok;
  };
  const chooseLook = async (id: string) => {
    if (await lookName.commit()) setLookId(id);
  };
  const confirmRename = async () => {
    if (!renaming) return;
    const result = await actions.rename(asset.id, renaming.to, renaming.update, renaming.revision);
    setRenaming(null);
    name.setError(result.ok ? null : result.message);
  };
  const importPicture = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => void attempt('looks', actions.importPicture(asset.id, look.id, String(reader.result ?? '')));
    reader.onerror = () => setProblem({ at: 'looks', text: 'The picture could not be read.' });
    reader.readAsDataURL(file);
  };
  const at = (where: NonNullable<typeof problem>['at']) => <Problem>{problem?.at === where ? problem.text : null}</Problem>;

  return (
    <div className="flex min-h-0 flex-1 flex-col border border-subtle bg-surface [border-radius:inherit]">
      <header className="flex items-start gap-2 px-5 pb-3 pt-4">
        <Button variant="quiet" size="icon" aria-label="All cast and places" onClick={onBack}><ArrowLeft /></Button>
        <div className="min-w-0 flex-1">
          <Input
            aria-label="Name"
            maxLength={80}
            {...name.field}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              // Or the same key press would answer the question this opens.
              event.preventDefault();
              event.currentTarget.blur();
            }}
            className="-ml-2 border-transparent bg-transparent px-2 text-heading font-semibold hover:border-subtle"
          />
          <p className="text-xs text-text-secondary">{whereUsed(uses, flow.scenes.length)}{shots > 0 && `, ${plural(shots, 'shot')}`}</p>
          <Problem>{name.error}</Problem>
        </div>
        <div>
          <Select value={asset.category} disabled={actions.busy} onValueChange={(category) => void attempt('kind', actions.patchAsset(asset.id, { category: category as AssetCategory }))}>
            <SelectTrigger aria-label="Kind" className="w-28 min-w-0"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="character">Person</SelectItem>
              <SelectItem value="environment">Place</SelectItem>
              <SelectItem value="prop">Prop</SelectItem>
              <SelectItem value="product">Product</SelectItem>
            </SelectContent>
          </Select>
          {at('kind')}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="quiet" size="icon" aria-label="More"><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={async () => {
              const copy = await actions.duplicateAsset(asset.id);
              if (copy.ok) onOpen({ kind: 'editor', assetId: copy.value });
              else setProblem({ at: 'kind', text: copy.message });
            }}>Duplicate</DropdownMenuItem>
            <DropdownMenuItem destructive onSelect={() => setDeleting(true)}>Delete…</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="quiet" size="icon" aria-label={`Close ${asset.name}`} onClick={onClose}><X /></Button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-x-8 gap-y-6 overflow-y-auto px-5 pb-6 pt-2 sm:grid-cols-[minmax(0,1fr)_200px]">
        <div className="space-y-6">
          <Section title="Looks">
            <div role="group" aria-label="Looks" className="-m-1 grid grid-cols-3 gap-3 p-1">
              {asset.variants.map((variant) => {
                const chosen = variant.id === look.id;
                const seen = uses.filter((use) => use.variantId === variant.id);
                return (
                  <button
                    key={variant.id}
                    type="button"
                    aria-pressed={chosen}
                    onClick={() => void chooseLook(variant.id)}
                    className="group min-w-0 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    <AssetFace project={project} asset={asset} variant={variant} className={cn('aspect-square w-full text-lg', chosen ? 'ring-2 ring-text-primary ring-offset-2 ring-offset-surface' : 'group-hover:border-control')} />
                    <span className="mt-2 block truncate text-xs font-medium" title={variant.label}>{variant.label}</span>
                    <span className="block truncate text-xs text-text-secondary">
                      {[variant.id === defaultLook.id && 'Default', seen.length ? whereUsed(seen, flow.scenes.length) : variant.id !== defaultLook.id && 'Not used'].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                disabled={actions.busy}
                onClick={async () => {
                  setProblem(null);
                  const added = await actions.addLook(asset.id, { label: `Look ${asset.variants.length + 1}`, sourceVariantId: look.id });
                  if (added.ok) setLookId(added.value);
                  else setProblem({ at: 'looks', text: added.message });
                }}
                className="grid aspect-square place-items-center content-center gap-1 rounded-md border border-dashed border-control text-xs text-text-secondary hover:bg-hover hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50"
              >
                <Plus className="size-4" aria-hidden="true" />New look
              </button>
            </div>
            <div className="mt-4 rounded-lg bg-card p-3">
              <Input
                aria-label="Look name"
                maxLength={80}
                {...lookName.field}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
              />
              <Problem>{lookName.error}</Problem>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" disabled={actions.busy} onClick={() => upload.current?.click()}><Upload aria-hidden="true" />{look.media ? 'Replace picture' : 'Upload picture'}</Button>
                <Button variant="secondary" size="sm" onClick={() => onOpen({ kind: 'studio', assetId: asset.id, tab: 'visuals' })}>Image settings</Button>
                {look.id !== defaultLook.id && (
                  <Button variant="secondary" size="sm" disabled={actions.busy} onClick={() => void attempt('looks', actions.patchAsset(asset.id, { defaultVariantId: look.id }))}>Make default</Button>
                )}
                {asset.variants.length > 1 && (
                  <Button
                    variant="quiet"
                    size="sm"
                    disabled={actions.busy || uses.some((use) => use.fixed && use.variantId === look.id)}
                    title={uses.some((use) => use.fixed && use.variantId === look.id) ? 'Scenes use this look. Give them another one first.' : undefined}
                    onClick={async () => { if (await attempt('looks', actions.deleteLook(asset.id, look.id))) setLookId(null); }}
                  >
                    Delete look
                  </Button>
                )}
              </div>
              <input
                ref={upload}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) importPicture(file);
                }}
              />
            </div>
            {at('looks')}
          </Section>

          {asset.category === 'environment' && (
            <PlaceSection project={project} asset={asset} actions={actions} />
          )}

          <Section title="Scene by scene">
            <LooksByScene project={project} flow={flow} asset={asset} actions={actions} />
          </Section>

          <Section title="Description">
            <Textarea aria-label="Description" placeholder="What stays the same in every look" {...description.field} />
            <Problem>{description.error}</Problem>
          </Section>
        </div>

        <div className="space-y-6">
          {asset.category === 'character' && (
            <Section title="Voice">
              <Voice key={asset.voiceProfile?.sampleAudioUrl} project={project} asset={asset} onChange={() => onOpen({ kind: 'studio', assetId: asset.id, tab: 'voice' })} />
            </Section>
          )}
          <Section title="Also called" hint={`Lines and names written this way link to ${asset.name}.`}>
            <TagInput label="Also called" addLabel="Add name" values={asset.aliases ?? []} disabled={actions.busy} onChange={(aliases) => attempt('aliases', actions.patchAsset(asset.id, { aliases }))} />
            {at('aliases')}
          </Section>
          <Section title="Tags" hint="For finding and grouping.">
            <TagInput
              label="Tags"
              addLabel="Add tag"
              values={asset.tags ?? []}
              suggestions={allTags(Object.values(project.assets ?? {})).map((entry) => entry.tag)}
              disabled={actions.busy}
              onChange={(tags) => attempt('tags', actions.patchAsset(asset.id, { tags }))}
            />
            {at('tags')}
          </Section>
          <Section title="Used in">
            {uses.length === 0 && <p className="text-sm text-text-secondary">Not used yet</p>}
            <ul className="space-y-3">
              {lookRows(project, flow, asset.id).map((row) => (
                <li key={row.sceneNodeId} className="text-xs">
                  <span className="block truncate text-text-secondary" title={row.title}>{row.sceneIndex + 1}. {row.title}</span>
                  <span className="mt-1 flex flex-wrap gap-1">
                    {row.planIds.map((planId) => {
                      const scene = flow.scenes.find((entry) => entry.index === row.sceneIndex);
                      const index = scene?.plans.findIndex((plan) => plan.id === planId) ?? -1;
                      const label = `Shot ${index + 1}`;
                      return onOpenShot ? (
                        <button
                          key={planId}
                          type="button"
                          title={scene?.plans[index]?.label}
                          aria-label={`Scene ${row.sceneIndex + 1}, shot ${index + 1}`}
                          onClick={() => onOpenShot(row.sceneIndex, planId)}
                          className="h-6 rounded bg-card px-1.5 hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
                        >
                          {label}
                        </button>
                      ) : <span key={planId} className="px-1">{label}</span>;
                    })}
                    {row.planIds.length === 0 && <span className="text-text-muted">No shots yet</span>}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>

      {renaming && (
        <AlertDialog open onOpenChange={(open) => {
          if (open || actions.busy) return;
          setRenaming(null);
          name.reset();
        }}>
          <AlertDialogContent>
            <div className="p-7">
              <AlertDialogTitle>Rename {asset.name} to {renaming.to}?</AlertDialogTitle>
              <AlertDialogDescription>
                {renaming.dialogue > 0
                  ? `Spoken lines are never rewritten: ${plural(renaming.dialogue, 'line')} still ${renaming.dialogue === 1 ? 'says' : 'say'} “${asset.name}”, which stays as another name for ${renaming.to}.`
                  : `Speakers and scene headings follow by themselves.`}
              </AlertDialogDescription>
              {renaming.lines + renaming.shots > 0 && (
                <label className="mt-4 flex items-start gap-2.5 text-sm">
                  <input type="checkbox" className="mt-1" checked={renaming.update} disabled={actions.busy} onChange={(event) => setRenaming({ ...renaming, update: event.target.checked })} />
                  <span>
                    Also change “{asset.name}” in {[renaming.lines && plural(renaming.lines, 'action line'), renaming.shots && plural(renaming.shots, 'shot')].filter(Boolean).join(' and ')}
                  </span>
                </label>
              )}
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={actions.busy}>Cancel</AlertDialogCancel>
              <Button loading={actions.busy} onClick={() => void confirmRename()}>Rename</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {deleting && (
        <DeleteAssetDialog project={project} flow={flow} asset={asset} actions={actions} onOpenShot={onOpenShot} onDeleted={onBack} onClose={() => setDeleting(false)} />
      )}
    </div>
  );
}
