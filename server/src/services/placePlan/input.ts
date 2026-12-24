import { PLACE_SENSOR_WIDTH_MM } from '../../domain/builtPlace.js';
import type { CameraPackage } from '../../domain/cameraPackage.js';
import { effectiveOptics } from '../../domain/previs/camera.js';
import type { PlacePlanInput, PlacePlanInputScene, PlacePlanInputShot } from '../../domain/placePlan.js';

function stripEmpty<T>(value: T): T {
  if (value === null || value === undefined) return undefined as T;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return (trimmed === '' ? undefined : trimmed) as T;
  }
  if (Array.isArray(value)) {
    const items = value.map(stripEmpty).filter((v) => v !== undefined);
    return (items.length > 0 ? items : undefined) as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const cleaned = stripEmpty(v);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
    return (Object.keys(out).length > 0 ? out : undefined) as T;
  }
  return value;
}

const SKIP_SECTION_RE = /^#+\s*(?:\d+\.\s*)?(?:palette\s*&\s*surface|typography|pacing|motion|audio)/i;
const KEEP_SECTION_RE = /^#+\s*(?:\d+\.\s*)?(?:photographed\s+image|image|lighting|look|cinematography|negative\s+constraints)/i;
const NON_PICTURE_LINE_RE = /\b(?:font|typography|headingCase|displayFont|bodyFont|lufs|ducking|cut cadence|rhythm mode|overshoot|easing curve|resolved at|project style guide)\b/i;

function extractPictureStyleLines(styleMarkdown: unknown): string[] {
  if (typeof styleMarkdown !== 'string' || !styleMarkdown.trim()) return [];
  const lines = styleMarkdown.split(/\r?\n/);
  const out: string[] = [];
  let sectionState: 'keep' | 'skip' | 'neutral' = 'neutral';
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      if (SKIP_SECTION_RE.test(line)) sectionState = 'skip';
      else if (KEEP_SECTION_RE.test(line)) sectionState = 'keep';
      else sectionState = 'neutral';
      continue;
    }
    if (sectionState === 'skip') continue;
    if (NON_PICTURE_LINE_RE.test(line)) continue;
    if (sectionState === 'keep' || line.startsWith('- ')) {
      const cleaned = line.replace(/^[-*]\s+/, '').trim();
      if (cleaned) out.push(cleaned);
    }
  }
  return out;
}

function formatElementText(el: Record<string, unknown>, assets: Record<string, Record<string, unknown>>): string {
  if (!el || typeof el !== 'object') return '';
  if (el.kind === 'action') return String(el.description ?? '').trim();
  if (el.kind === 'dialogue') {
    const speakerId = typeof el.speakerId === 'string' ? el.speakerId : '';
    const speaker = (speakerId && typeof assets[speakerId]?.name === 'string' ? (assets[speakerId].name as string) : undefined)
      || (typeof el.speaker === 'string' ? el.speaker : undefined)
      || 'Unknown';
    const delivery = el.delivery ? ` (${String(el.delivery).trim()})` : '';
    const line = String(el.line ?? '').trim();
    return line ? `${speaker}${delivery}: ${line}` : '';
  }
  if (el.kind === 'silence') {
    const note = String(el.beatNote ?? '').trim();
    return note ? `[Silence] ${note}` : '';
  }
  if (el.kind === 'cue') {
    const desc = String(el.description ?? '').trim();
    const cueType = typeof el.cueType === 'string' && el.cueType ? el.cueType : 'cue';
    return desc ? `[${cueType}] ${desc}` : '';
  }
  return '';
}

/**
 * Places are planned on a 36 mm wide sensor. A shot's lens is written for the film's own sensor, so it is converted to
 * the lens that frames the same width; otherwise a 24 mm shot on Super 35 would be planned half as wide again.
 */
function placeLens(lens: unknown, camera: CameraPackage | undefined, aspectRatio: string): string | undefined {
  if (typeof lens !== 'string') return undefined;
  const optics = effectiveOptics(camera, undefined, aspectRatio, lens);
  const mm = Number(lens.match(/\d+(?:\.\d+)?/)?.[0]);
  if (!(mm > 0) || optics.projection === 'fisheye' || !(optics.gate.widthMm > 0)) return lens;
  return `${Number((mm * PLACE_SENSOR_WIDTH_MM / optics.gate.widthMm).toFixed(1))}mm`;
}

function pickShotFields(shot: Record<string, unknown>, camera: CameraPackage | undefined, aspectRatio: string): PlacePlanInputShot {
  return {
    id: shot.id as string,
    label: shot.label as string | undefined,
    action: shot.action as string | undefined,
    shotType: shot.shotType as string | undefined,
    lens: placeLens(shot.lens, camera, aspectRatio),
    movement: shot.movement as string | undefined,
    travel: shot.travel as string | undefined,
    look: shot.look as string | undefined,
    lookTarget: shot.lookTarget as string | undefined,
    notes: shot.notes as string | undefined,
    duration: shot.duration as number | undefined,
  };
}

export function extractPlaceInput(project: unknown, placeIds: string[]): PlacePlanInput {
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    throw new Error('Project must be a JSON object');
  }
  if (!Array.isArray(placeIds) || placeIds.length === 0) {
    throw new Error('At least one place asset id is required');
  }

  const proj = project as Record<string, unknown>;
  const assets = (proj.assets ?? {}) as Record<string, Record<string, unknown>>;
  for (const id of placeIds) {
    if (!assets[id]) {
      throw new Error(`Unknown place asset: "${id}"`);
    }
  }
  const placeSet = new Set(placeIds);

  const activeScriptId = typeof proj.activeScriptId === 'string' ? proj.activeScriptId : undefined;
  const nodes = (proj.nodes ?? {}) as Record<string, Record<string, unknown>>;
  const scriptNode = activeScriptId ? nodes[activeScriptId] : undefined;
  if (!scriptNode || scriptNode.stage !== 'script') {
    throw new Error(`Active script node "${activeScriptId ?? ''}" not found`);
  }

  const scriptArtifacts = (scriptNode.artifacts ?? {}) as Record<string, unknown>;
  const scriptScenes = Array.isArray(scriptArtifacts.scenes)
    ? (scriptArtifacts.scenes as Array<Record<string, unknown>>)
    : [];
  const sceneNodeByScriptId = new Map<string, Record<string, unknown>>();
  for (const node of Object.values(nodes)) {
    if (!node || node.stage !== 'scene' || node.orphaned) continue;
    const artifacts = (node.artifacts ?? {}) as Record<string, unknown>;
    const ssid = typeof artifacts.scriptSceneId === 'string' ? artifacts.scriptSceneId : undefined;
    if (!ssid) continue;
    const existing = sceneNodeByScriptId.get(ssid);
    if (!existing || node.parentId === activeScriptId) {
      sceneNodeByScriptId.set(ssid, node);
    }
  }

  const placesWithScenes = new Set<string>();
  const performerIds = new Set<string>();
  const scenes: PlacePlanInputScene[] = [];
  let totalShots = 0;

  for (const sc of scriptScenes) {
    const sceneId = typeof sc.id === 'string' ? sc.id : '';
    const sceneLocationId = typeof sc.locationId === 'string' ? sc.locationId : '';
    const sceneNode = sceneNodeByScriptId.get(sceneId);
    const shotList = Array.isArray(sceneNode?.shotList)
      ? (sceneNode.shotList as Array<Record<string, unknown>>)
      : [];
    const matchingShots = shotList.filter((sh) => {
      const effectivePlace = (typeof sh.locationId === 'string' && sh.locationId) || sceneLocationId;
      return placeSet.has(effectivePlace);
    });

    const sceneAtRequestedPlace = placeSet.has(sceneLocationId);
    if (!sceneAtRequestedPlace && matchingShots.length === 0) {
      continue;
    }

    if (sceneAtRequestedPlace) {
      placesWithScenes.add(sceneLocationId);
    }
    for (const sh of matchingShots) {
      const effectivePlace = (typeof sh.locationId === 'string' && sh.locationId) || sceneLocationId;
      placesWithScenes.add(effectivePlace);
      if (Array.isArray(sh.subjectAssetIds)) {
        for (const aid of sh.subjectAssetIds) {
          if (typeof aid === 'string' && assets[aid]?.category === 'character') {
            performerIds.add(aid);
          }
        }
      }
    }

    const elements: string[] = [];
    const rawElements = Array.isArray(sc.elements) ? (sc.elements as Array<Record<string, unknown>>) : [];
    for (const el of rawElements) {
      if (el?.kind === 'dialogue' && typeof el.speakerId === 'string' && assets[el.speakerId]) {
        performerIds.add(el.speakerId);
      }
      const text = formatElementText(el, assets);
      if (text) elements.push(text);
    }

    const sceneArtifacts = (sceneNode?.artifacts ?? {}) as Record<string, unknown>;
    const env = (sceneArtifacts.environment ?? {}) as Record<string, unknown>;
    totalShots += matchingShots.length;
    scenes.push({
      slugline: sc.slugline as string | undefined,
      time: sc.timeOfDay as string | undefined,
      objective: sc.objective as string | undefined,
      weather: env?.weather as string | undefined,
      practicals: env?.practicals as string[] | undefined,
      elements,
      shots: matchingShots.map((shot) => pickShotFields(shot, proj.camera as CameraPackage | undefined, (proj.aspectRatio as string | undefined) ?? '16:9')),
    });
  }

  for (const id of placeIds) {
    if (!placesWithScenes.has(id)) {
      throw new Error(`${String(assets[id].name)} has no scenes yet.`);
    }
  }

  if (totalShots === 0) {
    throw new Error('Plan the shots of these scenes first.');
  }

  const places = placeIds.map((id) => ({
    name: String(assets[id].name),
    description: assets[id].coreDescription as string | undefined,
  }));

  const performers = [...performerIds].map((id) => ({
    name: String(assets[id].name),
    description: assets[id].coreDescription as string | undefined,
  }));

  const styleTokens = (proj.styleTokens ?? {}) as Record<string, unknown>;
  const imageTreatment = (styleTokens.imageTreatment ?? {}) as Record<string, unknown>;
  const styleLines = extractPictureStyleLines(proj.styleMarkdown);

  const filmLook = {
    renderStyle: imageTreatment.renderStyle as string | undefined,
    monochrome: imageTreatment.monochrome as boolean | undefined,
    style: styleLines,
  };

  return (
    stripEmpty({
      filmLook,
      aspectRatio: proj.aspectRatio as string | undefined,
      places,
      performers,
      scenes,
    }) ?? ({ places, scenes } as PlacePlanInput)
  );
}
