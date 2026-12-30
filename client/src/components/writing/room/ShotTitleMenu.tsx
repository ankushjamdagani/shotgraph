import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, MoreHorizontal } from "lucide-react";
import { IconButton } from "../../ui/button";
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
  number,
  plan,
  plans,
  rename,
  select,
  commit,
  takes,
  onDelete,
  disabled,
  title,
  children,
}: {
  /** Its place in the scene. */
  number?: number;
  plan: ShotPlan;
  plans: ShotPlan[];
  rename: (label: string) => void;
  select: (id: string) => void;
  commit: (plans: ShotPlan[], next: string) => void;
  /** Takes that are deleted with the shot, in any version of its camera work. */
  takes: number;
  /** Deletes the shot and goes to `next`. */
  onDelete: (next: string) => void;
  disabled: boolean;
  /** Stands beside the menu on a phone, which then hides behind three dots. */
  title?: ReactNode;
  /** What else belongs in the menu. */
  children?: ReactNode;
}) {
  const [original, setOriginal] = useState<string>();
  const angles = shotAngles(plans, plan.id);
  const add = (create: (id: string) => ShotPlan[]) => {
    const id = crypto.randomUUID();
    commit(create(id), id);
  };
  const remove = () => {
    const result = deleteShot(plans, plan.id);
    if (result) onDelete(result.next);
  };
  if (original !== undefined)
    return (
      <input
        autoFocus
        maxLength={160}
        aria-label="Shot title"
        className="w-64 max-w-full rounded border max-sm:col-span-2 max-sm:h-11 max-sm:w-full border-control bg-card px-2 py-1 text-sm"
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
  return (<>
    {title}
    <DropdownMenu modal={false}>
      {title ? <DropdownMenuTrigger asChild disabled={disabled}>
        <IconButton variant="quiet" className="size-11" label={`${plan.label || "Untitled shot"}, shot menu`}><MoreHorizontal /></IconButton>
      </DropdownMenuTrigger> : <DropdownMenuTrigger
        disabled={disabled}
        aria-label={`${plan.label || "Untitled shot"}, shot menu`}
        className="flex max-w-full items-center gap-1 rounded px-2 py-1 text-heading font-semibold hover:bg-hover"
      >
        {number && <span className="shrink-0 text-text-muted">{number}</span>}
        <span className="truncate">{plan.label || "Untitled shot"}</span>
        <ChevronDown className="size-4 shrink-0" />
      </DropdownMenuTrigger>}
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
        {plans.length === 1 ? (
          <DropdownMenuItem disabled>
            Delete · Only shot
          </DropdownMenuItem>
        ) : (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              Delete <ChevronRight />
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem destructive onSelect={remove}>
                {takes ? `Delete this shot and its ${takes === 1 ? "take" : `${takes} takes`}?` : "Delete this shot?"}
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
        {children && <DropdownMenuSeparator />}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  </>);
}
