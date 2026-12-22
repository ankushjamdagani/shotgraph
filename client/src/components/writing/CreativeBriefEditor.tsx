import { HANGING_LABEL } from './pageGrid';
import { STORY_STRUCTURE_LABELS, storyStructureSchema, type StoryStructure } from '../../../../server/src/domain/story';
import { useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { PROJECT_MODES } from '../../../../server/src/domain/screenplay';
import { creativeBriefSchema, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { apiJson } from '../../services/api';
import type { FilmProject, VersionNode } from '../../types';
import { MoodPicker } from '../ui/mood-picker';

const field =
  'mt-1.5 block w-full rounded-lg border border-control bg-card px-3 py-2 text-sm text-text-primary focus-visible:outline-accent-primary';
export function BriefFields({
  value,
  change,
}: {
  value: CreativeBrief;
  change: (next: CreativeBrief) => void;
}) {
  const text = (
    key: 'genre' | 'tone' | 'language' | 'audience' | 'mood',
    label: string,
    placeholder: string,
    max: number,
  ) => (
    <label>
      {label}
      <input
        className={field}
        placeholder={placeholder}
        maxLength={max}
        minLength={key === 'language' ? 2 : undefined}
        value={value[key] ?? ''}
        onChange={(e) => change({ ...value, [key]: e.target.value || undefined })}
      />
    </label>
  );
  return (
    <div className="mt-5 grid gap-4 text-sm text-text-muted sm:grid-cols-2">
      <label>
        Content type
        <select
          className={field}
          value={value.mode ?? ''}
          onChange={(e) => change({ ...value, mode: PROJECT_MODES.find((m) => m === e.target.value) })}
        >
          <option value="">Undecided</option>
          {PROJECT_MODES.map((m) => (
            <option key={m} value={m}>
              {m[0].toUpperCase() + m.slice(1).replaceAll('_', ' ')}
            </option>
          ))}
        </select>
      </label>
      <label>
        Target duration (seconds)
        <input
          className={field}
          type="number"
          min="0.01"
          step="any"
          max="86400"
          placeholder="Undecided"
          value={value.durationSec ?? ''}
          onChange={(e) =>
            change({ ...value, durationSec: e.target.value ? Number(e.target.value) : undefined })
          }
        />
      </label>
      {text('genre', 'Genre', 'Psychological mystery', 100)}
      {text('language', 'Language', 'English', 32)}
      {text('mood', 'Mood', 'What should the audience feel?', 500)}
      {text('tone', 'Tone', 'How should the story be told?', 500)}
      <details className="sm:col-span-2">
        <summary className="cursor-pointer text-text-primary">Explore moods</summary>
        <MoodPicker
          variant="Cover flow"
          genre={value.genre}
          value={value.mood ?? ''}
          customMood={value.mood ?? ''}
          onChange={(mood) => {
            if (mood !== 'Custom prompt') change({ ...value, mood });
          }}
          onCustomMoodChange={(mood) => change({ ...value, mood })}
        />
      </details>
      <div className="sm:col-span-2">{text('audience', 'Audience', 'Who is this for?', 200)}</div>
      <label className="sm:col-span-2">
        Creative constraints
        <textarea
          className={field}
          maxLength={2000}
          placeholder="One location, no dialogue"
          value={value.constraints ?? ''}
          onChange={(e) => change({ ...value, constraints: e.target.value || undefined })}
        />
      </label>
    </div>
  );
}

export function CreativeBriefEditor({
  project,
  brief,
  structure,
  ensure,
  flush,
  update,
}: {
  project: FilmProject;
  brief: CreativeBrief;
  structure?: StoryStructure;
  ensure: () => Promise<VersionNode | undefined>;
  flush: () => Promise<boolean>;
  update: (project: FilmProject) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(brief);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const story = structure !== undefined;
  const [draftStructure, setDraftStructure] = useState<StoryStructure>(structure ?? 'three_act');
  const title = story ? 'Story brief' : 'Creative brief';
  const summary = [
    brief.mode?.replaceAll('_', ' '),
    structure && STORY_STRUCTURE_LABELS[structure],
    brief.genre,
    brief.mood,
    brief.tone,
    brief.durationSec && brief.durationSec + 's',
    brief.language,
    brief.audience,
    brief.constraints,
  ]
    .filter(Boolean)
    .join(' · ');
  async function save() {
    const parsed = creativeBriefSchema.safeParse(draft);
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    setBusy(true);
    try {
      if (!(await flush())) throw new Error('Save the current edit first.');
      const target = await ensure();
      if (!target) throw new Error('Could not open this draft.');
      const result = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/nodes/${target.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            creativeBrief: parsed.data,
            ...(story && { artifacts: { ...target.artifacts, structure: draftStructure } }),
          }),
        },
      );
      update(result.project);
      dialog.current?.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the brief.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div data-no-selection-toolbar="true">
      <button
        type="button"
        aria-label={'Edit ' + title.toLowerCase()}
        onClick={() => {
          setDraft(brief);
          setDraftStructure(structure ?? 'three_act');
          setError('');
          dialog.current?.showModal();
        }}
        className="relative flex w-full items-center gap-3 border-y border-subtle py-4 text-left text-sm hover:bg-hover"
      >
        <span className={`shrink-0 font-medium [@container_(min-width:620px)]:text-text-muted ${HANGING_LABEL}`}>{title}</span>
        <span className="min-w-0 flex-1 truncate text-text-muted first-letter:uppercase">
          {summary || 'Add direction'}
        </span>
        <ChevronRight size={16} />
      </button>
      <dialog
        ref={dialog}
        aria-label={title}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        className="m-auto max-h-[88dvh] w-[min(92vw,680px)] overflow-auto rounded-2xl border border-control bg-surface p-6 text-text-primary backdrop:bg-black/60"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <h2 className="text-xl font-semibold">{title}</h2>
          <p className="mt-1 text-sm text-text-muted">
            {story
              ? 'Changes guide future writing for this story only. Existing text stays as written.'
              : 'New stories start with this brief. Existing stories keep their own direction.'}
          </p>
          {story && (
            <label className="mt-5 block text-sm text-text-muted">
              Structure
              <select
                className={field}
                value={draftStructure}
                onChange={(event) => setDraftStructure(storyStructureSchema.parse(event.target.value))}
              >
                {storyStructureSchema.options.map((key) => (
                  <option key={key} value={key}>{STORY_STRUCTURE_LABELS[key]}</option>
                ))}
              </select>
            </label>
          )}
          <BriefFields value={draft} change={setDraft} />
          {error && <p role="alert">{error}</p>}
          <div className="mt-5 flex justify-end gap-4 text-sm">
            <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button disabled={busy} className="rounded-full bg-text-primary px-4 py-2 font-medium text-app">
              {busy ? 'Saving…' : 'Save brief'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
