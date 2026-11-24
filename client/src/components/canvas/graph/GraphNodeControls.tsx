import { apiJson } from "../../../services/api";
import { useRef, useState } from "react";
import { ChevronDown, Plus, Slash } from "lucide-react";
import type { ModelEngine, VersionNode } from "../../../types";
import { IconButton } from "../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { Tooltip } from "../../ui/tooltip";

export const nodeLanguageEngines = [
  ["antigravity-cli", "Antigravity CLI"],
  ["codex-cli", "Codex CLI"],
  ["claude-cli", "Claude CLI"],
  ["ollama", "Ollama"],
] as const;

export function GraphNodeAdd({
  options,
  onAdd,
}: {
  options: readonly { stage: string; label: string }[];
  onAdd: (stage: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const single = options.length === 1 ? options[0] : undefined;
  const label = single?.label ?? "Add child node";
  return (
    <span
      className="nodrag nopan absolute inset-0 grid place-items-center"
      onClick={(event) => event.stopPropagation()}
    >
      {single ? (
        <Tooltip label={label}>
          <IconButton
            size="icon-sm"
            className="!size-5 !min-h-0 !min-w-0 !rounded-full border border-subtle bg-card !p-0"
            label={label}
            onClick={() => onAdd(single.stage)}
          >
            <Plus />
          </IconButton>
        </Tooltip>
      ) : (
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <Tooltip label={label}>
            <DropdownMenuTrigger asChild>
              <span className="contents" tabIndex={-1}>
                <IconButton
                  size="icon-sm"
                  className="!size-5 !min-h-0 !min-w-0 !rounded-full border border-subtle bg-card !p-0"
                  ref={trigger}
                  label={label}
                  aria-haspopup="menu"
                  aria-expanded={open}
                  onPointerDown={(event) => {
                    // Keep the pointer gesture on the growth handle. Opening the
                    // dropdown on pointer-down would cancel React Flow’s mouse drag.
                    event.stopPropagation();
                  }}
                  onClick={() => setOpen((value) => !value)}
                >
                  <Plus />
                </IconButton>
              </span>
            </DropdownMenuTrigger>
          </Tooltip>
          <DropdownMenuContent
            side="right"
            align="start"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              trigger.current?.focus();
            }}
            onClick={(event) => event.stopPropagation()}
          >
            {options.map((option) => (
              <DropdownMenuItem
                key={option.stage}
                onSelect={() => onAdd(option.stage)}
              >
                {option.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </span>
  );
}

export function GraphNodeModel({
  engine,
  model,
  onChange,
  className,
}: {
  engine: ModelEngine;
  model?: string;
  onChange: (engine: ModelEngine) => Promise<void>;
  className?: string;
}) {
  const [saving, setSaving] = useState(false);
  const label =
    nodeLanguageEngines.find(([value]) => value === engine)?.[1] ?? engine;
  return (
    <div
      className={`nodrag nopan ${className ?? ""}`}
      onClick={(event) => event.stopPropagation()}
    >
      <select
        aria-label="Model"
        className="graph-model-select w-full truncate rounded px-1 py-0.5 text-[10px] text-text-primary"
        title={model ? label + " · " + model : label}
        value={engine}
        disabled={saving}
        onChange={async (event) => {
          setSaving(true);
          try {
            await onChange(event.target.value as ModelEngine);
          } finally {
            setSaving(false);
          }
        }}
      >
        {!nodeLanguageEngines.some(([value]) => value === engine) && (
          <option value={engine} disabled>
            {label}
          </option>
        )}
        {nodeLanguageEngines.map(([value, title]) => (
          <option key={value} value={value}>
            {title}
            {value === engine && model ? " · " + model : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

export function GraphNodeWorkflow({
  projectId,
  kind,
  workflowId,
  onChange,
}: {
  projectId: string;
  kind: "video" | "image";
  workflowId?: string;
  onChange: (id: string) => Promise<void>;
}) {
  const [options, setOptions] = useState<
    { id: string; name: string; kind: string }[]
  >([]);
  const [status, setStatus] = useState("");
  const selected = options.find((item) => item.id === workflowId);
  return (
    <DropdownMenu
      onOpenChange={async (open) => {
        if (!open) return;
        setStatus("Loading workflows…");
        try {
          const result = await apiJson<{ workflows: typeof options }>(
            `/api/projects/${projectId}/comfy/workflows`,
          );
          const matching = result.workflows.filter(
            (item) => item.kind === kind,
          );
          setOptions(matching);
          setStatus(matching.length ? "" : "Import a workflow in Settings");
        } catch {
          setStatus("Could not load workflows");
        }
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={
            kind === "video" ? "Video model workflow" : "Image model workflow"
          }
          onClick={(event) => event.stopPropagation()}
          className="graph-model-trigger nodrag nopan flex w-full items-center justify-between gap-1.5 rounded px-1 py-0.5 text-left text-[10px] text-text-primary"
        >
          <span className="truncate">
            {selected?.name ??
              (workflowId
                ? "ComfyUI · " + workflowId
                : "Choose ComfyUI workflow")}
          </span>
          <ChevronDown className="graph-model-chevron size-3 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onClick={(event) => event.stopPropagation()}
      >
        {status && <DropdownMenuItem disabled>{status}</DropdownMenuItem>}
        {!options.length && status === 'Import a workflow in Settings' && <DropdownMenuItem onSelect={() => window.dispatchEvent(new Event('studio:open-settings'))}>Open workflow settings</DropdownMenuItem>}
        {options.map((item) => (
          <DropdownMenuItem
            key={item.id}
            onSelect={() => void onChange(item.id)}
          >
            {item.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const colors = [
  ["default", "No color tag", undefined],
  ["white", "White", "#e4e4e7"],
  ["blue", "Blue", "#38bdf8"],
  ["purple", "Purple", "#c084fc"],
  ["emerald", "Emerald", "#34d399"],
  ["amber", "Amber", "#fbbf24"],
] as const;

export function graphColor(tag: VersionNode["colorTag"]) {
  return colors.find(([id]) => id === tag)?.[2];
}

export function GraphColorSwatches({
  onSelect,
  menu,
}: {
  onSelect: (color: VersionNode["colorTag"]) => void;
  menu?: boolean;
}) {
  return (
    <div className="flex gap-1 p-1.5" role="group" aria-label="Color tag">
      {colors.map(([color, label, background]) => {
        const className =
          "!grid !size-5 shrink-0 place-items-center !rounded-full border border-control !p-0 focus-visible:ring-2 focus-visible:ring-focus";
        const icon =
          color === "default" ? <Slash className="size-3" /> : undefined;
        return menu ? (
          <DropdownMenuItem
            key={color}
            aria-label={label}
            title={label}
            className={className}
            style={{ backgroundColor: background }}
            onSelect={() => onSelect(color)}
          >
            {icon}
          </DropdownMenuItem>
        ) : (
          <button
            key={color}
            type="button"
            aria-label={label}
            title={label}
            className={className}
            style={{ backgroundColor: background }}
            onClick={() => onSelect(color)}
          >
            {icon}
          </button>
        );
      })}
    </div>
  );
}
