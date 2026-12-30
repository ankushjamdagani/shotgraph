import { PLACE_BUDGET, type BuiltPlaceCost } from '../../domain/builtPlace.js';

export interface ZoneCostSummary {
  id: string;
  draws: number;
  triangles: number;
  compressedMB: number;
  lights: number;
}

export interface RoundReport {
  ok: boolean;
  errors: string[];
  missingIds: string[];
  duplicateIds: string[];
  cost: {
    draws: { value: number; limit: number };
    triangles: { value: number; limit: number };
    compressedMB: { value: number; limit: number };
    lights: { value: number; limit: number };
  };
  topZones: ZoneCostSummary[];
}

export function formatMeasuredCostLines(cost: BuiltPlaceCost): string {
  const mb = (cost.bytes / 1_000_000).toFixed(2);
  const maxMb = (PLACE_BUDGET.bytes / 1_000_000).toFixed(2);
  return [
    `Measured cost vs limits:`,
    `- draws: ${cost.draws} / ${PLACE_BUDGET.draws}`,
    `- triangles: ${cost.triangles} / ${PLACE_BUDGET.triangles}`,
    `- compressed MB: ${mb} / ${maxMb}`,
    `- lights: ${cost.lights} / ${PLACE_BUDGET.lights}`,
  ].join('\n');
}

export function formatTopZonesLines(topZones: readonly ZoneCostSummary[]): string {
  if (topZones.length === 0) return '';
  const lines = ['Ten most expensive zones:'];
  for (const z of topZones) {
    lines.push(`- ${z.id}: ${z.draws} draws, ${z.triangles} triangles, ${z.compressedMB.toFixed(2)} MB, ${z.lights} lights`);
  }
  return lines.join('\n');
}

export function buildFirstPrompt(rounds: number, pictured = false): string {
  return `You are building a detailed 3D set for film previs. Read brief.md (the place), site.json (the cameras and required ids, fixed; \`track\` holds camera keys with eased motion between them) and KIT.md (shared parts and the format; the sources are kit.js and describe.js if you need exact behaviour). Do not edit those files.

Write exactly one file: world.json. It is a JSON scene description, read by describe.js. No code. The shared parts were made for other places, so most of this one needs your own shapes: use components, repeat, extrude, lathe and tube. You may write a throwaway script to produce the file, but world.json must stand alone and stay readable by zone.

You cannot render here and must not try. After you finish, we render the fixed views and give you the pictures, for at most ${rounds} rounds in total. So build the whole place now, at real detail, not a sketch to fill in later.

How to work:
- Work out the layout in metres first, then build zone by zone. Follow the fixed positions and ids in the brief exactly. Every listed id must exist, once. Each top-level node is one zone that can later be replaced alone, so give every one an id and keep things that belong together in one zone.
- Spend most effort where the cameras go, closest first.
- Aim for many correct, specific, small things, each with thickness, joints and a reason to be there.
- Everything rests on or is attached to something. Avoid coplanar faces. Check facing directions against KIT.md.
- Set \`environment\` for the light in the brief. Put other lights only where a fixture is: at most 24 real lights in the place, at most 4 casting shadows.
- Budget for the whole place after saving: 1500 meshes, 2.5 million triangles, 40 MB. Saving merges pieces that share a material and repeats identical groups, so use few materials, and build repeated things as components placed with position, rotation and even scale.
- Before you finish, check the file against describe.js for unknown types, wrong argument names and wrong coordinates, and check that no camera in site.json starts or passes inside an object.

Finish with a short list of what you built and what you know is weak.${pictured ? '\n\nThe attached picture shows this place as the film sees it. Take materials, colours, wear, period and the kind of building from it. Positions, sizes and ids come from brief.md and site.json alone. Build no people.' : ''}`;
}

export function buildNextPrompt(opts: {
  round: number;
  totalRounds: number;
  views: string[];
  large: string[];
  report: RoundReport;
  overBudget: boolean;
  cost?: BuiltPlaceCost;
}): string {
  const parts: string[] = [];
  if (opts.report.errors.length === 0 && opts.views.length > 0) {
    parts.push(
      `Round ${opts.round} of ${opts.totalRounds}. Attached are the renders of your current world.json: ` +
        `a contact sheet (rows left to right: ${opts.views.join(', ')}), then larger single frames: ${opts.large.join(', ')}. ` +
        `report.json in this folder has the measurements and errors.`,
    );
  } else {
    parts.push(
      `Round ${opts.round} of ${opts.totalRounds}. Your previous world.json had errors and could not be rendered. ` +
        `report.json in this folder has the errors.`,
    );
  }

  if (opts.cost) {
    parts.push(formatMeasuredCostLines(opts.cost));
  }

  if (opts.overBudget) {
    parts.push(
      `CRITICAL: The place is over its budget limit. Getting under every limit comes first, before adding any new detail.\n` +
        formatTopZonesLines(opts.report.topZones),
    );
  }

  parts.push(
    `First judge the pictures honestly, as a production designer would, against the "Judged on" list in brief.md. ` +
      `List the ten most damaging faults, worst first, each with the view it shows in. Then fix them in world.json, ` +
      `together with every error, missing id or duplicate id in report.json. Fix causes, not only one view. ` +
      `Do not remove working detail. Then add detail where a view still looks empty.`,
  );

  parts.push(`Edit only world.json. Do not try to render. Finish with the fault list, marking each fixed or not.`);
  return parts.join('\n\n');
}

export function buildFixOnlyPrompt(opts: {
  report: RoundReport;
  overBudget: boolean;
  cost?: BuiltPlaceCost;
}): string {
  const parts: string[] = [
    `The last round is not valid yet. Fix ONLY the errors, missing or duplicate ids, and budget overages reported in report.json. Do not add new detail or redesign working parts.`,
  ];
  if (opts.report.errors.length > 0) {
    parts.push(`Errors:\n- ${opts.report.errors.slice(0, 10).join('\n- ')}`);
  }
  if (opts.report.missingIds.length > 0) {
    parts.push(`Missing ids: ${opts.report.missingIds.join(', ')}`);
  }
  if (opts.report.duplicateIds.length > 0) {
    parts.push(`Duplicate ids: ${opts.report.duplicateIds.join(', ')}`);
  }
  if (opts.cost) {
    parts.push(formatMeasuredCostLines(opts.cost));
  }
  if (opts.overBudget) {
    parts.push(
      `Getting under every budget limit is required.\n` +
        formatTopZonesLines(opts.report.topZones),
    );
  }
  parts.push(`Edit only world.json. Do not try to render.`);
  return parts.join('\n\n');
}

export function buildZonePrompt(opts: {
  zone: string;
  ask: string;
  bounds: { min: number[]; max: number[] };
  budget: BuiltPlaceCost;
}): string {
  return `You are improving one zone of a finished 3D previs place, described in source.json. Read brief.md, KIT.md and describe.js for the place, the parts and the format, and site.json for the cameras. The attached pictures show the place as it is now.

Zone to rebuild: \`${opts.zone}\`. What the owner asked for: ${opts.ask}

Write only \`proposal.json\`:

{"zone": "${opts.zone}", "node": { ... the complete new zone ... }, "materials": { ... }, "components": { ... }}

Rules, all enforced by a tool that rejects the proposal:
- \`node.id\` stays \`${opts.zone}\`, and every id already inside the zone stays. An id is used only once in the whole place.
- New materials and components must have names that start with \`${opts.zone}.\`. You may use the existing shared ones but not change them.
- Stay within the zone's current bounds: ${JSON.stringify(opts.bounds)} (at most 0.5 m beyond).
- Stay within this zone's share of the place's budget: ${JSON.stringify(opts.budget)}. \`draws\` is counted after saving merges pieces that share a material and repeats identical groups, so use few materials, and build repeated things (trees, windows) as a few components used many times, placed only with position, rotation and even scale.
- No code, only what describe.js accepts. The other zones are not yours; do not work around them by overlapping or hiding them.
- Keep whatever in the zone is already good. Keep the lights.

You may write a throwaway script to produce the file and to check it against describe.js. Finish with a short list of what you changed.`;
}

export function buildZoneRetryPrompt(reason: string): string {
  return `Your proposal.json was rejected: ${reason}\n\nFix proposal.json to satisfy all rules and try again.`;
}
