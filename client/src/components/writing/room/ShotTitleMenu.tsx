import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  addAngle,
  COVERAGE_ROLES,
  inCut,
  makeDefault,
  type ShotPlan,
} from "../../../../../server/src/domain/storyboard";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "../../ui/dropdown-menu";
import {
  addShotAfter,
  deleteShot,
  duplicateShot,
  shotAngles,
} from "../shotRoomModel";

export function ShotTitleMenu({
  plan,
  plans,
  rename,
  select,
  commit,
  hasShot,
  disabled,
}: {
  plan: ShotPlan;
  plans: ShotPlan[];
  rename: (label: string) => void;
  select: (id: string) => void;
  commit: (plans: ShotPlan[], next: string) => void;
  /** A Shot in any Previs keeps the plan from being deleted. */
  hasShot: boolean;
  disabled: boolean;
}) {
  const [original, setOriginal] = useState<string>();
  const angles = shotAngles(plans, plan.id);
  const add = (create: (id: string) => ShotPlan[]) => {
    const id = crypto.randomUUID();
    commit(create(id), id);
  };
  const remove = () => {
    const result = deleteShot(plans, plan.id);
    if (!result) return;
    // The server validates the old group before dissolving its last member.
    if (angles.length === 2) {
      const survivor = angles.find((angle) => angle.id !== plan.id);
      result.plans = result.plans.map((item) =>
        item.id === survivor?.id ? survivor : item,
      );
    }
    commit(result.plans, result.next);
  };
  if (original !== undefined)
    return (
      <input
        autoFocus
        maxLength={160}
        aria-label="Shot title"
        className="w-64 max-w-full rounded border border-control bg-card px-2 py-1 text-sm"
        value={plan.label ?? ""}
        onFocus={(e) => e.target.select()}
        onChange={(e) => rename(e.target.value)}
        onBlur={() => setOriginal(undefined)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            rename(original);
          }
          if (e.key === "Enter" || e.key === "Escape") setOriginal(undefined);
        }}
      />
    );
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        disabled={disabled}
        aria-label={`${plan.label || "Untitled shot"}, shot menu`}
        className="flex max-w-full items-center gap-1 rounded px-2 py-1 text-sm hover:bg-hover"
      >
        <span className="truncate">{plan.label || "Untitled shot"}</span>
        <ChevronDown className="size-4 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[75vh] max-w-xs overflow-y-auto"
      >
        <DropdownMenuItem onSelect={() => setOriginal(plan.label ?? "")}>
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => add((id) => addShotAfter(plans, plan.id, id))}
        >
          Add a shot after
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            Add an alternate angle <ChevronRight />
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {COVERAGE_ROLES.map((role) => (
              <DropdownMenuItem
                key={role}
                onSelect={() => add((id) => addAngle(plans, plan, role, id))}
              >
                {["pov", "ots"].includes(role)
                  ? role.toUpperCase()
                  : role.replace("_", " ")}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem
          onSelect={() => add((id) => duplicateShot(plans, plan.id, id))}
        >
          Duplicate
        </DropdownMenuItem>
        {hasShot || plans.length === 1 ? (
          <DropdownMenuItem disabled>
            Delete ·{" "}
            {hasShot ? "Delete its Shot in Nodes first" : "Only shot"}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              Delete <ChevronRight />
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem destructive onSelect={remove}>
                Delete this shot?
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {angles.length > 1 && <DropdownMenuSeparator />}
        {angles.length > 1 &&
          angles.map((angle) => (
            <div key={angle.id} className="flex items-center">
              <DropdownMenuItem
                className="min-w-0 flex-1"
                onSelect={() => select(angle.id)}
              >
                <span className="truncate">
                  {angle.label || angle.coverage || "Shot"}
                </span>
                {inCut(angle) && (
                  <span className="shrink-0 text-xs text-text-muted">
                    In film
                  </span>
                )}
              </DropdownMenuItem>
              {!inCut(angle) && (
                <DropdownMenuItem
                  onSelect={() =>
                    commit(makeDefault(plans, angle.id), angle.id)
                  }
                >
                  Use in film
                </DropdownMenuItem>
              )}
            </div>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
