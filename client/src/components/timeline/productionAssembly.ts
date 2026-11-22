import type {
  FilmProject,
  SceneShot,
  ShotLayer,
  WorkingCut,
} from '../../types';
import type { AssemblyItem, AssemblyShot } from './assemblyModel';
export interface AssemblyDocument {
  shots: AssemblyShot[];
  items: AssemblyItem[];
  lanes: string[];
  laneNames: Record<string, string>;
  laneKinds: Record<string, 'text' | 'audio' | 'overlay'>;
  laneVolumes: Record<string, number>;
  muted: string[];
}
export const emptyAssembly: AssemblyDocument = {
  shots: [],
  items: [],
  lanes: [],
  laneNames: {},
  laneKinds: {},
  laneVolumes: {},
  muted: [],
};
export const mediaUrl = (projectId: string, file: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/media/${file.split('/').map(encodeURIComponent).join('/')}`;
export function readAssembly(
  project: FilmProject,
  cut: WorkingCut,
): AssemblyDocument {
  const doc = structuredClone(emptyAssembly);
  for (const lane of cut.lanes ?? []) {
    doc.lanes.push(lane.id);
    doc.laneNames[lane.id] = lane.name;
    doc.laneKinds[lane.id] = lane.kind === 'sound' ? 'audio' : lane.kind;
    doc.laneVolumes[lane.id] = (lane.volume ?? 1) * 100;
    if (lane.muted) doc.muted.push(lane.id);
  }
  const layerItem = (layer: ShotLayer, placementId?: string): AssemblyItem => {
    const node = project.nodes[layer.nodeId];
    const style = node?.artifacts.metadata?.textStyle ?? {};
    const lane = layer.laneId ?? layer.kind;
    if (!doc.lanes.includes(lane)) {
      doc.lanes.push(lane);
      doc.laneNames[lane] = layer.kind;
      doc.laneKinds[lane] = layer.kind === 'sound' ? 'audio' : layer.kind;
    }
    const file =
      layer.kind === 'sound'
        ? node?.artifacts.audioUrl
        : (node?.artifacts.mediaUrl ?? node?.artifacts.alphaOverlayUrl);
    return {
      id: layer.id,
      nodeId: layer.nodeId,
      lane,
      shotId: placementId,
      kind: layer.kind === 'sound' ? 'audio' : layer.kind,
      name: node?.title ?? 'Missing source',
      text:
        layer.kind === 'text' ? (node?.artifacts.textContent ?? '') : undefined,
      font: style.font ?? 'sans-serif',
      size: style.size ?? 32,
      color: style.color ?? '#ffffff',
      align: style.align ?? 'center',
      start: layer.offsetSec,
      duration: layer.durationSec,
      sourceStart: layer.sourceStartSec ?? 0,
      x: layer.x ?? 50,
      y: layer.y ?? 50,
      scale: (layer.scale ?? 1) * 100,
      opacity: (layer.opacity ?? 1) * 100,
      volume: (layer.volume ?? 1) * 100,
      fade: 0,
      fadeIn: layer.fadeInSec ?? 0,
      fadeOut: layer.fadeOutSec ?? 0,
      source: file ? mediaUrl(project.id, file) : undefined,
      mediaType:
        layer.kind === 'sound'
          ? 'audio/*'
          : node?.artifacts.metadata?.image ||
              /\.(png|jpe?g|webp)$/i.test(file ?? '')
            ? 'image/*'
            : 'video/*',
      sourceDuration: node?.artifacts.metadata?.image
        ? undefined
        : node?.artifacts.metadata?.durationSec,
    };
  };
  for (const scene of cut.scenes) {
    const sourceScene = project.scenes.find((s) => s.id === scene.sceneId);
    if (!scene.shots.length)
      doc.shots.push({
        id: `empty:${scene.sceneId}`,
        sceneId: scene.sceneId,
        plannedSceneDuration: sourceScene?.targetDurationSec ?? 5,
        scene: sourceScene?.name ?? 'Scene',
        name: sourceScene?.name ?? 'Scene',
        duration: sourceScene?.targetDurationSec ?? 5,
        take: 'Add a shot',
        placeholder: true,
      });
    for (const [index, placement] of scene.shots.entries()) {
      const id =
        placement.placementId ??
        `${scene.sceneId}:${index}:${placement.shotId}`;
      const take = project.nodes[placement.videoTakeId ?? ''];
      const videoDuration = take?.artifacts.metadata?.durationSec;
      const threeDuration =
        project.nodes[placement.threeDTakeId ?? '']?.artifacts.metadata
          ?.durationSec;
      const durations = [videoDuration, threeDuration].filter(
        (v): v is number => typeof v === 'number' && Number.isFinite(v),
      );
      doc.shots.push({
        id,
        nodeId: placement.shotId,
        sceneId: scene.sceneId,
        plannedSceneDuration: sourceScene?.targetDurationSec ?? 5,
        scene: sourceScene?.name ?? 'Scene',
        name: project.nodes[placement.shotId]?.title ?? 'Missing shot',
        duration: placement.durationSec,
        trimStart: placement.trimStartSec,
        take: take?.title ?? 'Choose take',
        takeId: placement.videoTakeId,
        threeTakeId: placement.threeDTakeId,
        sourceDuration: durations.length ? Math.min(...durations) : undefined,
        videoSourceDuration: videoDuration,
        threeSourceDuration: threeDuration,
      });
      doc.items.push(
        ...(placement.layers ?? []).map((layer) => layerItem(layer, id)),
      );
    }
  }
  doc.items.push(...cut.layers.map((layer) => layerItem(layer)));
  return doc;
}
export function writeAssembly(
  _project: FilmProject,
  base: WorkingCut,
  doc: AssemblyDocument,
) {
  const layer = (item: AssemblyItem): ShotLayer => ({
    id: item.id,
    nodeId: item.nodeId ?? item.id,
    kind:
      item.kind === 'audio'
        ? 'sound'
        : item.kind === 'text'
          ? 'text'
          : 'overlay',
    laneId: item.lane,
    offsetSec: item.start,
    durationSec: item.duration,
    sourceStartSec: item.sourceStart ?? 0,
    x: item.x,
    y: item.y,
    scale: item.scale / 100,
    opacity: item.opacity / 100,
    volume: item.volume / 100,
    fadeInSec: item.fadeIn ?? item.fade,
    fadeOutSec: item.fadeOut ?? item.fade,
  });
  const sceneOrder = [
    ...new Set(
      doc.shots.map((s) => s.sceneId).filter((id): id is string => !!id),
    ),
    ...base.scenes
      .filter((s) => !doc.shots.some((p) => p.sceneId === s.sceneId))
      .map((s) => s.sceneId),
  ];
  const cut: WorkingCut = {
    ...base,
    lanes: doc.lanes.map((id) => ({
      id,
      name: doc.laneNames[id] ?? id,
      kind:
        doc.laneKinds[id] === 'audio'
          ? 'sound'
          : doc.laneKinds[id] || 'overlay',
      volume: (doc.laneVolumes[id] ?? 100) / 100,
      muted: doc.muted.includes(id),
    })),
    scenes: sceneOrder.map((sceneId) => {
      const shots: SceneShot[] = doc.shots
        .filter((s) => s.sceneId === sceneId && !s.placeholder)
        .map((s) => ({
          placementId: s.id,
          shotId: s.nodeId!,
          trimStartSec: s.trimStart ?? 0,
          durationSec: s.duration,
          videoTakeId: s.takeId,
          threeDTakeId: s.threeTakeId,
          layers: doc.items.filter((i) => i.shotId === s.id).map(layer),
        }));
      return {
        sceneId,
        shots,
      };
    }),
    layers: doc.items.filter((i) => !i.shotId).map(layer),
  };
  const sources = [
    ...new Map(
      doc.items
        .filter((i) => i.kind === 'text')
        .map((i) => [
          i.nodeId ?? i.id,
          {
            id: i.nodeId ?? i.id,
            text: i.text ?? '',
            font: i.font,
            size: i.size,
            color: i.color,
            align: i.align ?? 'center',
          },
        ]),
    ).values(),
  ];
  return { cut, sources };
}
export function splitAssembly(
  doc: AssemblyDocument,
  id: string,
  local: number,
  fps: number,
): AssemblyDocument {
  const shot = doc.shots.find((s) => s.id === id);
  if (!shot || shot.placeholder) return doc;
  const at = Math.round(local * fps) / fps;
  if (at < 1 / fps || shot.duration - at < 1 / fps) return doc;
  const rightId = crypto.randomUUID();
  const shots = doc.shots.flatMap((s) =>
    s.id === id
      ? [
          { ...s, duration: at },
          {
            ...s,
            id: rightId,
            trimStart: (s.trimStart ?? 0) + at,
            duration: s.duration - at,
          },
        ]
      : [s],
  );
  const items = doc.items.flatMap((item) => {
    if (item.shotId !== id) return [item];
    if (item.start >= at)
      return [{ ...item, shotId: rightId, start: item.start - at }];
    if (item.start + item.duration <= at) return [item];
    const firstDuration = at - item.start;
    return [
      {
        ...item,
        duration: firstDuration,
        fadeOut: 0,
        fadeIn: Math.min(item.fadeIn ?? item.fade, firstDuration),
      },
      {
        ...item,
        id: crypto.randomUUID(),
        shotId: rightId,
        start: 0,
        sourceStart: (item.sourceStart ?? 0) + firstDuration,
        duration: item.duration - firstDuration,
        fadeIn: 0,
        fadeOut: Math.min(
          item.fadeOut ?? item.fade,
          item.duration - firstDuration,
        ),
      },
    ];
  });
  return { ...doc, shots, items };
}

/** Keep an empty scene visible, matching the persisted cut's planned scene duration. */
export function removeAssemblyShot(
  doc: AssemblyDocument,
  id: string,
): AssemblyDocument {
  const shot = doc.shots.find((s) => s.id === id);
  if (!shot) return doc;
  const others = doc.shots.filter((s) => s.id !== id);
  if (shot.sceneId && !others.some((s) => s.sceneId === shot.sceneId)) {
    const placeholder: AssemblyShot = {
      id: `empty:${shot.sceneId}`,
      sceneId: shot.sceneId,
      scene: shot.scene,
      name: shot.scene,
      duration: shot.plannedSceneDuration ?? 5,
      plannedSceneDuration: shot.plannedSceneDuration ?? 5,
      take: 'Add a shot',
      placeholder: true,
    };
    others.splice(doc.shots.indexOf(shot), 0, placeholder);
  }
  return {
    ...doc,
    shots: others,
    items: doc.items.filter((item) => item.shotId !== id),
  };
}
