import { useRef, useState, type PointerEvent } from "react";
import { canonicalAspectRatio } from "../../../../../server/src/domain/aspectRatio";
import { useProjectEditor } from "../../../services/projectEditing";
import { useHudDraft } from "../../canvas/graph/HudDraftContext";
import { Button } from "../../ui/button";

export function SketchPad({
  ratio,
  picture,
  onClose,
  onSave,
  error,
}: {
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
    <div data-sketch-pad className="absolute inset-0 flex flex-col bg-canvas">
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
      <div className="flex flex-wrap items-center justify-center gap-2 bg-surface p-2 text-xs">
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        {discard ? (
          <>
            Discard this drawing?
            <Button
              data-cancel-sketch
              autoFocus
              size="sm"
              onClick={() => answer(false)}
            >
              Keep drawing
            </Button>
            <Button size="sm" onClick={() => answer(true)}>
              Discard
            </Button>
          </>
        ) : (
          <>
            <button
              autoFocus
              aria-pressed={!wide}
              className="rounded p-2 aria-pressed:bg-hover"
              onClick={() => setWide(false)}
            >
              Thin
            </button>
            <button
              aria-pressed={wide}
              className="rounded p-2 aria-pressed:bg-hover"
              onClick={() => setWide(true)}
            >
              Thick
            </button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!dirty || saving}
              onClick={() => {
                canvas
                  .current!.getContext("2d")!
                  .putImageData(history.current.pop()!, 0, 0);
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
                canvas
                  .current!.getContext("2d")!
                  .clearRect(0, 0, width, height);
                history.current = [];
                setDirty(false);
              }}
            >
              Clear
            </Button>
            <label className="flex items-center gap-1.5 px-2">
              <input
                type="checkbox"
                checked={trace}
                onChange={(e) => setTrace(e.target.checked)}
              />
              Trace over the current picture
            </label>
            <Button
              data-cancel-sketch
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={cancel}
            >
              Cancel
            </Button>
            <Button size="sm" disabled={!dirty || saving} onClick={save}>
              Save sketch
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
