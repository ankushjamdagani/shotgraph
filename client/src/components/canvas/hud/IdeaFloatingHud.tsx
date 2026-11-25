import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch } from '../../../services/api';
import React, { useRef, useState } from 'react';
import { useProjectEditor } from '../../../services/projectEditing';
import { VersionNode, FilmProject } from '../../../types.js';
import { Lightbulb, Copy, Check, X, Sparkles, Loader2, ArrowRight } from 'lucide-react';
import { toast } from '../../../services/toastService.js';
import {
  EMPTY_IDEA_FIELDS,
  IdeaAnswer,
  IdeaFieldsEditor,
  IdeaQuestion,
  IdeaQuestionsCard,
  IdeaStructuredFields,
} from '../../idea/IdeaSharpenFlow';
import { Button } from '../../ui';
import { cn } from '../../ui/cn';

interface IdeaFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
}

function readIdeaFields(node: VersionNode): IdeaStructuredFields {
  return {
    logLine: node.artifacts?.logLine || node.artifacts?.textContent || '',
    protagonist: {
      nameOrRole: node.artifacts?.protagonist?.nameOrRole || '',
      want: node.artifacts?.protagonist?.want || '',
      flaw: node.artifacts?.protagonist?.flaw || '',
    },
    opposition: node.artifacts?.opposition || '',
    stakes: node.artifacts?.stakes || '',
    dramaticQuestion: node.artifacts?.dramaticQuestion || '',
    endingFeel: node.artifacts?.endingFeel || '',
    scale: node.artifacts?.scale || 'contained',
  };
}

export const IdeaFloatingHud: React.FC<IdeaFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onClose,
  onAutoAddNextStage,
}) => {
  const [promptText, setPromptText] = useState(node.prompt || '');
  const [ideaFields, setIdeaFields] = useState<IdeaStructuredFields>(() => readIdeaFields(node));
  const [activeTab, setActiveTab] = useState<'pitch' | 'details'>(() =>
    node.artifacts?.logLine || node.artifacts?.dramaticQuestion ? 'details' : 'pitch',
  );
  const [questions, setQuestions] = useState<IdeaQuestion[]>([]);
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);
  const [isLoadingNextQuestion, setIsLoadingNextQuestion] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [sharpenError, setSharpenError] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const editor = useProjectEditor();
  const draft = { promptText, ideaFields };
  const currentDraft = useRef(draft);
  currentDraft.current = draft;

  const initialFields = useRef(readIdeaFields(node));
  const isDirty =
    promptText !== (node.prompt || '') ||
    JSON.stringify(ideaFields) !== JSON.stringify(initialFields.current);

  const handleSaveIdea = async () => {
    try {
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptText,
          artifacts: {
            ...node.artifacts,
            logLine: ideaFields.logLine,
            protagonist: ideaFields.protagonist,
            opposition: ideaFields.opposition,
            stakes: ideaFields.stakes,
            dramaticQuestion: ideaFields.dramaticQuestion,
            endingFeel: ideaFields.endingFeel,
            scale: ideaFields.scale,
          },
        }),
      });
      const data = await res.json();
      if (data.success && data.node) {
        initialFields.current = currentDraft.current.ideaFields;
        onUpdateProject(data.project);
        setIsSaved(true);
        setTimeout(() => setIsSaved(false), 2000);
        return true;
      }
    } catch (err) {
      console.error('Failed to update idea:', err);
      toast.error('Failed to save idea changes');
    }
    return false;
  };

  useHudDraft(isDirty, handleSaveIdea, {
    signature: JSON.stringify({ promptText, ideaFields }),
  });

  const handleStartSharpen = async () => {
    if (!promptText.trim()) {
      toast.error('Enter your raw pitch first.');
      return;
    }
    setSharpenError('');
    setIsLoadingQuestions(true);
    try {
      if (!(await (editor ? editor.save(async () => {}) : handleSaveIdea()))) {
        setSharpenError('Save your Idea changes before sharpening.');
        return;
      }
      const res = await apiFetch('/api/skills/execute', {
        errorToast: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: 'skill-idea-sharpen',
          projectId: project.id,
          modelEngine: node.modelEngine,
          modelName: node.modelName?.trim() || undefined,
          input: {
            mode: 'next_question',
            rawIdea: promptText.trim(),
            genre: project.projectIntent?.genre,
            targetDurationSec: project.targetDurationSec,
            existingIdea: ideaFields.logLine ? ideaFields : undefined,
            answers: [],
          },
        }),
      });
      const data = await res.json();
      if (res.ok && data.result?.done) {
        setIsLoadingQuestions(false);
        await handleCompleteQuestions([]);
        return;
      }
      if (res.ok && data.result?.question) {
        setQuestions([data.result.question]);
        setActiveTab('pitch');
      } else {
        throw new Error(data.error || 'Could not generate questions for this idea.');
      }
    } catch (err: any) {
      setSharpenError(err?.message || 'Could not sharpen idea with engine.');
    } finally {
      setIsLoadingQuestions(false);
    }
  };

  const handleRequestNextQuestion = async (
    answersSoFar: IdeaAnswer[],
    fromIndex: number,
  ): Promise<'next' | 'done' | 'error'> => {
    setSharpenError('');
    setIsLoadingNextQuestion(true);
    try {
      const res = await apiFetch('/api/skills/execute', {
        errorToast: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: 'skill-idea-sharpen',
          projectId: project.id,
          modelEngine: node.modelEngine,
          modelName: node.modelName?.trim() || undefined,
          input: {
            mode: 'next_question',
            rawIdea: promptText.trim(),
            genre: project.projectIntent?.genre,
            targetDurationSec: project.targetDurationSec,
            existingIdea: ideaFields.logLine ? ideaFields : undefined,
            answers: answersSoFar,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not load next question.');
      }
      if (data.result?.done || !data.result?.question) {
        return 'done';
      }
      setQuestions((prev) => [...prev.slice(0, fromIndex + 1), data.result.question]);
      return 'next';
    } catch (err: any) {
      setSharpenError(err?.message || 'Could not load next question.');
      return 'error';
    } finally {
      setIsLoadingNextQuestion(false);
    }
  };

  const handleCompleteQuestions = async (answers: IdeaAnswer[]) => {
    setSharpenError('');
    setIsSynthesizing(true);
    try {
      const res = await apiFetch('/api/skills/execute', {
        errorToast: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: 'skill-idea-sharpen',
          projectId: project.id,
          targetNodeId: node.id,
          modelEngine: node.modelEngine,
          modelName: node.modelName?.trim() || undefined,
          input: {
            mode: 'synthesize',
            rawIdea: promptText.trim(),
            genre: project.projectIntent?.genre,
            targetDurationSec: project.targetDurationSec,
            answers,
            existingIdea: ideaFields.logLine ? ideaFields : undefined,
          },
        }),
      });
      const data = await res.json();
      if (res.ok && data.result?.idea) {
        const nextFields: IdeaStructuredFields = {
          ...EMPTY_IDEA_FIELDS,
          ...data.result.idea,
        };
        setIdeaFields(nextFields);
        initialFields.current = nextFields;
        if (data.project) onUpdateProject(data.project);
        setQuestions([]);
        setActiveTab('details');
        toast.success('Idea sharpened');
      } else {
        throw new Error(data.error || 'Could not synthesize idea.');
      }
    } catch (err: any) {
      setSharpenError(err?.message || 'Could not synthesize idea.');
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleCopy = () => {
    const lines = [
      `PITCH:\n${promptText}`,
      ideaFields.logLine && `LOGLINE:\n${ideaFields.logLine}`,
      ideaFields.dramaticQuestion && `DRAMATIC QUESTION:\n${ideaFields.dramaticQuestion}`,
      ideaFields.protagonist.nameOrRole &&
        `PROTAGONIST: ${ideaFields.protagonist.nameOrRole} (Want: ${ideaFields.protagonist.want} | Flaw: ${ideaFields.protagonist.flaw})`,
      ideaFields.opposition && `OPPOSITION: ${ideaFields.opposition}`,
      ideaFields.stakes && `STAKES: ${ideaFields.stakes}`,
      `SCALE: ${ideaFields.scale}${ideaFields.endingFeel ? ` · ENDING: ${ideaFields.endingFeel}` : ''}`,
    ].filter(Boolean);
    navigator.clipboard.writeText(lines.join('\n\n'));
    setCopied(true);
    toast.success('Idea copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="w-[400px] max-h-[82vh] overflow-y-auto rounded-2xl bg-surface/95 backdrop-blur-xl border border-subtle shadow-2xl p-4 text-text-primary space-y-3.5 z-30 select-none animate-in fade-in zoom-in-95 duration-150">
      {/* HUD Header */}
      <div className="sticky top-0 z-20 -mx-4 -mt-4 flex items-center justify-between rounded-t-2xl border-b border-subtle bg-surface/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <div className="flex size-6 items-center justify-center rounded-md bg-card border border-subtle text-text-primary">
            <Lightbulb className="size-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-text-primary">Idea</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-card text-text-muted border border-subtle font-mono">
                STAGE 1 · {project.targetDurationSec}s
              </span>
            </div>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
          title="Close HUD"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Mode Tabs */}
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-subtle bg-card/60 p-1">
        {(['pitch', 'details'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={cn(
              'rounded-md py-1 text-xs font-medium transition',
              activeTab === tab
                ? 'bg-surface text-text-primary shadow-sm border border-subtle'
                : 'text-text-muted hover:text-text-primary',
            )}
          >
            {tab === 'pitch' ? 'Pitch & Q&A' : 'Idea Details'}
          </button>
        ))}
      </div>

      {activeTab === 'pitch' ? (
        questions.length > 0 ? (
          <IdeaQuestionsCard
            rawIdea={promptText}
            questions={questions}
            isLoadingNext={isLoadingNextQuestion}
            isSynthesizing={isSynthesizing}
            error={sharpenError}
            onRequestNextQuestion={handleRequestNextQuestion}
            onTruncateAfter={(idx) => setQuestions((prev) => prev.slice(0, idx + 1))}
            onComplete={handleCompleteQuestions}
            onCancel={() => setQuestions([])}
          />
        ) : (
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-text-muted mb-1">
                <span>Raw Pitch</span>
                <span>{promptText.length} chars</span>
              </div>
              <textarea
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                rows={4}
                placeholder="Describe your raw film idea, character, or 'what if'..."
                className="w-full p-2.5 rounded-xl bg-card border border-subtle text-xs text-text-primary leading-relaxed focus:border-text-primary focus:outline-none resize-none transition"
              />
            </div>

            {sharpenError && (
              <p role="alert" className="text-xs text-red-400">
                {sharpenError}
              </p>
            )}

            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isLoadingQuestions || !promptText.trim()}
                onClick={handleStartSharpen}
              >
                {isLoadingQuestions ? (
                  <>
                    <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                    Analyzing…
                  </>
                ) : (
                  <>
                    <Sparkles className="size-3.5 mr-1.5" />
                    Sharpen Idea
                  </>
                )}
              </Button>
              <button
                type="button"
                onClick={() => setActiveTab('details')}
                className="text-xs text-text-muted hover:text-text-primary transition"
              >
                Fill details manually
              </button>
            </div>
          </div>
        )
      ) : (
        <IdeaFieldsEditor
          value={ideaFields}
          onChange={setIdeaFields}
          onResharpen={() => {
            setActiveTab('pitch');
            void handleStartSharpen();
          }}
          compact
        />
      )}

      {/* Footer Actions */}
      <div className="pt-2 border-t border-subtle flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            className="px-2.5 py-1.5 rounded-lg bg-card hover:bg-surface text-text-muted hover:text-text-primary text-[11px] font-mono flex items-center gap-1.5 border border-subtle transition"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          {onAutoAddNextStage && (
            <button
              type="button"
              onClick={() => onAutoAddNextStage(node.id, 'story')}
              className="px-2.5 py-1.5 rounded-lg bg-card hover:bg-surface text-text-primary text-[11px] font-mono flex items-center gap-1 border border-subtle transition"
              title="Add Story Node from Idea"
            >
              <span>+ Story</span>
              <ArrowRight className="size-3" />
            </button>
          )}
        </div>

        <span className="text-[11px] font-mono text-text-muted">
          {isSaved ? '✓ Saved' : 'Auto-saves'}
        </span>
      </div>
    </div>
  );
};
