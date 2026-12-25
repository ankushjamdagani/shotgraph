import { useMemo, useState } from 'react';
import type { NameSuggestion } from '../../../../server/src/domain/nameSuggestions';
import type { NameChoice } from '../../../../server/src/domain/nameChoices';
import { toast } from '../../services/toastService';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { resolveAssetVariant } from '../../../../server/src/domain/assets';
import { AssetFace } from './AssetFace';
import { useCastLinks } from './castLinks';
import { castFor } from './castModel';
import type { NamePlace, NameSteps } from './hoverCards';
import { choiceFor, effectText, linkEffect, undoOf } from './nameChecks';

/** Asks what words in the script mean, and says what the answer changes before it is given. */
export function NameCheck({ suggestion, place, steps, onDone }: { suggestion: NameSuggestion; place: NamePlace; steps?: NameSteps; onDone: () => void }) {
  const links = useCastLinks();
  const [picked, setPicked] = useState(suggestion.assetIds.length > 1 ? undefined : suggestion.assetIds[0]);
  const shared = suggestion.reason === 'shared';
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const asset = picked ? links?.project.assets?.[picked] : undefined;
  const looks = useMemo(
    () => new Map(links ? castFor(links.project, links.flow, { kind: 'scene', sceneIndex: place.sceneIndex }).map((entry) => [entry.asset.id, entry.variant]) : []),
    [links, place.sceneIndex],
  );
  const { effect, inLine } = useMemo(() => {
    if (!links || !asset) return {};
    const does = (span: 'scene' | 'line') => linkEffect(links.project, links.flow, { ...choiceFor(suggestion, asset.id, place, span), assetId: asset.id }, place.scriptId, links.scriptScenes());
    return { effect: does('scene'), inLine: shared ? does('line') : undefined };
  }, [links, asset, suggestion, place, shared]);
  if (!links) return null;
  const { project } = links;
  const said = `“${suggestion.words}”`;
  const guess = picked === suggestion.assetIds[0];
  const says = (of: typeof effect) => (asset && of && (of.refused ?? effectText(asset.name, of))) || 'No scene or shot changes.';

  const answer = async (choice: NameChoice, done: string) => {
    const undo = undoOf(project, choice);
    setSaving(true);
    setProblem('');
    const result = await links.chooseName(choice);
    setSaving(false);
    if (!result.ok) return setProblem(result.message);
    toast.success(done, undefined, 6000, {
      label: 'Undo',
      onClick: async () => {
        const back = await links.chooseName(undo);
        if (!back.ok) toast.error(back.message);
      },
    });
    onDone();
    steps?.answered();
  };
  const link = (span?: 'line') => asset && void answer(
    choiceFor(suggestion, asset.id, place, span),
    `${said} now means ${asset.name}${shared ? (span ? ' in this line' : ` in scene ${place.sceneIndex + 1}`) : ''}`,
  );
  const row = (id: string) => {
    const found = project.assets?.[id];
    return found && (
      <>
        <AssetFace project={project} asset={found} variant={looks.get(id)} className={shared ? 'size-10 text-sm' : 'size-7 text-xs'} />
        <span className="min-w-0 truncate">{[found.name, shared && (looks.get(id) ?? resolveAssetVariant(found)).label, found.tags?.[0] ?? found.coreDescription?.slice(0, 32)].filter(Boolean).join(' · ')}</span>
      </>
    );
  };

  return (
    <div role="group" aria-label={`Check ${said}`}>
      <p className="font-semibold">
        {shared ? `Which ${suggestion.words}?` : !asset ? `Who or what is ${said}?` : guess ? `Is ${said} ${asset.name}?` : `Link ${said} to ${asset.name}?`}
      </p>
      {asset && !shared ? (
        <div className="mt-2 flex items-center gap-2 text-xs text-text-secondary">
          <AssetFace project={project} asset={asset} className="size-10 text-sm" />
          <span>{says(effect)}</span>
        </div>
      ) : (
        <ul className="mt-2 grid gap-1">
          {suggestion.assetIds.map((id) => (
            <li key={id}>
              <button
                type="button"
                aria-pressed={picked === id}
                onClick={() => setPicked(id)}
                className="flex w-full items-center gap-2 rounded-md p-1 text-left hover:bg-hover aria-pressed:bg-hover aria-pressed:ring-1 aria-pressed:ring-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
              >
                {row(id)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {shared && asset && <p className="mt-2 text-xs text-text-secondary">{says(effect)}{says(inLine) !== says(effect) && ` Only this line: ${says(inLine)}`}</p>}
      {problem && <p role="alert" className="mt-2 text-xs text-danger">{problem}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {asset && !effect?.refused && (
          <Button size="sm" variant="secondary" loading={saving} onClick={() => link()}>
            {shared ? 'In this scene' : effect!.links > 1 ? `Link all ${effect!.links}` : 'Link'}
          </Button>
        )}
        {shared && asset && !inLine?.refused && <Button size="sm" variant="quiet" disabled={saving} onClick={() => link('line')}>Only this line</Button>}
        {/* Words someone else has cannot be an alias, so a shared name offers only those who have it. */}
        {!shared && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="sm" variant="quiet" disabled={saving}>Someone else</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[60vh] max-w-72 overflow-y-auto">
            {Object.values(project.assets ?? {})
              .filter(({ id }) => id !== picked)
              .sort((a, b) => a.name.localeCompare(b.name))
              .map(({ id }) => <DropdownMenuItem key={id} onSelect={() => setPicked(id)}>{row(id)}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>}
        <Button
          size="sm"
          variant="quiet"
          disabled={saving}
          onClick={() => void answer({ kind: 'ignore', words: suggestion.words }, `${said} is not a name`)}
        >
          Not a name
        </Button>
      </div>
      {steps && steps.of > 1 && (
        <div className="mt-3 flex items-center justify-between border-t border-subtle pt-2 text-xs text-text-secondary">
          <span>{steps.at + 1} of {steps.of}</span>
          <Button size="sm" variant="quiet" disabled={saving} onClick={steps.next}>Next</Button>
        </div>
      )}
    </div>
  );
}
