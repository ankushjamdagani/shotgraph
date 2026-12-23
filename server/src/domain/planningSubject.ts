import { storyText } from './story.js';
import { withAnswers } from './idea.js';
import { compileScriptAction, type ScreenplayScene } from './screenplay.js';

interface PlanningNode {
  id: string;
  stage: string;
  parentId?: string | null;
  prompt?: string;
  artifacts: { ideaTurns?: { question: string; answer?: string }[]; pitch?: string; logLine?: string; synopsis?: string; payoff?: string; textContent?: string; scenes?: ScreenplayScene[] };
}
interface PlanningProject { nodes: Record<string, PlanningNode> }

/** Resolve visual intent without treating spoken dialogue as a shot description. */
export function planningSubject(project: PlanningProject, node: PlanningNode): string {
  const seen = new Set<string>();
  let current: PlanningNode | undefined = node;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const text =
      current.stage === 'script'
        ? compileScriptAction(current.artifacts.scenes) || current.artifacts.textContent
        : current.stage === 'story'
          ? storyText(current.artifacts) || current.prompt
          : current.stage === 'ideation'
            ? withAnswers(
                current.artifacts.pitch || current.artifacts.logLine || current.prompt || current.artifacts.textContent,
                current.artifacts.ideaTurns,
              )
            : current.prompt || current.artifacts.textContent;
    if (typeof text === 'string' && text.trim()) return text.trim();
    current = project.nodes[current.parentId ?? ''];
  }
  return '';
}
