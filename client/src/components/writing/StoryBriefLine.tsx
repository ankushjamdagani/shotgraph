import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { BriefSentence, EDITABLE_WORD, type SaveBrief } from './BriefSentence';
import { briefWords, storyDifferences, type BriefField } from './briefWords';

/** How the story is told and where its brief differs from the idea's. Opens into the whole brief, in the same place. */
export function StoryBriefLine({ structure, idea, own, onSave }: {
  /** Starts the paragraph: "Told in …". */
  structure: ReactNode;
  idea: CreativeBrief;
  own: CreativeBrief;
  onSave: SaveBrief;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState<BriefField | null>(null);
  const differences = storyDifferences(idea, own);
  const root = useRef<HTMLDivElement>(null);
  const wasExpanded = useRef(false);
  // The button that opens or closes the sentence disappears, so focus moves to what replaced it.
  useLayoutEffect(() => {
    if (expanded === wasExpanded.current) return;
    wasExpanded.current = expanded;
    if (editing) return;
    if (root.current?.contains(document.activeElement) || document.activeElement === document.body) {
      root.current?.querySelector<HTMLElement>(expanded ? '[data-field]' : '[data-change]')?.focus();
    }
  }, [expanded, editing]);

  const save: SaveBrief = async (field, value) => {
    const ok = await onSave(field, value);
    if (!ok) setExpanded(true);
    return ok;
  };
  const lead = <>Told in {structure}. </>;

  return (
    <div ref={root} data-no-selection-toolbar="true" className="text-writing text-text-muted"
      onKeyDown={event => {
        if (event.key === 'Escape' && !editing) setExpanded(false);
      }}>
      {!expanded && (
        <p>
          {lead}
          Same brief as the idea{differences.length > 0 && ', except for '}
          {differences.map((field, index) => (
            <Fragment key={field}>
              {index > 0 && index === differences.length - 1 && 'and '}
              {/* Keeps the punctuation on the line of its word. */}
              <span className="whitespace-nowrap">
                <button type="button" className={`max-w-full whitespace-normal text-left [overflow-wrap:anywhere] ${EDITABLE_WORD} text-text-primary`}
                  onClick={() => { setExpanded(true); setEditing(field); }}>{briefWords(field, own[field])}</button>
                {index < differences.length - 2 && ','}
                {index === differences.length - 1 && '.'}
              </span>{' '}
            </Fragment>
          ))}
          {!differences.length && '. '}
          <button type="button" data-change onClick={() => setExpanded(true)}
            className="ml-1 rounded text-sm text-text-muted transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none">
            Change for this story
          </button>
        </p>
      )}
      <div hidden={!expanded}>
        <BriefSentence label="Story brief" value={{ ...idea, ...own }} inherited={idea} onSave={save}
          editing={editing} onEditingChange={setEditing}
          lead={expanded && lead} onDone={() => setExpanded(false)} />
      </div>
    </div>
  );
}
