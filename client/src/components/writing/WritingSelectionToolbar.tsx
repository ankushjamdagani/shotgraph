import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { passageField } from './PassageAlternatives';
import { createPortal } from 'react-dom';
import {
  Bold,
  Check,
  Copy,
  Heading2,
  Italic,
  List,
  Quote,
  Sparkles,
} from 'lucide-react';
import type { ScriptBeat } from '../../../../server/src/domain/screenplay';
import { isFormatted, toggleFormat, type ProseFormat } from '../../utils/markdownEditing';
import { editorOf, isTextField, readField, selectInField, type TextField } from './textField';
import type { WritingSection } from './writingUtils';


interface SelectionRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface SelectionState {
  element: TextField;
  start: number;
  end: number;
  text: string;
  stage: WritingSection;
  isProse: boolean;
  scriptElementId: string | null;
  scriptElementKind: ScriptBeat['kind'] | null;
  rect: SelectionRect;
}

interface WritingSelectionToolbarProps {
  activeSection: WritingSection;
  activeNodeId?: string;
  onExplore: (selection:SelectionState)=>void;
  onAskAi: (selectedText: string) => void;
  onChangeScriptElementType?: (elementId: string, kind: ScriptBeat['kind']) => void;
}

const SCRIPT_ELEMENT_OPTIONS: Array<{ kind: ScriptBeat['kind']; label: string }> = [
  { kind: 'action', label: 'Action' },
  { kind: 'dialogue', label: 'Dialogue' },
  { kind: 'silence', label: 'Silence' },
  { kind: 'cue', label: 'Cue' },
];

const MIRROR_STYLE_PROPS = [
  'boxSizing',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontVariant',
  'fontStretch',
  'lineHeight',
  'letterSpacing',
  'wordSpacing',
  'textTransform',
  'textIndent',
  'tabSize',
  'textAlign',
  'direction',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'wordBreak',
] as const;

function isEligibleEditable(el: Element | null): el is TextField {
  if (!isTextField(el)) return false;
  if (!el.closest('[data-writing-editor]')) return false;
  if (el.closest('[data-no-selection-toolbar]')) return false;
  if (el.closest('aside[aria-label="Writing partner"]')) return false;
  return true;
}

function measureSelectionRect(el: TextField, start: number, end: number): SelectionRect | null {
  const elRect = el.getBoundingClientRect();
  if (elRect.width === 0 && elRect.height === 0) return null;

  const editor = editorOf(el);
  if (editor) {
    const first = editor.coordsAtPos(start, 1);
    const last = editor.coordsAtPos(end, -1);
    if (!first || !last) return null;
    const oneLine = last.top < first.bottom;
    return {
      left: oneLine ? first.left : elRect.left,
      right: oneLine ? last.right : elRect.right,
      top: first.top,
      bottom: last.bottom,
    };
  }
  const box = el as HTMLTextAreaElement | HTMLInputElement;

  const computed = window.getComputedStyle(el);
  const mirror = document.createElement('div');
  mirror.setAttribute('aria-hidden', 'true');
  mirror.style.position = 'fixed';
  mirror.style.top = '-9999px';
  mirror.style.left = '-9999px';
  mirror.style.visibility = 'hidden';
  mirror.style.pointerEvents = 'none';
  mirror.style.overflow = 'hidden';
  mirror.style.width = `${elRect.width}px`;

  for (const prop of MIRROR_STYLE_PROPS) {
    mirror.style[prop] = computed[prop];
  }

  if (el instanceof HTMLTextAreaElement) {
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.overflowWrap = 'break-word';
  } else {
    mirror.style.whiteSpace = 'pre';
    mirror.style.overflowWrap = 'normal';
  }

  const value = box.value;
  const before = document.createTextNode(value.slice(0, start));
  const span = document.createElement('span');
  span.textContent = value.slice(start, end) || '\u200b';
  const after = document.createTextNode(value.slice(end));

  mirror.appendChild(before);
  mirror.appendChild(span);
  mirror.appendChild(after);
  document.body.appendChild(mirror);

  const mirrorRect = mirror.getBoundingClientRect();
  const clientRects = span.getClientRects();
  const targetRect = clientRects.length > 0 ? clientRects[0] : span.getBoundingClientRect();

  let left = targetRect.left;
  let right = targetRect.right;
  let top = targetRect.top;
  let bottom = targetRect.bottom;

  if (clientRects.length > 1) {
    for (let i = 1; i < clientRects.length; i += 1) {
      const r = clientRects[i];
      left = Math.min(left, r.left);
      right = Math.max(right, r.right);
      top = Math.min(top, r.top);
      bottom = Math.max(bottom, r.bottom);
    }
  }

  document.body.removeChild(mirror);

  const vpLeft = elRect.left + (left - mirrorRect.left) - el.scrollLeft;
  const vpRight = elRect.left + (right - mirrorRect.left) - el.scrollLeft;
  const vpTop = elRect.top + (top - mirrorRect.top) - el.scrollTop;
  const vpBottom = elRect.top + (bottom - mirrorRect.top) - el.scrollTop;

  return {
    left: Math.max(elRect.left, Math.min(elRect.right, vpLeft)),
    right: Math.max(elRect.left, Math.min(elRect.right, vpRight)),
    top: Math.max(elRect.top, Math.min(elRect.bottom, vpTop)),
    bottom: Math.max(elRect.top, Math.min(elRect.bottom, vpBottom)),
  };
}

export const WritingSelectionToolbar: React.FC<WritingSelectionToolbarProps> = ({
  activeSection,
  activeNodeId,
  onAskAi,
  onExplore,
  onChangeScriptElementType,
}) => {
  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const [copied, setCopied] = useState(false);

  const toolbarRef = useRef<HTMLDivElement>(null);
  const selectionRef = useRef<SelectionState | null>(null);
  selectionRef.current = selection;
  const suppressSelectEvaluateRef = useRef(false);
  const isDraggingSelectionRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  const dismiss = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    selectionRef.current = null;
    setSelection(null);
    setCoords(null);
    setCopied(false);
  }, []);

  const evaluateSelection = useCallback(() => {
    const activeEl = document.activeElement;
    if (!isEligibleEditable(activeEl)) {
      return;
    }
    const { value, start, end } = readField(activeEl);
    if (end <= start) {
      dismiss();
      return;
    }
    const selectedText = value.slice(start, end);
    if (!selectedText.trim()) {
      dismiss();
      return;
    }

    const editorRoot = activeEl.closest('[data-writing-editor]');
    const stageAttr = editorRoot?.getAttribute('data-writing-editor') as WritingSection | null;
    const stage: WritingSection = stageAttr || activeSection;
    const isProse = activeEl.getAttribute('data-selection-prose') === 'true';
    const scriptElementId = activeEl.getAttribute('data-script-element-id');
    const scriptElementKind = activeEl.getAttribute('data-script-element-kind') as
      | ScriptBeat['kind']
      | null;

    const rect = measureSelectionRect(activeEl, start, end);
    if (!rect) {
      dismiss();
      return;
    }

    setSelection({
      element: activeEl,
      start,
      end,
      text: selectedText,
      stage,
      isProse,
      scriptElementId,
      scriptElementKind,
      rect,
    });
  }, [activeSection, dismiss]);

  const scheduleEvaluate = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      evaluateSelection();
    });
  }, [evaluateSelection]);

  // Dismiss on stage or node switch
  useEffect(() => {
    dismiss();
  }, [activeSection, activeNodeId, dismiss]);

  useEffect(() => {
    const onMouseUp = (e: MouseEvent) => {
      const wasDragging = isDraggingSelectionRef.current;
      isDraggingSelectionRef.current = false;
      const target = e.target as Node | null;
      if (toolbarRef.current && target && toolbarRef.current.contains(target)) return;
      if (wasDragging || isEligibleEditable(document.activeElement)) {
        scheduleEvaluate();
      }
    };

    const onPointerCancel = () => {
      isDraggingSelectionRef.current = false;
    };

    const onDblClick = () => {
      isDraggingSelectionRef.current = false;
      scheduleEvaluate();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return;
      const target = e.target as Node | null;
      if (toolbarRef.current && target && toolbarRef.current.contains(target)) return;
      if (
        e.shiftKey ||
        e.key === 'Shift' ||
        e.key === 'a' ||
        e.key === 'A'
      ) {
        scheduleEvaluate();
      } else if (selectionRef.current && document.activeElement === selectionRef.current.element) {
        scheduleEvaluate();
      }
    };

    const onSelect = () => {
      if (isDraggingSelectionRef.current || suppressSelectEvaluateRef.current) return;
      if (isEligibleEditable(document.activeElement)) {
        scheduleEvaluate();
      }
    };

    const onSelectionChange = () => {
      if (document.activeElement && editorOf(document.activeElement)) onSelect();
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (toolbarRef.current && target && toolbarRef.current.contains(target)) {
        return;
      }
      if (target instanceof Element && isEligibleEditable(target)) {
        isDraggingSelectionRef.current = true;
      } else {
        isDraggingSelectionRef.current = false;
      }
      if (selectionRef.current && target !== selectionRef.current.element) {
        dismiss();
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const current = selectionRef.current;
      if (!current) return;
      const target = e.target as Node | null;
      if (
        target &&
        (target === current.element || (toolbarRef.current && toolbarRef.current.contains(target)))
      ) {
        return;
      }
      dismiss();
    };

    const onInput = () => {
      if (selectionRef.current) dismiss();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const current = selectionRef.current;
      if (!current) return;

      if (e.key === 'Tab' && !e.shiftKey && document.activeElement === current.element) {
        const firstBtn = toolbarRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
        if (firstBtn) {
          e.preventDefault();
          firstBtn.focus();
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        const { element, start, end } = current;
        const wasInToolbar =
          toolbarRef.current &&
          document.activeElement &&
          toolbarRef.current.contains(document.activeElement);
        dismiss();
        if (wasInToolbar) {
          suppressSelectEvaluateRef.current = true;
          try {
            selectInField(element, start, end);
          } finally {
            requestAnimationFrame(() => {
              suppressSelectEvaluateRef.current = false;
            });
          }
        }
      }
    };

    const onScroll = (event: Event) => {
      const current = selectionRef.current;
      if (!current || !(event.target instanceof Node) || !event.target.contains(current.element)) return;
      const rect = current.element.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) dismiss();
      else scheduleEvaluate();
    };

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('pointerup', onMouseUp);
    document.addEventListener('pointercancel', onPointerCancel);
    document.addEventListener('dblclick', onDblClick);
    document.addEventListener('keyup', onKeyUp);
    document.addEventListener('select', onSelect, true);
    // Prose editors do not fire `select`.
    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('pointerup', onMouseUp);
      document.removeEventListener('pointercancel', onPointerCancel);
      document.removeEventListener('dblclick', onDblClick);
      document.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('select', onSelect, true);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [dismiss, scheduleEvaluate]);

  useLayoutEffect(() => {
    if (!selection || !toolbarRef.current) return;
    const tbRect = toolbarRef.current.getBoundingClientRect();
    const gap = 8;
    const margin = 12;

    let top = selection.rect.top - tbRect.height - gap;
    if (top < margin) {
      top = selection.rect.bottom + gap;
    }
    top = Math.min(Math.max(margin, top), window.innerHeight - tbRect.height - margin);

    const centerX = (selection.rect.left + selection.rect.right) / 2;
    let left = centerX - tbRect.width / 2;
    left = Math.min(Math.max(margin, left), window.innerWidth - tbRect.width - margin);

    setCoords({ top, left });
  }, [selection]);

  const applyProseFormat = (kind: ProseFormat) => {
    const editor = selectionRef.current && editorOf(selectionRef.current.element);
    const change = editor && toggleFormat(editor.state, kind);
    if (!change) return;
    editor.dispatch(change);
    editor.focus();
    scheduleEvaluate();
  };

  const handleCopy = async () => {
    const current = selectionRef.current;
    if (!current) return;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(current.text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      } catch {
        // Clipboard API may be unavailable or denied in restricted contexts
      }
    }
    requestAnimationFrame(() => {
      selectInField(current.element, current.start, current.end);
    });
  };

  const handleAskAi = () => {
    const current = selectionRef.current;
    if (!current) return;
    const passage = current.text;
    dismiss();
    onAskAi(passage);
  };

  const handleScriptElementKind = (kind: ScriptBeat['kind']) => {
    const current = selectionRef.current;
    if (!current || !current.scriptElementId || !onChangeScriptElementType) return;
    const { element, start, end, scriptElementId } = current;
    onChangeScriptElementType(scriptElementId, kind);
    requestAnimationFrame(() => {
      selectInField(element, start, end);
      evaluateSelection();
    });
  };

  if (!selection) return null;

  const editor = editorOf(selection.element);
  const formatted = (kind: ProseFormat) => !!editor && isFormatted(editor.state, kind);

  const showProseTools =
    (selection.stage === 'idea' || selection.stage === 'story') && selection.isProse;
  const showScriptElementTools =
    selection.stage === 'script' &&
    Boolean(selection.scriptElementId) &&
    Boolean(onChangeScriptElementType);

  return createPortal(
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label="Selection actions"
      style={{
        position: 'fixed',
        top: coords ? `${coords.top}px` : `${Math.max(12, selection.rect.top - 44)}px`,
        left: coords ? `${coords.left}px` : `${Math.max(12, selection.rect.left)}px`,
        visibility: coords ? 'visible' : 'hidden',
      }}
      className="z-50 flex items-center gap-0.5 rounded-full border border-zinc-700/80 bg-zinc-900 px-1.5 py-1 text-zinc-100 shadow-2xl"
    >
      {showProseTools && (
        <>
          {(
            [
              { id: 'bold', label: 'Bold', Icon: Bold },
              { id: 'italic', label: 'Italic', Icon: Italic },
              { id: 'heading', label: 'Heading', Icon: Heading2 },
              { id: 'bullet', label: 'Bullet list', Icon: List },
              { id: 'quote', label: 'Blockquote', Icon: Quote },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              aria-label={label}
              aria-pressed={formatted(id)}
              title={label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyProseFormat(id)}
              className="flex size-7 items-center justify-center rounded-full text-zinc-300 transition hover:bg-zinc-800 hover:text-white focus-visible:outline-2 focus-visible:outline-white aria-pressed:bg-zinc-700 aria-pressed:text-white"
            >
              <Icon className="size-3.5" aria-hidden="true" />
            </button>
          ))}
          <div className="mx-1 h-4 w-px bg-zinc-700" aria-hidden="true" />
        </>
      )}

      {showScriptElementTools && (
        <>
          {SCRIPT_ELEMENT_OPTIONS.map(({ kind, label }) => {
            const active = selection.scriptElementKind === kind;
            return (
              <button
                key={kind}
                type="button"
                aria-label={`Convert to ${label}`}
                aria-pressed={active}
                title={`Convert to ${label}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleScriptElementKind(kind)}
                className={`rounded-full px-2 py-1 text-[11px] font-medium transition focus-visible:outline-2 focus-visible:outline-white ${
                  active
                    ? 'bg-zinc-700 text-white'
                    : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
          <div className="mx-1 h-4 w-px bg-zinc-700" aria-hidden="true" />
        </>
      )}

      <button
        type="button"
        aria-label="Copy selection"
        title="Copy"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void handleCopy()}
        className="flex size-7 items-center justify-center rounded-full text-zinc-300 transition hover:bg-zinc-800 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
      >
        {copied ? (
          <Check className="size-3.5 text-emerald-400" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
      </button>

      {passageField(selection.element) && selection.text.length<=4000 &&
        <button type="button" aria-label="Explore alternatives" onMouseDown={e=>e.preventDefault()}
          className="rounded-full px-2 py-1 text-xs text-zinc-100 hover:bg-zinc-800"
          onClick={()=>{dismiss();onExplore(selection);}}>Alternatives</button>}
      <button
        type="button"
        aria-label="Ask AI"
        title="Ask AI"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleAskAi}
        className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-zinc-100 transition hover:bg-zinc-800 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
      >
        <Sparkles className="size-3 text-zinc-300" aria-hidden="true" />
        <span>Ask AI</span>
      </button>
    </div>,
    document.body,
  );
};
