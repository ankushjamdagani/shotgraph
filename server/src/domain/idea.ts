import { z } from 'zod';

export const ideaScaleSchema = z.enum(['contained', 'multi_location', 'expansive']);
export type IdeaScale = z.infer<typeof ideaScaleSchema>;

export const ideaFieldsSchema = z.object({
  pitch: z.string().optional(),
  logLine: z.string().optional(),
  dramaticQuestion: z.string().optional(),
  payoff: z.string().optional(),
  formatNotes: z.string().optional(),
  tags: z.array(z.string()).optional(),
});
export type IdeaFields = z.infer<typeof ideaFieldsSchema>;

export const IDEA_FIELD_LABELS: Record<keyof IdeaFields, string> = {
  pitch: 'Pitch',
  logLine: 'Logline',
  dramaticQuestion: 'Dramatic question',
  payoff: 'Ending payoff',
  formatNotes: 'Format notes',
  tags: 'Tags',
};

export const answeredQuestionSchema = z.object({ question: z.string(), answer: z.string() });
export type AnsweredQuestion = z.infer<typeof answeredQuestionSchema>;

/** What a prompt gets from an Idea. An Idea stores its answers in `ideaTurns`, never in `answers`. */
export const ideaInputSchema = ideaFieldsSchema.extend({ answers: z.array(answeredQuestionSchema).optional() });
export type IdeaInput = z.infer<typeof ideaInputSchema>;

type Turns = ReadonlyArray<{ question: string; answer?: string }>;

/** Undefined when nothing is answered, so it disappears from JSON. */
export function ideaAnswers(turns: Turns = []): AnsweredQuestion[] | undefined {
  const answers = turns.flatMap(({ question, answer }) => (answer?.trim() ? [{ question, answer }] : []));
  return answers.length ? answers : undefined;
}

export const answersText = (turns?: Turns) =>
  (ideaAnswers(turns) ?? []).map(({ question, answer }) => `${question}\n${answer}`).join('\n\n');

/** For places that only need what is true of the film: word counts, a subject to plan from. */
export const withAnswers = (text: string | undefined, turns?: Turns) =>
  [text, ...(ideaAnswers(turns) ?? []).map(({ answer }) => answer)].filter(Boolean).join('\n\n');

export function ideaInput(node: {
  prompt?: string;
  artifacts?: IdeaFields & { notes?: string; ideaTurns?: Turns };
}): IdeaInput | undefined {
  const a = node.artifacts ?? {};
  const input: IdeaInput = {
    pitch: (a.pitch ?? node.prompt)?.trim(),
    logLine: a.logLine?.trim(),
    dramaticQuestion: a.dramaticQuestion?.trim(),
    payoff: a.payoff?.trim(),
    formatNotes: [a.notes, a.formatNotes].filter(Boolean).join('\n\n'),
    tags: a.tags?.length ? a.tags : undefined,
    answers: ideaAnswers(a.ideaTurns),
  };
  const filled = Object.fromEntries(Object.entries(input).filter(([, value]) => value)) as IdeaInput;
  return Object.keys(filled).length ? filled : undefined;
}

const EXPANSIVE_SCALE_RE =
  /\b(interstellar|galactic|galaxy|universe|multiverse|world[- ]?building|empire|empires|kingdom|kingdoms|faction|factions|war|wars|warfare|army|armies|legion|legions|apocalypse|post-apocalyptic|civilization|planet|planets|planetary|realm|realms|dynasty|rebellion|uprising|invasion)\b/i;

const MULTI_LOCATION_SCALE_RE =
  /\b(chase|chases|pursuit|highway|freeway|motorway|interstate|convoy|multi[- ]?vehicle|vehicles|road[- ]?trip|journey|odyssey|quest|trek|voyage|tour|expedition|heist|crew|squad|gang|several\s+(?:places|locations|cities|stops)|across\s+(?:the\s+)?(?:city|country|town|state|desert|mountains)|train|flight|airport|hotel|hospital|city)\b/i;

/**
 * Infers a production scale from raw idea/answer text.
 */
export function inferIdeaScale(text: string): IdeaScale {
  if (EXPANSIVE_SCALE_RE.test(text)) return 'expansive';
  if (MULTI_LOCATION_SCALE_RE.test(text)) return 'multi_location';
  return 'contained';
}

export interface IdeaAncestryNode {
  id: string;
  stage: string;
  parentId?: string | null;
}

export interface IdeaAncestryEdge {
  sourceNodeId: string;
  targetNodeId: string;
}

/**
 * Resolves the Idea node for a target node by walking parentId and incoming edges.
 * Falls back to the project's single Idea only when there is exactly one Idea in the project.
 */
export function resolveAncestorIdea<T extends IdeaAncestryNode>(
  project: { nodes: Record<string, T>; edges?: Record<string, IdeaAncestryEdge> },
  startNode?: T,
): T | undefined {
  if (startNode) {
    if (startNode.stage === 'ideation') return startNode;
    const incomingByTarget = new Map<string, string[]>();
    for (const edge of Object.values(project.edges ?? {})) {
      const list = incomingByTarget.get(edge.targetNodeId);
      if (list) list.push(edge.sourceNodeId);
      else incomingByTarget.set(edge.targetNodeId, [edge.sourceNodeId]);
    }
    const visited = new Set<string>([startNode.id]);
    const queue: T[] = [startNode];
    while (queue.length > 0) {
      const current = queue.shift()!;
      const candidateIds: string[] = [];
      if (current.parentId) candidateIds.push(current.parentId);
      const edgeParents = incomingByTarget.get(current.id);
      if (edgeParents) candidateIds.push(...edgeParents);
      for (const parentId of candidateIds) {
        if (visited.has(parentId)) continue;
        visited.add(parentId);
        const parent = project.nodes[parentId];
        if (!parent) continue;
        if (parent.stage === 'ideation') return parent;
        queue.push(parent);
      }
    }
  }
  const ideas = Object.values(project.nodes).filter((node) => node.stage === 'ideation');
  return ideas.length === 1 ? ideas[0] : undefined;
}
