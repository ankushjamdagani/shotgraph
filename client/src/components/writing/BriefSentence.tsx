import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { BRIEF_LABELS, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { resolveAncestorIdea } from '../../../../server/src/domain/idea';
import { apiJson } from '../../services/api';
import type { FilmProject, VersionNode } from '../../types';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { briefChanges } from './briefChanges';
import { ChoiceMenu, RuntimeMenu } from './BriefMenu';
import { articleFor, briefWords, clockWords, parseBriefField, toggleRule, type BriefField } from './briefWords';

export type SaveBrief = (field: BriefField, value: CreativeBrief[BriefField]) => Promise<boolean>;

export function useBriefSave(
  project: FilmProject,
  node: VersionNode | undefined,
  ensure: () => Promise<VersionNode | undefined>,
  update: (project: FilmProject) => void,
) {
  const latest = useRef({ project, node });
  const queue = useRef(Promise.resolve(true));
  // Keep the editor mounted when its first save assigns an id.
  const [scope, setScope] = useState({ id: node?.id, key: 0 });
  if (scope.id !== node?.id) {
    setScope({ id: node?.id, key: scope.id ? scope.key + 1 : scope.key });
  }
  useLayoutEffect(() => {
    latest.current = { project, node };
  }, [project, node]);

  const onSave: SaveBrief = (field, value) => {
    const save = async () => {
      const target = node ?? latest.current.node ?? (await ensure());
      if (!target) return false;
      const current = latest.current;
      const base = current.node?.id === target.id
        ? current.node
        : current.project.nodes[target.id] ?? target;
      const next = { ...base.creativeBrief, [field]: value };
      const creativeBrief = target.stage === 'story'
        ? briefChanges(resolveAncestorIdea(current.project, base)?.creativeBrief ?? {}, next)
        : next;
      const result = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${target.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ creativeBrief }),
      });
      const saved = result.project.nodes[target.id];
      if (!saved) return false;
      // The next queued write can run before React renders the response.
      if (!latest.current.node || latest.current.node.id === target.id) {
        latest.current = { project: result.project, node: saved };
      }
      update(result.project);
      return true;
    };
    queue.current = queue.current.then(save).catch(() => false);
    return queue.current;
  };
  return { onSave, key: scope.key };
}

/** Marks words in a sentence as fields: a warm tint and a dashed line under them, and a light fill on hover and while open. */
export const EDITABLE_WORD =
  'editable-word rounded-t focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus [box-decoration-break:clone]';

/** The part of the page that shows `element`: its scroller, within the window. */
function visibleArea(element: HTMLElement) {
  let scroller = element.parentElement;
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
  const box = scroller?.getBoundingClientRect();
  return { top: Math.max(0, box?.top ?? 0), bottom: Math.min(window.innerHeight, box?.bottom ?? Infinity) };
}

const empty = { durationSec: 'length', mood: 'mood', style: 'style', genre: 'genre', kind: 'film', language: 'any language', rules: 'Add a rule' };
type Change = { value: CreativeBrief[BriefField]; failed?: boolean };

export function BriefSentence({ value, onSave, label, editing, onEditingChange, inherited, lead: before, onDone }: {
  value: CreativeBrief;
  onSave: SaveBrief;
  label: string;
  editing?: BriefField | null;
  onEditingChange?: (field: BriefField | null) => void;
  /** What a cleared field goes back to. */
  inherited?: CreativeBrief;
  /** Starts the paragraph. */
  lead?: ReactNode;
  /** Ends the paragraph with a Done button. */
  onDone?: () => void;
}) {
  const [local, setLocal] = useState<BriefField | null>(null);
  const field = editing === undefined ? local : editing;
  function open(next: BriefField | null) {
    setLocal(next);
    onEditingChange?.(next);
  }
  const group = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [changes, setChanges] = useState<Partial<Record<BriefField, Change>>>({});
  const pending = useRef(Promise.resolve(true));
  const shown = (key: BriefField) => changes[key] ? changes[key].value : value[key];
  const words = (key: BriefField) => briefWords(key, shown(key));
  // A list opens unfiltered. The rules and the length are edited as they are.
  const inBox = (key: BriefField, saved: CreativeBrief[BriefField]) =>
    key === 'rules' ? String(saved ?? '') : key === 'durationSec' && typeof saved === 'number' ? clockWords(saved) : '';
  const initial = field ? inBox(field, shown(field)) : '';
  const [draft, setDraft] = useState({ field, original: initial, text: initial, error: '' });
  if (draft.field !== field) {
    // Take a snapshot on opening, even if another save refreshes value while typing.
    setDraft({ field, original: initial, text: initial, error: '' });
  }
  const { original, text, error } = draft;
  const active = useRef(field);

  useLayoutEffect(() => {
    active.current = field;
    if (!field) return;
    const root = group.current;
    const positionMenu = () => {
      const menuEl = menu.current;
      if (!root || !menuEl) return;
      const button = root.querySelector<HTMLElement>(`[data-field="${field}"]`);
      if (!button) return;
      const maxLeft = Math.max(0, root.clientWidth - menuEl.offsetWidth);
      const left = Math.max(0, Math.min(button.offsetLeft, maxLeft));
      const below = button.offsetTop + button.offsetHeight + 6;
      const above = button.offsetTop - menuEl.offsetHeight - 6;
      const word = button.getBoundingClientRect();
      const page = visibleArea(root);
      const needed = menuEl.offsetHeight + 12;
      const top = word.bottom + needed > page.bottom && word.top - needed > page.top ? above : below;
      menuEl.style.left = `${left}px`;
      menuEl.style.top = `${top}px`;
    };
    positionMenu();
    const input = root?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
    input?.focus();
    input?.select();
    const picked = menu.current?.querySelector<HTMLElement>('[data-choice][aria-pressed="true"]');
    const list = picked?.closest<HTMLElement>('[role="group"]');
    if (picked && list) list.scrollTop = picked.offsetTop - list.clientHeight / 2;
    window.addEventListener('resize', positionMenu);
    return () => window.removeEventListener('resize', positionMenu);
  }, [field]);

  function save(key: BriefField, next: CreativeBrief[BriefField]) {
    const change = { value: next };
    setChanges(prev => ({ ...prev, [key]: change }));
    pending.current = onSave(key, next).catch(() => false).then(ok => {
      setChanges(prev => {
        if (prev[key] !== change) return prev;
        const copy = { ...prev };
        if (ok) delete copy[key];
        else copy[key] = { ...change, failed: true };
        return copy;
      });
      return ok;
    });
  }

  function close(restore = false) {
    active.current = null;
    open(null);
    if (restore && field) requestAnimationFrame(() => {
      if (!active.current) group.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus();
    });
  }

  function commit(input = text, restore = false) {
    if (!field || active.current !== field) return true;
    if (input !== original) {
      const parsed = parseBriefField(field, input);
      if (parsed.error) {
        setDraft({ ...draft, error: parsed.error });
        // Only after Enter: taking focus back on blur would trap the user here.
        if (restore) group.current?.querySelector<HTMLElement>('input, textarea')?.focus();
        return false;
      }
      if (parsed.value !== shown(field)) save(field, parsed.value);
    }
    close(restore);
    return true;
  }

  /** Saves a choice and closes. */
  function pick(next: CreativeBrief[BriefField]) {
    if (!field) return;
    if (next !== shown(field)) save(field, next);
    close(true);
  }

  /** Saves a length and leaves the menu open for the next step. */
  function stepTo(seconds: number) {
    setDraft({ field, original: clockWords(seconds), text: clockWords(seconds), error: '' });
    save('durationSec', seconds);
  }

  /** Rules add up, so picking one saves it and leaves the menu open for the next. */
  function pickRule(rule: string) {
    const parsed = parseBriefField('rules', toggleRule(text, rule));
    if (parsed.error) return setDraft({ ...draft, error: parsed.error });
    const next = String(parsed.value ?? '');
    setDraft({ field, original: next, text: next, error: '' });
    save('rules', parsed.value);
  }

  // Window blur can fire with or without a corresponding focusout.
  useEffect(() => {
    if (!field) return;
    const leave = () => commit();
    window.addEventListener('blur', leave);
    return () => window.removeEventListener('blur', leave);
  });

  // An open menu is no change yet.
  useHudDraft(Boolean((field && text !== original) || Object.keys(changes).length), async () => {
    if (!commit() || Object.values(changes).some(change => change.failed)) return false;
    return pending.current;
  });

  function part(key: BriefField) {
    const name = BRIEF_LABELS[key];
    const word = words(key);
    const openNow = field === key;
    return <button key={key} type="button" data-field={key} aria-label={name + ': ' + (word || 'not set')}
      aria-expanded={openNow}
      className={`max-w-full whitespace-pre-wrap text-left [overflow-wrap:anywhere] ${EDITABLE_WORD}`}
      data-unset={word ? undefined : ''}
      onClick={() => { if (openNow) commit(text, true); else if (commit()) open(key); }}>
      {word || empty[key]}
    </button>;
  }

  const lead = ['mood', 'durationSec', 'style', 'genre'] as const;
  const set = lead.filter(key => words(key));
  const unset = lead.filter(key => !words(key));
  const unsetInOrder = lead.length === unset.length ? (['durationSec', 'mood', 'style', 'genre'] as const) : unset;
  const typing = {
    text,
    error,
    onText: (next: string) => setDraft({ ...draft, text: next, error: '' }),
    onSubmit: () => { commit(text, true); },
  };

  return (
    <div ref={group} role="group" aria-label={label} data-no-selection-toolbar="true"
      className="relative text-writing text-text-muted"
      onMouseDown={event => {
        // Some browsers blur the input without focusing the clicked button.
        if (field && event.target instanceof HTMLButtonElement) event.preventDefault();
      }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) commit(); }}
      onKeyDown={event => {
        if (field && event.key === 'Escape') {
          event.stopPropagation();
          close(true);
        }
      }}>
      {before}
      {/* What is set describes the film; what is not follows it: "A mystery film of any length, mood and style, in any language." */}
      {articleFor(set.map(words)[0] || words('kind') || empty.kind)}{' '}
      {set.map(key => <Fragment key={key}>{part(key)} </Fragment>)}
      {part('kind')}
      {unsetInOrder.map((key, i) => <Fragment key={key}>{!i ? ' of any ' : i === unset.length - 1 ? ' and ' : ', '}{part(key)}</Fragment>)}
      {unset.length ? ', in ' : ' in '}{part('language')}. {part('rules')}
      {onDone && <>
        {' '}
        <button type="button" onClick={() => { if (commit()) onDone(); }}
          className="ml-1 rounded text-sm text-text-primary hover:underline focus-visible:outline-2 focus-visible:outline-focus">Done</button>
      </>}
      {field && (
        <div ref={menu}
          className={`absolute z-30 max-w-full overflow-hidden rounded-lg border border-subtle bg-surface text-sm text-text-primary shadow-dialog ${field === 'durationSec' ? 'w-[290px]' : 'w-[260px]'}`}>
          {field === 'durationSec' ? (
            <RuntimeMenu {...typing} value={shown(field) as number | undefined}
              onStep={stepTo} onPick={pick} />
          ) : (
            <ChoiceMenu key={field} {...typing} field={field} value={shown(field) as string | undefined}
              onPick={choice => (field === 'rules' ? pickRule(choice) : pick(parseBriefField(field, choice).value))} />
          )}
          {shown(field) !== undefined && shown(field) !== inherited?.[field] && (
            <div className="border-t border-subtle p-1.5">
              <button type="button"
                className="w-full rounded-md px-3 py-1.5 text-left text-sm text-text-muted hover:bg-hover hover:text-text-primary"
                onClick={() => pick(undefined)}>{inherited?.[field] === undefined ? 'Clear' : `Reset to ${briefWords(field, inherited[field])}`}</button>
            </div>
          )}
        </div>
      )}
      {Object.entries(changes).map(([key, change]) => change.failed && (
        <div key={key} role="alert" className="text-sm text-warning">
          {BRIEF_LABELS[key as BriefField]} · Not saved <button type="button" className="underline"
            onClick={() => save(key as BriefField, change.value)}>Retry</button>
        </div>
      ))}
    </div>
  );
}
