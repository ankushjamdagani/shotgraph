/** Prototype fixture: one hierarchy chain so every variant renders the same inherited context. */

export type Owner = 'Idea' | 'Story' | 'Script' | 'Scene' | 'Storyboard' | 'Previs' | 'Voice' | 'Mood' | 'Look' | 'Asset';

export interface ContextItem {
  owner: Owner;
  label: string;
  value: string;
}

export const film = {
  idea: {
    logline: 'A night-shift nurse walks home through a flooded city and has to decide whether to answer her estranged brother’s call.',
    want: 'Get home before dawn',
    flaw: 'Refuses help',
    stakes: 'Last chance to reconcile before he leaves the country',
  },
  story: { payoff: 'She answers on the final step of her stairwell.' },
  mood: 'Quiet ache, withheld warmth',
  look: 'Sodium-vapour night, 35mm grain, crushed teal shadows',
  scene: {
    slug: 'EXT. CANAL BRIDGE — NIGHT',
    objective: 'Mara hesitates on the bridge as the phone rings',
    location: 'Narrow iron footbridge, puddled deck, shuttered kiosks',
    weather: '3am, light drizzle, low fog over water',
    lighting: 'Single sodium lamp camera-left, cool bounce off water',
    axis: 'Camera stays on the canal side; Mara crosses left → right',
    entering: 'Coat soaked, phone in right hand, hood down',
    exiting: 'Phone pressed to ear, walking faster',
    durationSec: 18,
  },
  cast: [
    { name: 'Mara', ref: 'Mara · Scrubs v2' },
    { name: 'Footbridge', ref: 'Location · Wet night' },
  ],
};

export interface Panel {
  id: string;
  label: string;
  beat: string;
  shotSize: 'EWS' | 'WS' | 'MS' | 'MCU' | 'CU' | 'ECU' | 'OTS' | 'Insert';
  angle: 'Eye' | 'High' | 'Low' | 'Dutch';
  subject: string;
  eyeline: string;
  dialogue?: string;
  transition: string;
  durationSec: number;
  hue: number;
  status: 'frame' | 'stale' | 'empty';
  previs?: 'approved' | 'draft' | 'drift';
  beatIds: string[];
}

export const beats = [
  { id: 'b1', kind: 'action', text: 'Fog rolls over the canal. A lone figure steps onto the bridge.' },
  { id: 'b2', kind: 'action', text: 'Mara’s phone buzzes. She stops under the lamp.' },
  { id: 'b3', kind: 'action', text: 'Screen: DANNY. She stares at it.' },
  { id: 'b4', kind: 'dialogue', text: 'MARA (to herself) · Not tonight.' },
  { id: 'b5', kind: 'silence', text: 'Rain. The phone keeps ringing.' },
  { id: 'b6', kind: 'action', text: 'She lifts it to her ear and walks on.' },
] as const;

export const panels: Panel[] = [
  { id: 'p1', label: '1A', beat: 'Fog over canal; figure enters bridge', shotSize: 'EWS', angle: 'High', subject: 'Bridge + Mara (small)', eyeline: '—', transition: 'Cut', durationSec: 4, hue: 205, status: 'frame', previs: 'approved', beatIds: ['b1'] },
  { id: 'p2', label: '1B', beat: 'Phone buzzes, she stops under lamp', shotSize: 'MS', angle: 'Eye', subject: 'Mara', eyeline: 'Down to phone', transition: 'Cut', durationSec: 3, hue: 32, status: 'frame', previs: 'drift', beatIds: ['b2'] },
  { id: 'p3', label: '1C', beat: 'Screen reads DANNY', shotSize: 'Insert', angle: 'High', subject: 'Phone screen', eyeline: '—', transition: 'Cut', durationSec: 2, hue: 190, status: 'stale', previs: 'draft', beatIds: ['b3'] },
  { id: 'p4', label: '1D', beat: '“Not tonight.”', shotSize: 'CU', angle: 'Low', subject: 'Mara', eyeline: 'Off-left, lamp', dialogue: 'Not tonight.', transition: 'J-Cut', durationSec: 4, hue: 28, status: 'frame', beatIds: ['b4', 'b5'] },
  { id: 'p5', label: '1E', beat: 'Answers, walks out of frame', shotSize: 'WS', angle: 'Eye', subject: 'Mara exits R', eyeline: 'Forward', transition: 'Dissolve', durationSec: 5, hue: 215, status: 'empty', beatIds: ['b6'] },
];

/** Context visible to the Storyboard (ancestors only). */
export const storyboardInherits: ContextItem[] = [
  { owner: 'Script', label: 'Scene', value: film.scene.slug },
  { owner: 'Scene', label: 'Location', value: film.scene.location },
  { owner: 'Scene', label: 'Lighting', value: film.scene.lighting },
  { owner: 'Scene', label: 'Axis', value: film.scene.axis },
  { owner: 'Mood', label: 'Mood', value: film.mood },
  { owner: 'Look', label: 'Look', value: film.look },
  { owner: 'Asset', label: 'Cast', value: film.cast.map((c) => c.ref).join(', ') },
];

export const previsInherits: ContextItem[] = [
  { owner: 'Storyboard', label: 'Panel', value: '1B · MS · Eye level · Mara, eyeline down to phone' },
  { owner: 'Scene', label: 'Layout', value: 'Bridge 2.4m wide, lamp camera-left, kiosks frame right' },
  { owner: 'Scene', label: 'Axis', value: film.scene.axis },
  { owner: 'Voice', label: 'Dialogue', value: 'No line in panel · ring tone 0.4s in' },
];

export const shotInherits: { group: Owner; items: ContextItem[] }[] = [
  { group: 'Previs', items: [
    { owner: 'Previs', label: 'Camera', value: '40mm · f/2 · 1.5m · slow push-in 0.4m' },
    { owner: 'Previs', label: 'Blocking', value: 'Mara mark B under lamp, faces camera-left 20°' },
    { owner: 'Previs', label: 'Duration', value: '3.0s @ 24fps · 2.39:1' },
  ] },
  { group: 'Storyboard', items: [
    { owner: 'Storyboard', label: 'Composition', value: 'MS, eye level, eyeline down to phone' },
    { owner: 'Storyboard', label: 'Frame', value: 'Panel 1B key frame (current)' },
  ] },
  { group: 'Scene', items: [
    { owner: 'Scene', label: 'Location', value: film.scene.location },
    { owner: 'Scene', label: 'Time', value: film.scene.weather },
    { owner: 'Scene', label: 'Lighting', value: film.scene.lighting },
    { owner: 'Scene', label: 'Continuity in', value: film.scene.entering },
  ] },
  { group: 'Script', items: [
    { owner: 'Script', label: 'Action', value: 'Mara’s phone buzzes. She stops under the lamp.' },
  ] },
  { group: 'Story', items: [
    { owner: 'Idea', label: 'Want', value: film.idea.want },
    { owner: 'Story', label: 'Character', value: 'Mara — refuses help, guarded' },
  ] },
  { group: 'Look', items: [
    { owner: 'Mood', label: 'Mood', value: film.mood },
    { owner: 'Look', label: 'Look', value: film.look },
  ] },
  { group: 'Asset', items: [
    { owner: 'Asset', label: 'Subjects', value: film.cast.map((c) => c.ref).join(', ') },
  ] },
];

export const takes = [
  { id: 't1', label: 'Take 1', model: 'Wan 2.2 · i2v', seed: 4412, hue: 30, preferred: false, stale: true, note: 'Lamp drifted right' },
  { id: 't2', label: 'Take 2', model: 'Wan 2.2 · i2v', seed: 9081, hue: 34, preferred: true, stale: false, note: 'Clean push-in' },
  { id: 't3', label: 'Take 3', model: 'LTX 0.9 · i2v', seed: 113, hue: 24, preferred: false, stale: false, note: 'Faster move' },
];
