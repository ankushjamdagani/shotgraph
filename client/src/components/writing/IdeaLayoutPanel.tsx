import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Leva, useControls } from 'leva';
import type { IdeaLayout, IdeaQuestionsLayout } from './useIdeaLayout';

/** Development only: switches the Idea between the layouts on trial. */
export default function IdeaLayoutPanel({ layout, onChange, questions, onQuestionsChange }: {
  layout: IdeaLayout;
  onChange: (next: IdeaLayout) => void;
  questions: IdeaQuestionsLayout;
  onQuestionsChange: (next: IdeaQuestionsLayout) => void;
}) {
  const { ideaLayout, ideaQuestions } = useControls({
    ideaLayout: {
      label: 'Idea',
      value: layout,
      options: { 'C6 Poster': 'poster', 'C2 Title card': 'card' } as Record<string, IdeaLayout>,
    },
    ideaQuestions: {
      label: 'Questions',
      value: questions,
      options: { 'C Prose': 'prose', 'A Notes': 'notes' } as Record<string, IdeaQuestionsLayout>,
    },
  });
  useEffect(() => onChange(ideaLayout), [ideaLayout, onChange]);
  useEffect(() => onQuestionsChange(ideaQuestions), [ideaQuestions, onQuestionsChange]);
  // In the gap of the header, clear of "Edit cover", and still draggable. On the body: the page column is a container, which would hold a fixed panel inside it.
  return createPortal(
    // Leva keeps the height of its first render, which would hide the Story's row when that section opens later.
    <div className="[&_div[style^='height']:not([style*='height:_0px'])]:!h-auto">
      <Leva titleBar={{ title: 'Layouts on trial', filter: false, position: { x: -370, y: 0 } }} />
    </div>,
    document.body,
  );
}
