export const SCRIPT_TEXT_FORMAT = 'dialogue-prompt-visual-text-v1';

export function scriptVisualAction(beats: unknown): string {
  if (!Array.isArray(beats)) return '';
  return beats.map(beat => typeof beat?.visualDescription === 'string' ? beat.visualDescription.trim() : '')
    .filter(Boolean).join('\n\n');
}

interface ScriptTextNode {
  stage: string;
  prompt?: string;
  artifacts: { textContent?: string; scriptBeats?: any[]; metadata?: Record<string, any> };
}

/** Only recover a legacy field when saved beats independently identify it as dialogue. */
export function recoverLegacyScriptText(node: ScriptTextNode): void {
  if (node.stage !== 'script' || node.prompt?.trim() || node.artifacts.metadata?.scriptTextFormat === SCRIPT_TEXT_FORMAT) return;
  const { scriptBeats: beats, textContent } = node.artifacts;
  if (!textContent?.trim() || !beats?.length || !beats.every(beat => typeof beat?.spokenVoiceover === 'string')) return;
  const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
  if (normalize(beats.map(beat => beat.spokenVoiceover).join(' ')) !== normalize(textContent)) return;
  node.prompt = textContent;
  node.artifacts.textContent = scriptVisualAction(beats);
  node.artifacts.metadata = { ...node.artifacts.metadata, scriptTextFormat: SCRIPT_TEXT_FORMAT, legacyGeneratedScriptText: textContent };
}
