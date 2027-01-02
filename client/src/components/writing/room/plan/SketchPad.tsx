import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { canonicalAspectRatio } from "../../../../../../server/src/domain/aspectRatio";
import { useProjectEditor } from "../../../../services/projectEditing";
import { useHudDraft } from "../../../canvas/graph/HudDraftContext";
import { undoShortcut } from "../../../project/undoKeys";
import { Button } from "../../../ui/button";

/** The paper lies in the picture; its tools go into the bar over it, and saving into the panel. */
export function SketchPad({
  tools,
  actions,
  ratio,
  picture,
  onClose,
  onSave,
  error,
}: {
  tools: HTMLElement | null;
  actions: HTMLElement | null;
  ratio: string;
  picture?: string;
  onClose: () => void;
  onSave: (file: File, done: () => void) => Promise<void>;
  error?: string;
}) {
  const [x, y] = (canonicalAspectRatio(ratio) ?? "16:9").split(":").map(Number);
  const width = Math.round((1280 * x) / Math.max(x, y));
  const height = Math.round((1280 * y) / Math.max(x, y));
  const canvas = useRef<HTMLCanvasElement>(null);
  const history = useRef<ImageData[]>([]);
  const [dirty, setDirty] = useState(false);
  const [wide, setWide] = useState(false);
  const [trace, setTrace] = useState(false);
  const [saving, setSaving] = useState(false);
  const [discard, setDiscard] = useState<(leave: boolean) => void>();
  // Film strip navigation also flushes registered drafts.
  const editor = useProjectEditor();
  useHudDraft(
    dirty,
    () =>
      new Promise<boolean>((resolve) => {
        setDiscard(() => (leave: boolean) => {
          // ProjectSaveState treats a veto as a failed write. Clear only this cancelled switch.
          const cancelled = !leave && editor?.getSnapshot().status === "saving";
          resolve(leave);
          if (cancelled)
            void editor
              .save(async () => {})
              .then((saved) => {
                const state = editor.getSnapshot();
                if (!saved && state.status === "error" && !state.retryable)
                  editor.clearFailure();
              });
        });
      }),
  );
  const cancel = () => {
    if (!dirty) onClose();
    else setDiscard(() => () => {});
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const direction = undoShortcut(event, false);
      if (direction) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (direction === "undo" && dirty && !saving && canvas.current && history.current.length > 0) {
          canvas.current.getContext('2d')!.putImageData(history.current.pop()!, 0, 0);
          setDirty(history.current.length > 0);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [dirty, saving]);
  const answer = (leave: boolean) => {
    setDiscard(undefined);
    if (leave) onClose();
    discard?.(leave);
  };
  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) * width) / rect.width,
      ((e.clientY - rect.top) * height) / rect.height,
    ] as const;
  };
  const start = (e: PointerEvent<HTMLCanvasElement>) => {
    if (saving || discard || !e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const ctx = e.currentTarget.getContext("2d")!;
    history.current.push(ctx.getImageData(0, 0, width, height));
    if (history.current.length > 20) history.current.splice(1, 1);
    ctx.lineWidth = wide ? 12 : 4;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(...point(e));
    ctx.lineTo(...point(e));
    ctx.stroke();
    setDirty(true);
  };
  const save = () => {
    setSaving(true);
    const output = document.createElement("canvas");
    output.width = width;
    output.height = height;
    const ctx = output.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(canvas.current!, 0, 0);
    output.toBlob(async (blob) => {
      if (blob)
        await onSave(
          new File([blob], "sketch.png", { type: "image/png" }),
          onClose,
        );
      setSaving(false);
    }, "image/png");
  };
  return (
    <div data-room-overlay className="absolute inset-0 flex flex-col bg-canvas sm:px-3 sm:pb-3 sm:pt-16">
      <div className="grid min-h-0 flex-1 place-items-center [container-type:size]">
        <div
          className="relative bg-white"
          style={{ width: `min(100cqw, calc(100cqh * ${width / height}))` }}
        >
          {trace && (
            <img
              alt=""
              src={picture}
              className="absolute inset-0 size-full object-contain opacity-30"
            />
          )}
          <canvas
            ref={canvas}
            width={width}
            height={height}
            role="img"
            aria-label="Sketch pad"
            className="relative block w-full touch-none cursor-crosshair"
            onPointerDown={start}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId) || !e.buttons)
                return;
              const ctx = e.currentTarget.getContext("2d")!;
              ctx.lineTo(...point(e));
              ctx.stroke();
            }}
          />
        </div>
      </div>
      {tools && createPortal(
        <div role="group" aria-label="Drawing tools" className="flex flex-wrap items-center gap-1 rounded-lg border border-subtle bg-surface p-1 text-xs">
          {([["Thin", false], ["Thick", true]] as const).map(([name, value]) => (
            <Button key={name} size="sm" variant="ghost" autoFocus={!value} aria-pressed={wide === value} className="aria-pressed:bg-hover" onClick={() => setWide(value)}>{name}</Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            disabled={!dirty || saving}
            onClick={() => {
              canvas.current!.getContext("2d")!.putImageData(history.current.pop()!, 0, 0);
              setDirty(history.current.length > 0);
            }}
          >
            Undo
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!dirty || saving}
            onClick={() => {
              canvas.current!.getContext("2d")!.clearRect(0, 0, width, height);
              history.current = [];
              setDirty(false);
            }}
          >
            Clear
          </Button>
          {picture && <Button size="sm" variant="ghost" aria-pressed={trace} className="aria-pressed:bg-hover" onClick={() => setTrace(!trace)}>Trace the old sketch</Button>}
        </div>, tools)}
      {actions && createPortal(
        <div className="flex flex-wrap items-center gap-1.5">
          {error && <p role="alert" className="text-xs text-danger">{error}</p>}
          {discard ? (
            <>
              <p role="alert" className="px-1 text-xs font-medium">Discard this drawing?</p>
              <Button data-room-cancel autoFocus size="sm" onClick={() => answer(false)}>Keep drawing</Button>
              <Button size="sm" variant="secondary" onClick={() => answer(true)}>Discard</Button>
            </>
          ) : (
            <>
              <Button data-room-cancel size="sm" variant="ghost" disabled={saving} onClick={cancel}>Cancel</Button>
              <Button size="sm" disabled={!dirty || saving} onClick={save}>Save sketch</Button>
            </>
          )}
        </div>, actions)}
    </div>
  );
}
