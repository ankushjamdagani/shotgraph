import { useEffect } from 'react';
import { useControls } from 'leva';
import { SCRIPT_PAPERS, type ScriptPaper } from './useScriptPaper';

/** Development only: adds the script's paper to the panel that `IdeaLayoutPanel` shows. */
export default function ScriptPaperPanel({ paper, onChange }: { paper: ScriptPaper; onChange: (next: ScriptPaper) => void }) {
  const { scriptPaper } = useControls({
    scriptPaper: { label: 'Script paper', value: paper, options: SCRIPT_PAPERS as Record<string, ScriptPaper> },
  });
  useEffect(() => onChange(scriptPaper), [scriptPaper, onChange]);
  return null;
}
