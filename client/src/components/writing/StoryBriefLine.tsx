import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { BriefSentence, EDITABLE_WORD, type SaveBrief } from './BriefSentence';
import { articleFor, briefWords, storyDifferences, type BriefField } from './briefWords';

const phrases = {
  durationSec: 'it is',
  genre: 'the genre is',
  language: 'it is in',
  rules: 'the rules are',
};

export function StoryBriefLine({ structure, idea, own, onSave }: {
  /** Finishes the sentence: "told in …". */
  structure: ReactNode;
  idea: CreativeBrief;
  own: CreativeBrief;
  onSave: SaveBrief;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState<BriefField | null>(null);
  const [failed, setFailed] = useState<BriefField | null>(null);
  const differences = storyDifferences(idea, own);
  const root = useRef<HTMLDivElement>(null);
  const wasExpanded = useRef(false);
  // The button that opens or closes the sentence disappears, so focus moves to what replaced it.
  useLayoutEffect(() => {
    if (expanded === wasExpanded.current) return;
    wasExpanded.current = expanded;
    if (root.current?.contains(document.activeElement) || document.activeElement === document.body) {
      root.current?.querySelector<HTMLElement>(expanded ? '[data-expanded] input, [data-expanded] textarea, [data-expanded] button' : '[data-change]')?.focus();
    }
  }, [expanded]);

  const save: SaveBrief = async (field, value) => {
    const ok = await onSave(field, value);
    if (!ok) setExpanded(true);
    else setFailed(previous => previous === field ? null : previous);
    return ok;
  };

  async function reset(field: BriefField) {
    setFailed(await onSave(field, undefined) ? null : field);
  }

  return (
    <div ref={root} data-no-selection-toolbar="true" className="text-[17px] leading-relaxed text-text-muted"
      onKeyDown={event => {
        if (event.key === 'Escape' && !editing) setExpanded(false);
      }}>
      Same brief as the idea{differences.length > 0 && ', except '}
      {differences.map((field, index) => {
        const words = briefWords(field, own[field]);
        return (
          <Fragment key={field}>
            {index > 0 && (index === differences.length - 1 ? ' and ' : ', ')}
            {field === 'mode' ? 'it is ' + articleFor(words).toLowerCase() : phrases[field]}{' '}
            <button type="button" className={`max-w-full text-left [overflow-wrap:anywhere] ${EDITABLE_WORD} text-warning`}
              onClick={() => { setExpanded(true); setEditing(field); }}>{words}</button>
          </Fragment>
        );
      })}
      {', told in '}{structure}.{' '}
      {differences.map(field => (
        <button type="button" key={field} onClick={() => void reset(field)}
          className="mr-4 max-w-full text-left text-[15px] underline underline-offset-4 [overflow-wrap:anywhere]">
          {idea[field] === undefined ? 'Remove ' + briefWords(field, own[field]) : 'Reset to ' + briefWords(field, idea[field])}
        </button>
      ))}
      {failed && <span role="alert" className="text-warning">Not saved <button type="button" onClick={() => void reset(failed)}>Retry</button></span>}
      {!expanded && (
        <button type="button" data-change className="text-[15px] text-text-primary hover:underline"
          onClick={() => setExpanded(true)}>Change for this story</button>
      )}
      <div data-expanded hidden={!expanded} className="mt-3">
        <BriefSentence label="Story brief" value={{ ...idea, ...own }} onSave={save}
          editing={editing} onEditingChange={setEditing} />
        <button type="button" className="text-[15px] text-text-primary hover:underline"
          onClick={() => { if (!editing) setExpanded(false); }}>Done</button>
      </div>
    </div>
  );
}
