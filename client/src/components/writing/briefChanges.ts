import { BRIEF_FIELDS, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';

/** What a Story must store so that everything else keeps following the Idea. */
export function briefChanges(idea: CreativeBrief, next: CreativeBrief): CreativeBrief {
  return Object.fromEntries(
    BRIEF_FIELDS.filter((field) => next[field] !== undefined && next[field] !== '' && next[field] !== idea[field])
      .map((field) => [field, next[field]]),
  );
}
