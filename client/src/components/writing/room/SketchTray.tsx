import { useRef } from "react";
import type {
  ShotPlan,
  StoryboardFrameStyle,
} from "../../../../../server/src/domain/storyboard";
import { resolveMediaPreviewSrc } from "../../../utils/storyboardPreview";
import { AiActionButton } from "../../ai/AiActionButton";
import { FRAME_STYLE_OPTIONS } from "../../canvas/hud/FrameProviderPicker";
import type { useShotListController } from "../../canvas/hud/shotList/useShotListController";
import { Button } from "../../ui/button";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "../../ui/dropdown-menu";

export function SketchTray({
  projectId,
  plan,
  controller,
  draw,
  generating,
  generate,
  importFile,
}: {
  projectId: string;
  plan: ShotPlan;
  controller: ReturnType<typeof useShotListController>;
  draw: () => void;
  generating: boolean;
  generate: () => void;
  importFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const takes = plan.frameTakes ?? [];
  const versions =
    plan.frame && !takes.some((take) => take.id === plan.frame?.id)
      ? [plan.frame, ...takes]
      : takes;
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs">
      <div className="flex min-w-16 flex-1 gap-2 overflow-x-auto">
        {versions.map((take, i) => (
          <button
            key={take.id}
            aria-label={`Sketch ${i + 1}`}
            aria-pressed={plan.frame?.id === take.id}
            className="shrink-0 overflow-hidden rounded border-2 border-transparent aria-pressed:border-focus"
            onClick={() => controller.draft.selectSketchTake(plan.id, take.id)}
          >
            <img
              alt=""
              className="h-12 w-16 object-contain"
              src={resolveMediaPreviewSrc(projectId, take.mediaUrl)}
            />
          </button>
        ))}
      </div>
      <Button size="sm" variant="ghost" onClick={draw}>
        Draw
      </Button>
      <Button size="sm" variant="ghost" onClick={() => input.current?.click()}>
        Import
      </Button>
      <input
        hidden
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) importFile(file);
          event.target.value = "";
        }}
      />
      <AiActionButton
        action={controller.sketchAction}
        label="Generate sketch"
        size="sm"
        busy={generating}
        busyLabel="Generating…"
        onClick={generate}
        menuExtra={
          <DropdownMenuRadioGroup
            aria-label="Sketch style"
            value={controller.sketchStyleFor(plan)}
            onValueChange={(style) =>
              controller.setSketchStyle(plan.id, style as StoryboardFrameStyle)
            }
          >
            <div className="px-3 py-1 text-xs text-text-muted">
              Sketch style
            </div>
            {FRAME_STYLE_OPTIONS.map(({ id, label }) => (
              <DropdownMenuRadioItem key={id} value={id}>
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        }
      />
    </div>
  );
}
