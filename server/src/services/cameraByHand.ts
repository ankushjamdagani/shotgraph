import { planCast } from '../domain/assets.js';
import type { PlacePlan } from '../domain/placePlan.js';
import { inferPerformerBody } from '../domain/placeStaging.js';
import { effectivePlan } from '../domain/reframe.js';
import { parseRehearsalMove } from '../domain/rehearsalIntent.js';
import { rehearsalDuration } from '../domain/shotRehearsal.js';
import { shotLayout } from '../domain/shotSet.js';
import { shotSpecFromPanel } from '../domain/shotSpec.js';
import { shotViewpointSubject, type ShotPlan } from '../domain/storyboard.js';
import {
  completePrevisCamera, constrainPrevisToSpec, previsSubjectKey, standInSize, type PrevisLayout, type PrevisObject,
} from './previsLayout.js';
import type { FilmProject, ShotCamera, VersionNode } from './projectService.js';
import { freeSpot } from './shotCamera/plan.js';

type Vec3 = [number, number, number];
const COLOURS = ['#3b82f6', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#ef4444'];
/** Metres between two people who stand in a row. */
const APART = 1.2;

/**
 * Where a shot starts for somebody who sets its camera up: everybody of its cast stands there, in free spots of the 3D
 * set, or in a row on a plain floor. No model is asked. People who already stand on the scene's stage stay where they are.
 */
export function layoutByHand(project: FilmProject, previs: VersionNode, scene: VersionNode, plan: ShotPlan, camera: ShotCamera, set?: PlacePlan): PrevisLayout | undefined {
  const start = shotLayout(project, previs, scene.shotList, plan.id, camera.id);
  const layout: PrevisLayout = { objects: [...start?.objects ?? []] };
  const there = (name: string, id: string) => layout.objects.some((object) => object.subjectId === id || previsSubjectKey(object.name) === previsSubjectKey(name));
  const people = planCast(project, scene, plan, previs).filter(({ asset }) => asset.category === 'character' && !there(asset.name, asset.id));
  const taken: Vec3[] = [];
  people.forEach(({ asset }, index) => {
    const known = set?.performers.find((person) => previsSubjectKey(person.name) === previsSubjectKey(asset.name));
    const body = known?.body ?? inferPerformerBody(asset.name);
    const height = known?.height ?? (body === 'four_legs' ? 0.7 : 1.7);
    const feet: Vec3 = set ? freeSpot(layout, set, taken) : [(index - (people.length - 1) / 2) * APART, 0, layout.objects.length > index ? APART : 0];
    taken.push(feet);
    const person: PrevisObject = {
      id: asset.id, subjectId: asset.id, name: asset.name, kind: 'actor', shape: 'box', color: COLOURS[index % COLOURS.length],
      ...(body ? { body } : {}), size: standInSize(body, height), position: [feet[0], feet[1] + height / 2, feet[2]], facingDeg: 0,
    };
    layout.objects.push(person);
  });
  if (!layout.objects.length) return undefined;
  const settings = camera.camera;
  const filmed = effectivePlan(plan, settings, rehearsalDuration(plan, camera) || 4);
  const spec = shotSpecFromPanel(filmed, { aperture: settings?.aperture, viewpointSubject: shotViewpointSubject(project.assets, filmed) });
  const actors = layout.objects.filter(({ kind }) => kind === 'actor').map(({ name }) => name);
  layout.camera = start?.camera ?? { subjects: (actors.length ? actors : [layout.objects[0].name]).slice(0, 4), angle: 'eye', side: 'front' };
  return constrainPrevisToSpec(completePrevisCamera(layout, [plan.notes, plan.movement].filter(Boolean).join('. '), parseRehearsalMove(settings?.cameraMovement), plan.action), spec);
}
