import type { ProjectIntent, ProjectMode } from '../../../../server/src/domain/screenplay';

/**
 * Project intent sent by the settings form. Fields the form edits replace the saved ones; a cleared genre is
 * removed rather than falling back to the saved value. The server replaces `projectIntent` as a whole.
 */
export function buildProjectIntent(
  saved: Partial<ProjectIntent> | undefined,
  form: { mode: ProjectMode; genre: string; language: string },
): ProjectIntent {
  const { genre: _savedGenre, ...rest } = saved ?? {};
  const genre = form.genre.trim();
  return {
    ...rest,
    mode: form.mode,
    ...(genre ? { genre } : {}),
    language: form.language.trim() || 'en',
    constraints: saved?.constraints ?? [],
  };
}
