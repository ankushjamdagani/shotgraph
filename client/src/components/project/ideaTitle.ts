const LONGEST = 48;
/** Words a title cannot end on. */
const LOOSE_END = /\s+(a|an|the|and|or|but|of|in|on|at|to|for|from|with|by|as|is|who|that|which|when|while|after|before|into|over|his|her|their|its)$/i;

/** A film's first name, from what its idea says: the first sentence, else its first clause, never cut inside a word. */
export function titleFromIdea(idea: string): string {
  const sentence = idea.trim().split(/[\n.!?]/)[0].trim();
  let title = sentence;
  if (title.length > LONGEST) {
    const clause = sentence.split(/[,;:–—]/)[0].trim();
    title = clause.length >= 8 && clause.length <= LONGEST ? clause : sentence.slice(0, LONGEST + 1).replace(/\s+\S*$/, '').slice(0, LONGEST);
    while (LOOSE_END.test(title)) title = title.replace(LOOSE_END, '');
  }
  return title.replace(/[\s,;:–—-]+$/, '');
}
