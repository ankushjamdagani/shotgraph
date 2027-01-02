export interface PlacePlanInputShot {
  id: string;
  label?: string;
  action?: string;
  shotType?: string;
  seenFrom?: import('./storyboard.js').SeenFrom;
  lens?: string;
  movement?: string;
  travel?: string;
  look?: string;
  lookTarget?: string;
  notes?: string;
  duration?: number;
}

export interface PlacePlanInputScene {
  slugline?: string;
  time?: string;
  objective?: string;
  weather?: string;
  practicals?: string[];
  elements?: string[];
  shots?: PlacePlanInputShot[];
}

export interface PlacePlanInputPlace {
  name: string;
  description?: string;
}

export interface PlacePlanInputPerformer {
  name: string;
  description?: string;
}

export interface PlacePlanInputFilmLook {
  renderStyle?: string;
  monochrome?: boolean;
  style?: string[];
}

export interface PlacePlanInput {
  filmLook?: PlacePlanInputFilmLook;
  aspectRatio?: string;
  places: PlacePlanInputPlace[];
  performers?: PlacePlanInputPerformer[];
  scenes: PlacePlanInputScene[];
}

export interface PlacePlanObject {
  id: string;
  what: string;
  center: [number, number, number];
  size: [number, number, number];
  turn: number;
  solid: boolean;
  part: string;
}

export interface PlacePlanCameraKey {
  t: number;
  position: [number, number, number];
  target: [number, number, number];
  mm: number;
}

export type PlacePlanBody = 'person' | 'four_legs';
export type PlacePlanStance = 'stand' | 'crouch' | 'kneel' | 'sit' | 'lie';

export interface PlacePlanMarkKey {
  t: number;
  position: [number, number, number];
  stance?: PlacePlanStance;
}

export interface PlacePlanMark {
  name: string;
  main?: boolean;
  keys: PlacePlanMarkKey[];
  visible?: [number, number];
}

export interface PlacePlanShot {
  id: string;
  why: string;
  camera: PlacePlanCameraKey[];
  marks: PlacePlanMark[];
}

export interface PlacePlan {
  name: string;
  period: string;
  summary: string;
  area: {
    min: [number, number];
    max: [number, number];
  };
  objects: PlacePlanObject[];
  small: string[];
  light: string;
  performers: Array<{
    name: string;
    height: number;
    body?: PlacePlanBody;
  }>;
  shots: PlacePlanShot[];
}

export type PlacePlanProblemRule =
  | 'format'
  | 'time'
  | 'lens'
  | 'in-frame'
  | 'size'
  | 'direction'
  | 'movement'
  | 'clear-camera'
  | 'marks'
  | 'continuity'
  /** An answer that changed a set it was only to add to. */
  | 'extend';

export interface PlacePlanProblem {
  shot: string | null;
  object: string | null;
  rule: PlacePlanProblemRule;
  message: string;
}

export interface PlacePlanStoredData {
  input: PlacePlanInput;
  plan: PlacePlan;
}
