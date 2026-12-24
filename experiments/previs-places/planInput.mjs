function stripEmpty(value) {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  if (Array.isArray(value)) {
    const items = value.map(stripEmpty).filter((v) => v !== undefined);
    return items.length > 0 ? items : undefined;
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const cleaned = stripEmpty(v);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }
  return value;
}

const SKIP_SECTION_RE = /^#+\s*(?:\d+\.\s*)?(?:palette\s*&\s*surface|typography|pacing|motion|audio)/i;
const KEEP_SECTION_RE = /^#+\s*(?:\d+\.\s*)?(?:photographed\s+image|image|lighting|look|cinematography|negative\s+constraints)/i;
const NON_PICTURE_LINE_RE = /\b(?:font|typography|headingCase|displayFont|bodyFont|lufs|ducking|cut cadence|rhythm mode|overshoot|easing curve|resolved at|project style guide)\b/i;

function extractPictureStyleLines(styleMarkdown) {
  if (typeof styleMarkdown !== 'string' || !styleMarkdown.trim()) return [];
  const lines = styleMarkdown.split(/\r?\n/);
  const out = [];
  let sectionState = 'neutral'; // 'keep' | 'skip' | 'neutral'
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

function formatElementText(el, assets) {
  if (!el || typeof el !== 'object') return '';
  if (el.kind === 'action') return String(el.description ?? '').trim();
  if (el.kind === 'dialogue') {
    const speaker = assets[el.speakerId]?.name || el.speaker || 'Unknown';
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
    return desc ? `[${el.cueType || 'cue'}] ${desc}` : '';
  }
  return '';
}

function pickShotFields(shot) {
  return {
    id: shot.id,
    label: shot.label,
    action: shot.action,
    shotType: shot.shotType,
    lens: shot.lens,
    movement: shot.movement,
    travel: shot.travel,
    look: shot.look,
    lookTarget: shot.lookTarget,
    notes: shot.notes,
    duration: shot.duration,
  };
}

export function extractPlaceInput(project, placeIds) {
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    throw new Error('Project must be a JSON object');
  }
  if (!Array.isArray(placeIds) || placeIds.length === 0) {
    throw new Error('At least one place asset id is required');
  }

  const assets = project.assets ?? {};
  for (const id of placeIds) {
    if (!assets[id]) {
      throw new Error(`Unknown place asset: "${id}"`);
    }
  }
  const placeSet = new Set(placeIds);

  const activeScriptId = project.activeScriptId;
  const nodes = project.nodes ?? {};
  const scriptNode = activeScriptId ? nodes[activeScriptId] : undefined;
  if (!scriptNode || scriptNode.stage !== 'script') {
    throw new Error(`Active script node "${activeScriptId ?? ''}" not found`);
  }

  const scriptScenes = Array.isArray(scriptNode.artifacts?.scenes) ? scriptNode.artifacts.scenes : [];
  const sceneNodeByScriptId = new Map();
  for (const node of Object.values(nodes)) {
    if (!node || node.stage !== 'scene' || node.orphaned) continue;
    const ssid = node.artifacts?.scriptSceneId;
    if (!ssid) continue;
    const existing = sceneNodeByScriptId.get(ssid);
    if (!existing || node.parentId === activeScriptId) {
      sceneNodeByScriptId.set(ssid, node);
    }
  }

  const placesWithScenes = new Set();
  const performerIds = new Set();
  const scenes = [];

  for (const sc of scriptScenes) {
    const sceneNode = sceneNodeByScriptId.get(sc.id);
    const shotList = Array.isArray(sceneNode?.shotList) ? sceneNode.shotList : [];
    const matchingShots = shotList.filter((sh) => {
      const effectivePlace = sh.locationId || sc.locationId;
      return placeSet.has(effectivePlace);
    });

    const sceneAtRequestedPlace = placeSet.has(sc.locationId);
    if (!sceneAtRequestedPlace && matchingShots.length === 0) {
      continue;
    }

    if (sceneAtRequestedPlace) {
      placesWithScenes.add(sc.locationId);
    }
    for (const sh of matchingShots) {
      placesWithScenes.add(sh.locationId || sc.locationId);
      if (Array.isArray(sh.subjectAssetIds)) {
        for (const aid of sh.subjectAssetIds) {
          if (assets[aid]?.category === 'character') {
            performerIds.add(aid);
          }
        }
      }
    }

    const elements = [];
    for (const el of sc.elements ?? []) {
      if (el?.kind === 'dialogue' && el.speakerId && assets[el.speakerId]) {
        performerIds.add(el.speakerId);
      }
      const text = formatElementText(el, assets);
      if (text) elements.push(text);
    }

    const env = sceneNode?.artifacts?.environment;
    scenes.push({
      slugline: sc.slugline,
      time: sc.timeOfDay,
      objective: sc.objective,
      weather: env?.weather,
      practicals: env?.practicals,
      elements,
      shots: matchingShots.map(pickShotFields),
    });
  }

  for (const id of placeIds) {
    if (!placesWithScenes.has(id)) {
      throw new Error(`Place "${assets[id].name}" (${id}) has no scenes`);
    }
  }

  const places = placeIds.map((id) => ({
    name: assets[id].name,
    description: assets[id].coreDescription,
  }));

  const performers = [...performerIds].map((id) => ({
    name: assets[id].name,
    description: assets[id].coreDescription,
  }));

  const imageTreatment = project.styleTokens?.imageTreatment ?? {};
  const styleLines = extractPictureStyleLines(project.styleMarkdown);

  const filmLook = {
    renderStyle: imageTreatment.renderStyle,
    monochrome: imageTreatment.monochrome,
    style: styleLines,
  };

  return stripEmpty({
    filmLook,
    aspectRatio: project.aspectRatio,
    places,
    performers,
    scenes,
  }) ?? {};
}
