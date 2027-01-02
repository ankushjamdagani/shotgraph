// PROTOTYPE, throwaway. Round 3: every action of the shot view has a place. See docs/shot-view-inventory.md.
// Nothing is saved, nothing is sent and nothing reaches the app.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import data from './data.js';
import script from './script.js';

const $ = (id) => document.getElementById(id);
const V = (a) => new THREE.Vector3(...a);
const UP = new THREE.Vector3(0, 1, 0);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clamp = THREE.MathUtils.clamp, rad = THREE.MathUtils.degToRad, deg = THREE.MathUtils.radToDeg;
const copy = (x) => structuredClone(x), round = (n, d = 2) => Number(n.toFixed(d));
const GAP = 0.12, HOOK = [1.02, 1.68, -1.32];

// ---- Shots ---------------------------------------------------------------------------------------------------
const PLAN_VIEW = { OTS: 'Over the shoulder', POV: 'Through their eyes' };
const PLAN_SIZE = { WS: 'Wide', MS: 'Medium', MCU: 'Chest up', CU: 'Close-up', Insert: 'Detail' };
const PLAN_MOVE = { Static: 'Still', 'Push-In': 'Push in', Handheld: 'Handheld', 'Tilt Up': 'Look up' };
const FACES = { 'Vun4RW-pnl-1': [35], 'Vun4RW-pnl-3': [55], 'sC8HHe-pnl-1': [70, 80, 88], 'sC8HHe-pnl-2': [88], 'sC8HHe-pnl-3': [60] };
const PLACES = ['Lift car', 'Machine room', 'Lift car', 'Floor 9 corridor'];
const person = (name, marks, more = {}) => ({ name, kind: 'person', marks, first: copy(marks), scope: 'shot', body: 'Person', ...more });
const thing = (name, marks, more = {}) => ({ name, kind: 'thing', marks, first: copy(marks), scope: 'shot', ...more });
function start(shot, s) {
  const mm = parseInt(shot.lens, 10), sec = shot.duration, test = data.tests.find((x) => x.id === shot.id), two = shot.id === 'Vun4RW-pnl-2', three = shot.id === 'Vun4RW-pnl-3';
  const at = { pos: [0, 0.84, 0], face: 20, stance: 'stand' };
  const marks = two ? data.mara.map((m) => ({ ...m, stance: 'stand' })) : test ? test.marks[0].keys.map((k, i) => ({ at: k.t / sec, pos: [k.position[0], 0.84, k.position[2]], face: FACES[shot.id][i] ?? FACES[shot.id][0], stance: 'stand' })) : [{ at: 0, ...at }];
  const keys = two ? copy(data.cam) : test ? test.camera.map((k) => ({ at: k.t / sec, pos: k.position, look: three ? [k.target[0], k.target[1] + 0.34, k.target[2]] : k.target })) : [{ at: 0, pos: [0.6, 1.5, 3.6], look: [0, 1.25, 0] }];
  const cam = { keys, mm, shake: shot.movement === 'Handheld', move: keys.length > 1 ? 'path' : 'still', far: 'some', keep: 'mara', planKey: planKey({ size: PLAN_SIZE[shot.shotType] ?? 'Medium', mm, move: PLAN_MOVE[shot.movement] ?? 'Still', sec }), blur: 'f/2.8', lean: 0, film: 'Super 35', ease: 'both', sec };
  const quotes = [...shot.action.matchAll(/["“]([^"”]{4,})["”]/g)].map((m) => m[1]);
  return {
    room: PLACES[s] === 'Lift car' ? 'lift' : null, stage: !test || shot.id === 'sC8HHe-pnl-3' ? 'none' : 'ready', cam, cams: [copy(cam)], i: 0, ok: two ? { i: 0, key: camKey(cam) } : null,
    cast: { mara: person('Mara', marks), phone: thing('Handset', two ? copy(data.phone) : [{ at: 0, pos: three ? [0.6, 1.56, -1.3] : HOOK, face: three ? -70 : 0 }], test ? {} : { gone: true, never: true }) },
    lights: PLACES[s] === 'Lift car' ? { tube: { name: 'Ceiling tube', pos: [0, 2.34, -0.1], power: 60, warm: 15, on: true, scope: 'all', fixed: true }, landing: { name: 'Landing lamp', pos: [-0.2, 2.2, -5.1], power: 55, warm: 90, on: true, scope: 'all', fixed: true } } : {},
    mood: { name: 'As the set', warm: 50, power: 50, lamps: 'built', scope: 'all', source: '' }, sun: { on: false, az: 40, up: 35, edge: 'Soft' }, parts: {},
    out: [], moments: two ? [{ id: 'm1', at: 1.45, name: 'She lifts the handset' }] : [], lines: quotes.map((text, i) => ({ id: 'l' + i, who: three ? 'Voice on the phone' : 'Mara', text, at: two ? 2 : 0.4, on: true })),
    plan: { text: shot.action, view: PLAN_VIEW[shot.shotType] ?? 'Straight on', where: PLACES[s], size: PLAN_SIZE[shot.shotType] ?? 'Medium', side: 'Free', mm, move: PLAN_MOVE[shot.movement] ?? 'Still', sec, look: '', looks: shot.lookTarget ?? '', travel: 'Stays', notes: shot.notes ?? '' }, cover: script.cover[shot.id] ?? [],
    sketches: [], sk: 0, sketchStyle: 'Sketch', frames: { start: two ? [{ src: 'frame.jpg', words: 'First frame', key: camKey(cam) }] : [], end: [] }, f: { start: 0, end: 0 }, tab: 'start', hasEnd: false, frameOk: false,
    wish: { change: '', again: '', without: '' }, many: 1, picked: ['The camera', PLACES[s], 'Mara', 'Film look'], takes: [], k: 0, used: null, tmany: 1, say: { next: '', change: '', without: '', keep: false, seed: '' }, from: 'Frame 1',
  };
}
const planKey = (p) => JSON.stringify([p.size, p.mm, p.move, p.sec]);
const camKey = (c) => JSON.stringify([c.keys, c.mm, c.shake, c.sec, c.lean]);
/** Who is in it, as the shot list has it. Tomas sleeps in another car, so he is left out of 1.2. */
const withTomas = (st, id) => { if (script.who[id]?.includes('tomas') && id !== 'Vun4RW-pnl-2') st.cast.tomas = person('Tomas', [{ at: 0, pos: [-0.5, 0.84, 0.5], face: 180, stance: 'stand' }]); return st; };
const SCENES = data.scenes.map((sc, i) => ({ title: PLACES[i], starts: '', ends: '', weather: '', lamps: i % 2 ? [] : ['Ceiling tube', 'Landing lamp'], length: round(sc.shots.reduce((n, x) => n + x.duration, 0)), look: '', notes: '' }));
let SHOTS = data.scenes.flatMap((sc, s) => sc.shots.map((shot) => ({ id: shot.id, label: shot.label, scene: s, src: shot, state: withTomas(start(shot, s), shot.id), past: [], future: [] })));
const noOf = (shot) => `${shot.scene + 1}.${SHOTS.filter((x) => x.scene === shot.scene && !x.angleOf).indexOf(shot.angleOf ? SHOTS.find((x) => x.id === shot.angleOf) : shot) + 1}${shot.angleOf ? String.fromCharCode(97 + SHOTS.filter((x) => x.angleOf === shot.angleOf).indexOf(shot) + 1) : ''}`;
let now = SHOTS[1], S = now.state;
let main = 'set', sel = 'cam', tool = 'move', drag = 'around', whole = true, t = 0, playing = false, dirty = true, step = 'camera', thumbDue = 0;
let rec = null, draw = false, names = false, thirds = false, cmp = null, reach = null, checked = 0;
const SEC = () => S.cam.sec;
const remember = () => { now.past.push(JSON.stringify(S)); if (now.past.length > 80) now.past.shift(); now.future = []; };
const keep = (next) => { S = now.state = next; };
const sameRoom = () => SHOTS.filter((x) => x !== now && x.state.room === S.room && S.room);
/** What counts for all shots of a set is one thing: the other shots here get it too, once it is clear that they should. */
function share() {
  if (reach) return;
  for (const { state, scene: sc } of sameRoom()) {
    for (const [id, l] of Object.entries(state.lights)) if (!l.fixed && l.from === now.id && S.lights[id]?.scope !== 'all') delete state.lights[id];
    for (const [id, l] of Object.entries(S.lights)) if (l.scope === 'all' && state.lights[id]?.scope !== 'shot') state.lights[id] = copy(l);
    if (S.mood.scope === 'all' && state.mood.scope === 'all') { state.mood = copy(S.mood); state.sun = copy(S.sun); }
    for (const [id, x] of Object.entries(S.parts)) if (x.scope === 'all' && state.parts[id]?.scope !== 'shot') state.parts[id] = copy(x);
    if (sc === now.scene) for (const [id, c] of Object.entries(S.cast)) if (c.scope === 'all' && state.cast[id]) { Object.assign(state.cast[id].marks[0], copy({ pos: c.marks[0].pos, face: c.marks[0].face })); if (c.k) state.cast[id].k = copy(c.k); }
  }
}
const touched = () => { dirty = true; thumbDue = performance.now() + 500; };
const change = (fn) => { remember(); fn(); share(); touched(); };
const go = (from, to) => { if (!from.length) return; to.push(JSON.stringify(S)); keep(JSON.parse(from.pop())); share(); reach = null; if (!exists(sel)) sel = 'cam'; touched(); };
const isLight = (id) => ['mood', 'sun'].includes(id) || Boolean(S.lights[id]);
const exists = (id) => ['cam', 'look', 'mood', 'sun'].includes(id) || Boolean(S.cast[id] || S.lights[id]) || S.moments.some((m) => m.id === id) || S.lines.some((l) => l.id === id) || (S.room === 'lift' && data.set.some((o) => o.id === id));
const NAMES = { 'wall.right': 'Right wall', 'wall.left': 'Left wall', 'wall.back': 'Back wall', 'roof.steel': 'Roof', 'wall.front.right': 'Front wall, right', 'wall.front.left': 'Front wall, left', 'wall.front.header': 'Beam over the door', 'door.left': 'Left door', 'door.right': 'Right door', 'panel.brass': 'Button panel', 'indicator.floor': 'Floor indicator', 'phone.box': 'Phone hook', 'rail.right': 'Right rail', 'rail.left': 'Left rail', 'rail.back': 'Back rail', 'toolbox.floor': 'Tool case', 'rag.bucket': 'Bucket', 'landing.wall.back': 'Landing wall', 'landing.wall.left': 'Landing, left wall', 'landing.wall.right': 'Landing, right wall', 'landing.ceiling': 'Landing ceiling', 'floor.rubber': 'Floor', 'hatch.roof': 'Roof hatch', 'grille.vent': 'Vent', 'plate.capacity': 'Load plate', 'kickplate.right': 'Kick plate', 'landing.floor': 'Landing floor', 'landing.sign': 'Level sign' };
const nameOf = (id) => ({ cam: 'Camera', look: 'Where it looks', mood: 'Light', sun: 'Sun' })[id] ?? S.cast[id]?.name ?? S.lights[id]?.name ?? S.moments.find((m) => m.id === id)?.name ?? (S.lines.some((l) => l.id === id) ? 'Script line' : NAMES[id] ?? id.replaceAll('.', ' '));
const there = () => Object.entries(S.cast).filter(([, c]) => !c.gone && !c.lost);

function sample(marks, at, second, even) {
  const i = marks.findIndex((m) => m.at > at);
  if (i === 0) return marks[0]; if (i < 0) return marks.at(-1);
  const a = marks[i - 1], b = marks[i]; let k = (at - a.at) / (b.at - a.at); if (!even) k = k * k * (3 - 2 * k);
  const mix = (x, y) => x.map((v, n) => v + (y[n] - v) * k), out = { at, pos: mix(a.pos, b.pos), stance: a.stance };
  if (second) out.look = mix(a.look, b.look); else out.face = a.face + (((b.face - a.face + 540) % 360) - 180) * k;
  return out;
}
/** How the time between two marks is spent. `flow` is for a path with more marks: it leaves and arrives gently but does not stop on the way. */
const back = (k) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2, soft = (k) => k * k * (3 - 2 * k), leave = (k) => 2 * k * k - k ** 3, arrive = (k) => 1 - leave(1 - k);
const EASES = [['linear', 'Linear', 'Same speed', (k) => k], ['in', 'Ease in', 'Starts gently', (k) => k * k], ['out', 'Ease out', 'Stops gently', (k) => 1 - (1 - k) ** 2], ['both', 'Ease in and out', 'Gentle at both ends', soft], ['sharp', 'Sharp', 'Quick in the middle', (k) => k < 0.5 ? 16 * k ** 5 : 1 - 16 * (1 - k) ** 5], ['over', 'Overshoot', 'Goes past, settles back', back], ['stops', 'Stop at marks', 'Rests at every mark', soft]];
const easeOf = (id) => EASES.find(([x]) => x === id) ?? EASES[3];
function camSample(cam, at) {
  const ks = cam.keys, i = ks.findIndex((k) => k.at > at); if (i === 0) return ks[0]; if (i < 0) return ks.at(-1);
  const a = ks[i - 1], b = ks[i], last = ks.length - 1, own = a.ease, path = cam.move === 'path' && last > 1, e = own ?? (cam.move === 'follow' ? 'stops' : cam.ease), k0 = (at - a.at) / (b.at - a.at);
  const k = !path || own || ['sharp', 'stops', 'linear'].includes(e) ? easeOf(e)[3](k0) : e === 'over' ? i === last ? back(k0) : k0 : (e === 'in' || e === 'both') && i === 1 ? leave(k0) : (e === 'out' || e === 'both') && i === last ? arrive(k0) : k0;
  const lean = (n, f, x) => { const p = ks[Math.max(0, n - 1)], q = ks[Math.min(last, n + 1)]; return (q[f][x] - p[f][x]) / (q.at - p.at) * (b.at - a.at); };
  const mix = (f) => a[f].map((v, x) => path ? v + lean(i - 1, f, x) * k * (1 - k) ** 2 + (b[f][x] - v) * k * k * (3 - 2 * k) - lean(i, f, x) * k * k * (1 - k) : v + (b[f][x] - v) * k);
  return { at, pos: mix('pos'), look: mix('look') };
}
const spotAt = (at) => { const c = camAt(at); return { pos: [...c.pos], look: [...c.look] }; }, recCam = () => rec && rec.step !== 'review' ? rec.goal : camAt();
const saved = () => ({ path: rec.path, fixes: copy(rec.fixes), cut: rec.cut ?? t });
/** A correction moves the camera at one moment; what is near in time gives way, so the move stays one piece. */
const bell = (d) => d >= 0.3 ? 0 : (1 + Math.cos(Math.PI * d / 0.3)) / 2;
const bend = (keys, fixes) => fixes.reduce((ks, f) => { const out = copy(ks); if (!ks.some((k) => Math.abs(k.at - f.at) < 0.03)) { const c = camSample({ keys: ks, move: 'path', ease: 'both' }, f.at); out.push({ at: f.at, pos: [...c.pos], look: [...c.look] }); out.sort((a, b) => a.at - b.at); } for (const k of out) { const w = bell(Math.abs(k.at - f.at)); k.pos = k.pos.map((v, x) => v + f.dp[x] * w); k.look = k.look.map((v, x) => v + f.dl[x] * w); } return out; }, keys);
const rebuild = () => { rec.keys = bend(steadied(rec.path, rec.steady), rec.fixes); };
const hold = () => { if (rec?.step !== 'review' || rec.cut !== undefined) return; playing = false; rec.cut = t; dirty = true; };
function correct(pos, look) {
  hold(); rec.help = false; if (!rec.open) { rec.past.push(saved()); rec.open = true; rec.fixes = [...rec.fixes, { at: t, dp: [0, 0, 0], dl: [0, 0, 0] }]; }
  const c = camAt(), f = rec.fixes.at(-1), p = walk(V(c.pos), pos); p.y = Math.max(0.15, p.y); const l = rec.aim ? chest() : look; f.dp = f.dp.map((v, x) => v + p.toArray()[x] - c.pos[x]); f.dl = f.dl.map((v, x) => v + l.toArray()[x] - c.look[x]); rebuild(); dirty = true;
}
/** Every recording of this move keeps its own corrections, steadiness and steps back. */
const stash = () => { if (rec.cur !== undefined) rec.tapes[rec.cur] = { path: rec.path, fixes: rec.fixes, past: rec.past, film: rec.film, steady: rec.steady }; };
function openTape(i) { if (!rec.tapes[i]) return; settle(); if (rec.step === 'review') stash(); held.clear(); const here = rec.step === 'review' && rec.cut !== undefined; Object.assign(rec, rec.tapes[i], { cur: i, step: 'review', old: null, help: false, filmDue: rec.tapes[i].film.filter(Boolean).length === FILM ? FILM : 0, rest: 0 }); rebuild(); if (!here) { rec.cut = undefined; t = 0; playing = true; } dirty = true; }
const settle = () => { if (rec?.open) { rec.open = false; rec.filmDue = 0; dirty = true; } };
const camAt = (at = t) => rec ? rec.step === 'review' ? camSample({ keys: rec.keys, move: 'path', ease: 'both' }, at) : rec.now : camSample(S.cam, at);
const castAt = (id, at = t) => sample(S.cast[id].marks, at);
const lead = () => S.cam.keep === 'all' && there().length > 1 ? 'all' : S.cast[S.cam.keep] && !S.cast[S.cam.keep].gone ? S.cam.keep : there()[0]?.[0] ?? 'mara';
const leadCast = () => S.cast[lead()] ?? { kind: 'group', marks: [] };
/** Everyone together: their middle, and as front the side of the line between the first two of them. */
const middle = (at) => { const all = there().map(([id]) => castAt(id, at)), p = all.reduce((a, m) => a.add(V(m.pos)), new THREE.Vector3()).divideScalar(all.length), [a, b] = all; return { id: 'all', at, pos: p.toArray(), face: deg(Math.atan2(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2])) + 90, stance: 'stand' }; };
const subj = (at = t) => lead() === 'all' ? middle(at) : { ...castAt(lead(), at), id: lead() };
const HEADS = { stand: 0.66, sit: 0.3, kneel: 0.3, crouch: 0.26, lie: -0.7 };
const headOf = (m) => m.id === 'all' ? there().reduce((a, [id]) => a.add(headOf({ ...castAt(id, m.at), id })), new THREE.Vector3()).divideScalar(there().length) : S.cast[m.id]?.kind === 'thing' ? V(m.pos) : V(m.pos).add(new THREE.Vector3(m.stance === 'lie' ? -0.66 * Math.sin(rad(m.face)) : 0, HEADS[m.stance] ?? 0.66, m.stance === 'lie' ? -0.66 * Math.cos(rad(m.face)) : 0));
const FILMS = { 'Super 35': 7, 'Full frame': 10.1, '16 mm': 2.9 }, fovOf = (mm) => 2 * deg(Math.atan(FILMS[S.cam.film] / mm)); // 16:9
/** The lens at a moment: a point of the move may have its own. */
const mmAt = (at = t) => { const ks = S.cam.keys, i = ks.findIndex((k) => k.at > at), of = (k) => k.mm ?? S.cam.mm; if (i === 0) return of(ks[0]); if (i < 0) return of(ks.at(-1)); const a = ks[i - 1], b = ks[i]; return of(a) + (of(b) - of(a)) * (at - a.at) / (b.at - a.at); };
const who = () => lead() === 'all' ? 'everyone' : nameOf(lead());

// ---- Scene ---------------------------------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.autoClear = false;
const scene = new THREE.Scene(), setOnly = new THREE.Group(); scene.add(setOnly);
const COLOUR = [[/^landing\.wall|landing\.ceiling/, '#66705f'], [/^landing\.floor/, '#5b5953'], [/^floor/, '#26262a'], [/^door/, '#70747a'], [/brass|indicator|capacity/, '#a67c35'], [/phone/, '#b32a24'], [/^rail/, '#4d3622'], [/toolbox/, '#59623f'], [/bucket|kick/, '#83878a'], [/light\.tube/, '#eaf6ff'], [/landing\.light/, '#ffc26b'], [/sign/, '#c9c4ae'], [/.*/, '#626a70']];
const room = new THREE.Group(); scene.add(room);
const set = data.set.map((o) => {
  const mat = new THREE.MeshStandardMaterial({ color: COLOUR.find(([r]) => r.test(o.id))[1], roughness: 0.75, metalness: /wall|door|brass/.test(o.id) ? 0.25 : 0, transparent: true });
  if (/light/.test(o.id)) { mat.emissive.set(mat.color); mat.emissiveIntensity = 0.9; }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...o.s), mat);
  mesh.position.set(...o.c); mesh.rotation.y = rad(o.turn); mesh.receiveShadow = true; mesh.castShadow = !/light/.test(o.id);
  mesh.userData.id = o.id === 'light.tube' ? 'tube' : o.id === 'landing.light' ? 'landing' : o.id;
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: '#8a9299', transparent: true, opacity: 0.4 }));
  mesh.add(edges); edges.raycast = () => {}; room.add(mesh);
  return { ...o, mesh, edges, box: new THREE.Box3().setFromObject(mesh), big: o.s.filter((n) => n > 1).length > 1 && !/floor/.test(o.id) };
});
for (let i = 0; i < 8; i += 1) {
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.015, 16), new THREE.MeshStandardMaterial({ color: '#e7d7a5', emissive: '#6b5520' }));
  b.rotation.z = Math.PI / 2; b.position.set(1.035, 1.05 + Math.floor(i / 2) * 0.1, -1.1 + (i % 2) * 0.1); room.add(b); b.userData.id = 'panel.brass'; set.find((o) => o.id === 'panel.brass').mesh.attach(b);
}
const plain = new THREE.Group(); scene.add(plain);
{ const f = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshStandardMaterial({ color: '#5d5f63', roughness: 1 })); f.rotation.x = -Math.PI / 2; f.receiveShadow = true; const g = new THREE.GridHelper(14, 14, '#888', '#4a4c50'); g.position.y = 0.002; g.raycast = f.raycast = () => {}; plain.add(f, g); }
/** What a shot, or all shots here, changed about a part of the set: how far it was moved, turned and resized. */
const LAMP_OF = { tube: 'light.tube', landing: 'landing.light' }, LAMP_AT = { 'light.tube': ['tube', [0, 2.34, -0.1]], 'landing.light': ['landing', [-0.2, 2.2, -5.1]] };
const isPart = (id) => S.room === 'lift' && !LAMP_OF[id] && set.some((o) => o.id === id), partOf = (id) => S.parts[id] ?? { d: [0, 0, 0], turn: 0, k: [1, 1, 1], scope: 'shot' };
const changePart = (id) => S.parts[id] ??= copy(partOf(id)), partAt = (id) => set.find((o) => o.id === id).c.map((v, i) => v + partOf(id).d[i]);
function poseSet() {
  if (S.room !== 'lift') return;
  for (const o of set) {
    const lamp = LAMP_AT[o.id], x = lamp ? { d: S.lights[lamp[0]]?.pos.map((v, i) => v - lamp[1][i]) ?? [0, 0, 0], turn: 0, k: [1, 1, 1] } : partOf(o.id), key = JSON.stringify([x.d, x.turn, x.k]); if (o.key === key) continue; o.key = key;
    o.mesh.position.set(...o.c.map((v, i) => v + x.d[i])); o.mesh.rotation.y = rad(o.turn + x.turn); o.mesh.scale.set(...x.k); o.mesh.updateMatrixWorld(true); o.box.setFromObject(o.mesh);
  }
}
const part = (geo, color, x, y, z, parent) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.85 })); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
const joint = (x, y, z, parent) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
function makePerson(cloth, hair) {
  const g = new THREE.Group(), body = joint(0, 0, 0, g); scene.add(g);
  const leg = (x) => { const hip = joint(x, -0.1, 0, body); part(new THREE.CapsuleGeometry(0.075, 0.24, 4, 12), cloth[0], 0, -0.17, 0, hip); const knee = joint(0, -0.36, 0, hip); part(new THREE.CapsuleGeometry(0.066, 0.24, 4, 12), cloth[0], 0, -0.15, 0, knee); part(new THREE.BoxGeometry(0.11, 0.09, 0.26), '#1d1b1a', 0, -0.335, 0.04, knee); return { hip, knee }; };
  const limb = (x) => { const a = joint(x, 0.38, 0, body); part(new THREE.CapsuleGeometry(0.05, 0.23, 4, 10), cloth[1], 0, -0.14, 0, a); const fore = joint(0, -0.3, 0, a); part(new THREE.CapsuleGeometry(0.042, 0.2, 4, 10), cloth[1], 0, -0.12, 0, fore); part(new THREE.SphereGeometry(0.045, 12, 10), '#c4967b', 0, -0.27, 0, fore); return { a, fore }; };
  const legs = [leg(-0.09), leg(0.09)];
  part(new THREE.CapsuleGeometry(0.17, 0.32, 6, 16), cloth[1], 0, 0.2, 0, body).scale.z = 0.72; part(new THREE.CapsuleGeometry(0.05, 0.06, 4, 10), '#b88a70', 0, 0.5, 0, body);
  part(new THREE.SphereGeometry(0.108, 24, 18), '#c4967b', 0, 0.66, 0, body).scale.set(0.88, 1.12, 1); part(new THREE.SphereGeometry(0.118, 24, 18), hair, 0, 0.69, -0.025, body).scale.set(0.95, 1.08, 0.95); part(new THREE.ConeGeometry(0.02, 0.05, 8), '#b88a70', 0, 0.65, 0.11, body).rotation.x = 1.3;
  return { g, body, legs, arms: [limb(-0.22), limb(0.22)] };
}
function posePerson(p, m, lift = 0, ear = 0) {
  const s = m.stance, H = Math.PI / 2; p.g.position.set(...m.pos); p.g.rotation.y = rad(m.face);
  p.body.position.y = { sit: -0.36, kneel: -0.36, crouch: -0.4, lie: -0.7 }[s] ?? 0; p.body.rotation.x = s === 'lie' ? -H : 0;
  p.legs.forEach(({ hip, knee }, i) => { hip.rotation.x = s === 'sit' ? -H : s === 'crouch' ? -2 : 0; knee.rotation.x = s === 'sit' || s === 'kneel' ? H : s === 'crouch' ? 2.2 : 0; if (m.walks) hip.rotation.x = (i ? 1 : -1) * 0.35 * Math.sin(m.walks); });
  p.arms[0].a.rotation.set(-1.5 * lift, 0, -0.12); p.arms[0].fore.rotation.x = -1.5 * ear; p.arms[1].a.rotation.z = 0.12;
}
const label = (o, id) => o.traverse((x) => { x.userData.id = id; });
const maraBody = makePerson(['#4b525a', '#59616a'], '#2f2b2b'); part(new THREE.CylinderGeometry(0.016, 0.016, 0.08, 10), '#e6c648', 0.09, 0.3, 0.14, maraBody.body); label(maraBody.g, 'mara');
const phone = new THREE.Group(); scene.add(phone);
part(new THREE.CapsuleGeometry(0.022, 0.17, 4, 10), '#c22b24', 0, 0, 0, phone); for (const y of [-0.1, 0.1]) part(new THREE.SphereGeometry(0.036, 14, 10), '#c22b24', 0.012, y, 0, phone); part(new THREE.CylinderGeometry(0.01, 0.01, 0.2, 8), '#8d1f1a', 0, -0.23, 0, phone); label(phone, 'phone');
const extras = {};
function bodyFor(id, c) {
  if (id === 'mara') return maraBody; if (id === 'phone') return { g: phone };
  if (!extras[id]) { if (c.kind === 'person') extras[id] = makePerson(['#3b4a63', '#4d6285'], '#6b5138'); else { const g = new THREE.Group(); part(new THREE.BoxGeometry(0.34, 0.34, 0.34), '#8c7a56', 0, 0, 0, g); scene.add(g); extras[id] = { g }; } label(extras[id].g, id); }
  return extras[id];
}
const hemi = new THREE.HemisphereLight('#aebed0', '#2a2622', 0.9), sunLight = new THREE.DirectionalLight('#fff', 3); scene.add(hemi, sunLight, sunLight.target);
sunLight.castShadow = true; sunLight.shadow.mapSize.set(2048, 2048); sunLight.shadow.bias = -0.0015; Object.assign(sunLight.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.5, far: 30 });
const sunBall = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), new THREE.MeshBasicMaterial({ color: '#ffd76a' })); sunBall.userData.id = 'sun'; setOnly.add(sunBall);
const MID = new THREE.Vector3(0, 1, -0.6), sunSpot = () => MID.clone().add(new THREE.Vector3(Math.sin(rad(S.sun.az)) * Math.cos(rad(S.sun.up)), Math.sin(rad(S.sun.up)), Math.cos(rad(S.sun.az)) * Math.cos(rad(S.sun.up))).multiplyScalar(4.2));
const lamps = {};
const lampFor = (id) => lamps[id] ??= (() => {
  const light = new THREE.PointLight('#fff', 1, 0, 1.6); light.castShadow = id === 'tube'; light.shadow.mapSize.set(1024, 1024); light.shadow.bias = -0.004; scene.add(light);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), new THREE.MeshBasicMaterial({ color: '#fff' })); ball.userData.id = id; setOnly.add(ball); return { light, ball };
})();
const camBody = new THREE.Group(); setOnly.add(camBody);
part(new THREE.BoxGeometry(0.16, 0.16, 0.26), '#f4f4f4', 0, 0, 0.14, camBody); part(new THREE.CylinderGeometry(0.055, 0.07, 0.1, 20), '#222', 0, 0, -0.04, camBody).rotation.x = Math.PI / 2;
for (const z of [0.07, 0.21]) part(new THREE.CylinderGeometry(0.065, 0.065, 0.05, 20), '#ddd', 0, 0.14, z, camBody).rotation.z = Math.PI / 2;
label(camBody, 'cam');
const line = (n, color, opacity) => { const l = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)), new THREE.LineBasicMaterial({ color, transparent: true, opacity })); l.frustumCulled = false; l.raycast = () => {}; setOnly.add(l); return l; };
const cone = line(8, '#ffffff', 0.55), trail = line(60, '#ffd479', 0.9), sight = line(1, '#ffd479', 0.8), sunLine = line(1, '#ffd76a', 0.7);
const aim = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffd479', depthTest: false })); aim.renderOrder = 5; aim.userData.id = 'look'; setOnly.add(aim);
const halo = new THREE.BoxHelper(maraBody.g, '#ffffff'); halo.raycast = () => {}; setOnly.add(halo);
const shotCam = new THREE.PerspectiveCamera(22.6, 16 / 9, 0.03, 60), freeCam = new THREE.PerspectiveCamera(38, 1.6, 0.05, 80);
const orbit = new OrbitControls(freeCam, $('vset')); orbit.enableDamping = false;
const VIEWS = { around: [[5.4, 4.7, 4.6], [0.1, 1, -0.5]], above: [[0, 9, -0.49], [0, 0, -0.5]], side: [[-7, 1.5, -0.2], [0, 1.2, -0.4]] };
const lookFrom = (v) => { freeCam.position.set(...VIEWS[v][0]); orbit.target.set(...VIEWS[v][1]); orbit.update(); };
lookFrom('around');

// ---- Walls ---------------------------------------------------------------------------------------------------
const ray = new THREE.Ray(), hitPoint = new THREE.Vector3(), walls = () => S.room === 'lift' ? set.filter((o) => o.solid && !S.out.includes(o.id)) : [];
function between(from, to) {
  const far = from.distanceTo(to); ray.origin.copy(from); ray.direction.copy(to).sub(from).normalize(); let best;
  for (const o of walls()) { if (o.box.containsPoint(from)) continue; const p = ray.intersectBox(o.box, hitPoint); if (!p) continue; const d = p.distanceTo(from); if (d < far && d < (best?.d ?? Infinity)) best = { o, d }; }
  return best;
}
const inside = (p) => walls().find((o) => o.box.containsPoint(p));
const chest = (m = subj()) => headOf(m).add(new THREE.Vector3(0, S.cast[m.id]?.kind === 'thing' ? 0 : -0.15, 0));
function trouble(at = t) { if (S.stage !== 'ready') return; const pos = V(camAt(at).pos), stuck = inside(pos), block = S.plan.size === 'Detail' || S.cam.view === 'pov' ? undefined : between(pos, chest(subj(at))); return stuck || block ? { o: stuck ?? block.o, stuck: Boolean(stuck) } : undefined; }

// ---- Camera --------------------------------------------------------------------------------------------------
/** A step by hand that stops at walls and slides along them. */
function walk(from, to) { if (inside(from)) return to; const at = from.clone(); for (const x of ['x', 'y', 'z']) { const next = at.clone(); next[x] = to[x]; const way = next.clone().sub(at), far = way.length(); if (far < 1e-5) continue; const wall = between(at, next.clone().addScaledVector(way.normalize(), GAP)); if (!wall) at.copy(next); } return at; }
/** Moves the whole move, or only this moment, which gets a mark if it has none. */
function place(pos, look) {
  if (rec?.step === 'review') return correct(pos, look); if (rec) { rec.help = false; rec.goal = { pos: walk(V(rec.goal.pos), pos).toArray(), look: look.toArray() }; return; } S.cam.view = undefined;
  const c = camAt(), dp = pos.clone().sub(V(c.pos)), dl = look.clone().sub(V(c.look));
  if (whole || S.cam.keys.length === 1) { for (const k of S.cam.keys) { k.pos = V(k.pos).add(dp).toArray(); k.look = V(k.look).add(dl).toArray(); } return; }
  let key = S.cam.keys.find((k) => Math.abs(k.at - t) < 0.03); if (!key) { key = { ...camAt(), at: t }; S.cam.keys.push(key); S.cam.keys.sort((a, b) => a.at - b.at); S.cam.move = 'path'; }
  key.pos = pos.toArray(); key.look = look.toArray();
}
const SIZES = [['Very close', 0.36], ['Close-up', 0.6], ['Chest up', 0.9], ['Medium', 1.35], ['Wide', 2.4], ['Very wide', 4.2]];
const tall = () => 2 * V(camAt().pos).distanceTo(headOf(subj())) * Math.tan(rad(fovOf(mmAt()) / 2));
function sizeNow() { const h = tall(), near = SIZES.reduce((a, b) => Math.abs(Math.log(b[1] / h)) < Math.abs(Math.log(a[1] / h)) ? b : a); return { name: near[0], exact: Math.abs(Math.log(near[1] / h)) < 0.17 }; }
const TALL = [0.3, 5], toScale = (h) => clamp(Math.log(h / TALL[0]) / Math.log(TALL[1] / TALL[0]), 0, 1) * 100, fromScale = (v) => TALL[0] * (TALL[1] / TALL[0]) ** (v / 100);
function setTall(h) {
  const head = headOf(subj()), q = head.clone().project(shotCam), seen = Math.abs(q.x) < 1 && Math.abs(q.y) < 1.1 && q.z < 1, c = camAt();
  if (!seen) { const d = h / (2 * Math.tan(rad(fovOf(mmAt()) / 2))), look = head.clone().add(new THREE.Vector3(0, -h * 0.17, 0)); return place(look.clone().addScaledVector(V(c.pos).sub(look).normalize(), d), look); }
  const pos = head.clone().add(V(c.pos).sub(head).multiplyScalar(h / tall())); place(pos, pos.clone().add(V(c.look).sub(V(c.pos))));
}
const polar = () => { const m = subj(), c = headOf(m), v = V(camAt().pos).sub(c); return { c, d: v.length(), up: deg(Math.asin(v.y / v.length())), az: ((deg(Math.atan2(v.x, v.z)) - m.face + 540) % 360) - 180, face: m.face }; };
const HEIGHTS = [['Low', -25], ['Eye level', -3], ['High', 32], ['Overhead', 84]];
const SIDES = [['In front', 0], ['Front left', 45], ['Left', 90], ['Back left', 135], ['Behind', 180], ['Back right', -135], ['Right', -90], ['Front right', -45]];
const nearest = (list, v, by, turns) => list.find(([, x]) => Math.abs(turns ? ((v - x + 540) % 360) - 180 : v - x) <= by)?.[0] ?? 'Custom';
function swing(az, up) { const p = polar(), a = rad(az + p.face), e = rad(up); const at = p.c.clone().add(new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(p.d)); at.y = Math.max(0.15, at.y); place(at, p.c.clone().add(new THREE.Vector3(0, -tall() * 0.15, 0))); }
/** Over a named person's shoulder or through their eyes, towards the one the camera is framed on, else the nearest other, else where they face. */
function viewSpot(kind, id) {
  const m = { ...castAt(id, 0), id }, h = headOf(m), others = there().filter(([x]) => x !== id).map(([x, c]) => ({ x, man: c.kind === 'person', p: headOf({ ...castAt(x, 0), id: x }) })).sort((a, b) => b.man - a.man || a.p.distanceTo(h) - b.p.distanceTo(h));
  const to = others.find((o) => o.x === S.cam.keep) ?? others[0], f = to ? to.p.clone().sub(h).setY(0) : new THREE.Vector3(Math.sin(rad(m.face)), 0, Math.cos(rad(m.face))); if (f.length() < 0.05) f.set(0, 0, 1); f.normalize(); const side = new THREE.Vector3(f.z, 0, -f.x);
  return { to, pos: kind === 'pov' ? h.clone().addScaledVector(f, 0.13) : h.clone().addScaledVector(f, -0.75).addScaledVector(side, -0.3).add(new THREE.Vector3(0, 0.1, 0)), look: to ? to.p : h.clone().addScaledVector(f, 2.5).add(new THREE.Vector3(0, -0.1, 0)) };
}
function setView(kind, id) { const v = viewSpot(kind, id); if (v.to) S.cam.keep = v.to.x; place(v.pos, v.look); S.cam.view = kind; S.cam.viewOf = id; }
/** Still over that shoulder? Moved away by hand, it is an ordinary camera again. */
const viewNow = () => { const { view, viewOf } = S.cam; return view && S.cast[viewOf] && !S.cast[viewOf].gone && viewSpot(view, viewOf).pos.distanceTo(V(camAt(0).pos)) < 0.3 ? { kind: view, id: viewOf } : null; };
function setSide(name) {
  swing(SIDES.find(([n]) => n === name)[1], clamp(polar().up, -30, 40));
}
const MOVES = { path: 'Custom path', still: 'Still', in: 'Push in', out: 'Pull back', left: 'Turn left', right: 'Turn right', up: 'Look up', down: 'Look down', rise: 'Rise', sink: 'Sink', around: 'Go around', follow: 'Follow', zoom: 'Quick zoom', vertigo: 'Dolly zoom', whip: 'Whip turn' };
const FAR = { little: 0.5, some: 1, lot: 1.8 }, HAS_FAR = ['in', 'out', 'left', 'right', 'up', 'down', 'rise', 'sink', 'around'];
function setMove(id, far = S.cam.far) {
  if (id === 'path') return; const c = S.cam.move === 'whip' ? S.cam.keys.at(-1) : camAt(0), a = V(c.pos), l = V(c.look), v = a.clone().sub(l), n = FAR[far], pos = a.clone(), look = l.clone(), side = new THREE.Vector3().crossVectors(UP, v).normalize(); S.cam.move = id; S.cam.far = far; S.cam.view = undefined;
  if (id === 'follow') { const m0 = V(subj(0).pos); S.cam.keys = leadCast().marks.map((m) => { const d = V(m.pos).sub(m0); return { at: m.at, pos: a.clone().add(d).toArray(), look: l.clone().add(d).toArray() }; }); if (S.cam.keys.length < 2 && !trying) toast(`${who()} stays in place, so there is nothing to follow yet.`); return; }
  if (id === 'in') pos.copy(l).addScaledVector(v, 0.7 ** n); if (id === 'out') pos.copy(l).addScaledVector(v, 1.3 ** n);
  if (id === 'left' || id === 'right') look.copy(a).sub(v.clone().applyAxisAngle(UP, rad(id === 'left' ? 18 * n : -18 * n))); if (id === 'up' || id === 'down') look.copy(a).sub(v.clone().applyAxisAngle(side, rad(id === 'up' ? -12 * n : 12 * n)));
  if (id === 'rise') pos.y += 0.45 * n; if (id === 'sink') pos.y = Math.max(0.15, pos.y - 0.45 * n); if (id === 'around') pos.copy(l).add(v.clone().applyAxisAngle(UP, rad(20 * n)));
  if (id === 'zoom' || id === 'whip') { const at = (x, more) => ({ at: x, pos: c.pos, look: c.look, ...more }), away = { look: a.clone().sub(v.clone().applyAxisAngle(UP, rad(60))).toArray() }, near = { mm: Math.round(S.cam.mm * 2.6) }; S.cam.keys = id === 'zoom' ? [at(0), at(0.38), at(0.52, near), at(1, near)] : [at(0, away), at(0.38, away), at(0.52), at(1)]; return; }
  if (id === 'vertigo') pos.copy(l).addScaledVector(v, 1.6);
  const wall = pos.equals(a) ? null : between(a, pos); if (wall) pos.copy(a).add(pos.clone().sub(a).setLength(Math.max(0, wall.d - GAP)));
  const first = { at: 0, pos: c.pos, look: c.look }; S.cam.keys = id === 'still' ? [first] : [first, { at: 1, pos: pos.toArray(), look: look.toArray(), ...(id === 'vertigo' ? { mm: Math.round(S.cam.mm * pos.distanceTo(l) / a.distanceTo(l)) } : {}) }];
}

/** The camera in words, all measured from where it is: nothing here comes from a menu. */
const toldWords = () => { const was = t; t = 0; const v = viewNow(), z = sizeNow(), p = polar().up, mm = Math.round(mmAt(0)), out = [v ? v.kind === 'ots' ? `over ${nameOf(v.id)}’s shoulder` : `through ${nameOf(v.id)}’s eyes` : '', p < -12 ? 'low angle' : p > 60 ? 'overhead' : p > 15 ? 'high angle' : 'eye level', leadCast().kind === 'thing' && tall() < 0.5 ? `detail of ${who()}` : `${SIZE_WORDS[z.name]} of ${who()}`, `${mm}mm lens`, mm <= 24 || S.cam.blur === 'f/8' ? 'deep focus' : S.cam.blur === 'f/2.8' ? 'shallow depth of field' : ''].filter(Boolean).join(', '); t = was; return `${out[0].toUpperCase()}${out.slice(1)}. ${inWords().replace(/^It/, 'The camera')}${S.cam.shake ? ' Handheld.' : ''}`; };
/** What the camera does, in words, read from its path. */
function inWords() {
  const a = camAt(0), b = camAt(1), m = V(subj(0).pos), d = V(a.pos).distanceTo(m) - V(b.pos).distanceTo(m), y = b.pos[1] - a.pos[1], moved = V(a.pos).distanceTo(V(b.pos)), w = [];
  if (S.cam.keys.length < 2) return 'It stands still.'; if (Math.abs(d) > 0.08) w.push(d > 0 ? `comes ${round(d, 1)} m closer` : `goes ${round(-d, 1)} m back`); if (Math.abs(y) > 0.08) w.push(y > 0 ? 'rises' : 'sinks');
  const ang = deg(V(a.look).sub(V(a.pos)).angleTo(V(b.look).sub(V(b.pos)))); if (ang > 3) w.push(`turns ${Math.round(ang)}°`); if (!w.length) w.push(moved > 0.05 ? 'moves a little to the side' : 'hardly moves'); return `It ${w.join(', ')}.`;
}
const angles = () => { const c = camAt(), v = V(c.look).sub(V(c.pos)); return { turn: Math.round(deg(Math.atan2(v.x, -v.z))), tilt: Math.round(deg(Math.asin(v.y / v.length()))), d: v.length() }; };
function setAngles(turn, tilt) { const c = camAt(), d = angles().d, e = rad(tilt), a = rad(turn); place(V(c.pos), V(c.pos).add(new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).multiplyScalar(d))); }
/** Seconds at which the one it keeps in view is outside the picture. */
const probe = new THREE.PerspectiveCamera();
function lostAt() { if (S.stage !== 'ready' || S.plan.size === 'Detail' || S.cam.view || rec) return; probe.fov = fovOf(mmAt()); probe.aspect = 16 / 9; probe.updateProjectionMatrix(); for (let i = 0; i <= 20; i += 1) { const c = camAt(i / 20); probe.position.set(...c.pos); probe.lookAt(...c.look); probe.updateMatrixWorld(); const q = headOf(subj(i / 20)).project(probe); if (Math.abs(q.x) > 1.02 || Math.abs(q.y) > 1.05 || q.z > 1) return i / 20; } }
function dolly(k) { const c = recCam(), m = chest(), pos = V(c.pos); if (pos.distanceTo(m) * k < 0.3) return; place(m.clone().addScaledVector(pos.sub(m), k), m.clone().add(V(c.look).sub(m).multiplyScalar(k < 1 ? k : 1))); }

// ---- Handles -------------------------------------------------------------------------------------------------
const gizmos = [[freeCam, 'vset'], [shotCam, 'vcam']].map(([cam, id]) => {
  const g = new TransformControls(cam, $(id)), h = new THREE.Object3D(), last = new THREE.Vector3(); scene.add(h, g.getHelper()); g.setSize(id === 'vset' ? 0.9 : 1);
  g.addEventListener('dragging-changed', (e) => { orbit.enabled = !e.value && !draw; if (e.value) { reaching(); remember(); last.copy(h.position); } else { share(); touched(); } dirty = true; });
  g.addEventListener('objectChange', () => { const d = h.position.clone().sub(last); last.copy(h.position); moveSelected(d, h); dirty = true; });
  return { g, h, id, helper: g.getHelper() };
});
const nearMark = (marks) => marks.reduce((a, b) => Math.abs(b.at - t) < Math.abs(a.at - t) ? b : a);
function moveSelected(d, h) {
  const c = camAt();
  if (sel === 'cam') { if (tool === 'turn') place(V(c.pos), V(c.pos).add(new THREE.Vector3(0, 0, -V(c.pos).distanceTo(V(c.look))).applyQuaternion(h.quaternion))); else place(V(c.pos).add(d), V(c.look)); }
  else if (sel === 'look') place(V(c.pos), V(c.look).add(d));
  else if (sel === 'sun') { const v = h.position.clone().sub(MID).normalize(); S.sun.az = Math.round(deg(Math.atan2(v.x, v.z))); S.sun.up = Math.round(clamp(deg(Math.asin(v.y)), 2, 88)); }
  else if (S.cast[sel]) { const m = nearMark(S.cast[sel].marks); if (tool === 'turn') m.face = deg(new THREE.Euler().setFromQuaternion(h.quaternion, 'YXZ').y); else m.pos = V(m.pos).add(d).toArray(); }
  else if (S.lights[sel]) S.lights[sel].pos = V(S.lights[sel].pos).add(d).toArray();
  else if (isPart(sel)) { const x = changePart(sel); if (tool === 'turn') x.turn = Math.round(deg(new THREE.Euler().setFromQuaternion(h.quaternion, 'YXZ').y) - set.find((o) => o.id === sel).turn); else x.d = V(x.d).add(d).toArray(); }
}
const canMove = (id) => ['cam', 'look'].includes(id) || (id === 'sun' && S.sun.on) || Boolean(S.cast[id] && !S.cast[id].gone && !S.cast[id].lost) || Boolean(S.lights[id]) || (isPart(id) && !S.out.includes(id));
const canTurn = (id) => id === 'cam' || Boolean(S.cast[id]) || (isPart(id) && !S.out.includes(id));
function aimGizmos() {
  for (const { g, h, id } of gizmos) {
    const big = !$(id).classList.contains('inset') && !$(id).hidden, on = step === 'camera' && S.stage === 'ready' && canMove(sel) && big && (id === 'vset' || main === 'cam') && !playing && !rec && !draw && !cmp && !(id === 'vcam' && ['cam', 'look', 'sun'].includes(sel));
    if (!on) { if (g.object) g.detach(); continue; }
    const turn = tool === 'turn' && canTurn(sel), cast = S.cast[sel]; g.setMode(turn ? 'rotate' : 'translate'); g.setSpace(turn && sel === 'cam' ? 'local' : 'world'); g.showX = !(turn && sel !== 'cam'); g.showZ = !turn; g.showY = turn || cast?.kind !== 'person';
    if (!g.dragging) {
      if (sel === 'cam') { h.position.copy(shotCam.position); h.quaternion.copy(shotCam.quaternion); } else if (sel === 'look') h.position.set(...camAt().look); else if (sel === 'sun') h.position.copy(sunSpot());
      else if (cast) { const m = castAt(sel); h.position.set(...m.pos); if (cast.kind === 'person' && m.stance === 'stand') h.position.y += 0.4; h.rotation.set(0, rad(m.face), 0); } else if (isPart(sel)) { h.position.set(...partAt(sel)); h.rotation.set(0, rad(set.find((o) => o.id === sel).turn + partOf(sel).turn), 0); } else h.position.set(...S.lights[sel].pos);
    }
    if (g.object !== h) g.attach(h);
  }
}

// ---- Drawing -------------------------------------------------------------------------------------------------
const MOODS = { 'As the set': [0.9, null], Studio: [2.2, null], 'Golden hour': [0.9, [60, 14]], Night: [0.35, null], Daylight: [1.5, [40, 45]], Overcast: [2.6, null] };
/** How much the lamps of the set give in each mood, for as long as they are left as built. */
const LAMPS = { 'As the set': 1, Studio: 1.5, 'Golden hour': 0.45, Night: 0.16, Daylight: 0.7, Overcast: 0.4 };
function pose() {
  room.visible = S.room === 'lift'; plain.visible = S.room !== 'lift'; poseSet();
  for (const id of ['mara', 'phone', ...Object.keys(extras)]) bodyFor(id).g.visible = false;
  const p = sample(S.cast.phone.marks, t), away = V(p.pos).distanceTo(V(HOOK)), two = now.id === 'Vun4RW-pnl-2', held = S.cast.phone.gone ? 0 : two ? clamp((t - 0.25) / 0.2, 0, 1) : clamp(away / 0.3, 0, 1), ear = two ? held && clamp((t - 0.5) / 0.25, 0, 1) : held;
  for (const [id, c] of there()) {
    const b = bodyFor(id, c), m = castAt(id); b.g.visible = true;
    if (c.kind === 'person') { const a = castAt(id, Math.max(0, t - 0.02)), moves = V(a.pos).distanceTo(V(m.pos)) > 0.002; posePerson(b, { ...m, walks: moves ? t * SEC() * 7 : 0 }, id === 'mara' ? held : 0, id === 'mara' ? ear : 0); } else { b.g.position.set(...m.pos); b.g.rotation.y = rad(m.face); b.g.scale.set(...(c.k ?? [1, 1, 1])); if (id === 'phone') b.g.position.z += 0.14 * ear * (away > 0.2 ? 1 : 0); }
  }
  const c = camAt(), shake = S.cam.shake && playing ? (S.cam.shake === 'lot' ? 0.034 : 0.012) : 0, w = t * SEC();
  shotCam.position.set(...c.pos); shotCam.fov = fovOf(mmAt()); shotCam.lookAt(c.look[0] + shake * Math.sin(w * 7.1), c.look[1] + shake * Math.sin(w * 9.7 + 1), c.look[2]); shotCam.rotateZ(rad(S.cam.lean)); shotCam.updateProjectionMatrix(); shotCam.updateMatrixWorld();
  camBody.position.copy(shotCam.position); camBody.quaternion.copy(shotCam.quaternion); aim.position.set(...c.look);
  const d = Math.min(3.2, V(c.pos).distanceTo(V(c.look))), hh = d * Math.tan(rad(shotCam.fov / 2)), ww = hh * 16 / 9, o = shotCam.position, cs = [[-ww, -hh], [ww, -hh], [ww, hh], [-ww, hh]].map(([x, y]) => new THREE.Vector3(x, y, -d).applyMatrix4(shotCam.matrixWorld));
  const ready = S.stage === 'ready'; for (const x of [camBody, aim, cone, trail, sight]) x.visible = ready;
  fill(cone, cs.flatMap((v, i) => [o, v, v, cs[(i + 1) % 4]])); fill(sight, [o, V(c.look)]);
  const pts = draw?.length ? draw.map((q) => q.clone()) : rec ? rec.path.map((k) => V(k.pos)).slice(-60) : Array.from({ length: 41 }, (_, i) => V(camAt(i / 40).pos)); fill(trail, pts.slice(1, 61).flatMap((v, i) => [pts[i], v]));
  const warm = (x) => new THREE.Color('#cfe4ff').lerp(new THREE.Color('#ff9a3d'), x / 100), f = S.mood.power / 50, [base] = MOODS[S.mood.name];
  hemi.intensity = base * (1.5 - S.mood.power / 100) * (S.room === 'lift' ? 1 : 1.5); hemi.color.set({ Night: '#4668c0', 'Golden hour': '#e0a468' }[S.mood.name] ?? '#aebed0').lerp(warm(S.mood.warm), S.mood.warm === 50 ? 0 : 0.6);
  sunLight.visible = sunBall.visible = sunLine.visible = S.sun.on; sunBall.position.copy(sunSpot()); sunLight.target.position.copy(MID); sunLight.position.copy(MID).add(sunSpot().sub(MID).multiplyScalar(3)); sunLight.intensity = 3.4 * f; sunLight.color.copy(warm(S.mood.name === 'Golden hour' ? 75 : S.mood.warm)); sunLight.shadow.radius = S.sun.edge === 'Soft' ? 5 : 0.5; fill(sunLine, [sunSpot(), MID]);
  for (const [id, l] of Object.entries(S.lights)) { const { light, ball } = lampFor(id), on = l.on && !(l.fixed && S.mood.lamps === 'off') || (l.fixed && S.mood.lamps === 'on'); light.visible = on; light.color.copy(warm(l.warm)); light.intensity = l.power * 0.14 * (l.fixed && S.mood.lamps === 'built' ? LAMPS[S.mood.name] : 1); light.position.set(...l.pos); ball.visible = true; ball.position.set(...l.pos); ball.material.color.copy(on ? warm(l.warm) : new THREE.Color('#444')); }
  for (const [id, l] of Object.entries(lamps)) if (!S.lights[id]) l.light.visible = l.ball.visible = false;
}
const fill = (l, pts) => { const a = l.geometry.attributes.position; a.array.fill(0); pts.forEach((p, i) => a.setXYZ(i, p.x, p.y, p.z)); a.needsUpdate = true; l.geometry.setDrawRange(0, pts.length); };
const hideForShot = () => { const v = viewNow(); if (v?.kind === 'pov') bodyFor(v.id, S.cast[v.id]).g.visible = false; };
function paint(id) {
  const el = $(id); if (el.hidden) return; const all = $('stage').getBoundingClientRect(), r = el.getBoundingClientRect(); if (r.width < 8) return;
  const inSet = id === 'vset', cam = inSet ? freeCam : shotCam; setOnly.visible = inSet; for (const z of gizmos) z.helper.visible = z.id === id && Boolean(z.g.object);
  const points = inSet ? [chest(), ...(S.stage === 'ready' ? [shotCam.position] : []), new THREE.Vector3(0, 1.1, 0)] : [];
  for (const o of set) {
    const out = S.out.includes(o.id); let ghost = out;
    if (inSet && o.big && !out) ghost = points.some((p) => { ray.origin.copy(freeCam.position); ray.direction.copy(p).sub(freeCam.position).normalize(); const q = ray.intersectBox(o.box, hitPoint); return q && q.distanceTo(freeCam.position) < p.distanceTo(freeCam.position); });
    if (inSet && !out && !/light/.test(o.id) && o.box.min.y > 2.3 && freeCam.position.y > o.box.max.y) ghost = true;
    if (inSet) o.ghost = ghost; o.mesh.visible = inSet || !out; o.mesh.material.opacity = ghost ? 0.05 : 1; o.mesh.material.depthWrite = !ghost; o.edges.visible = inSet && ghost; o.edges.material.color.set(out ? '#ffb347' : '#8a9299'); o.edges.material.opacity = out ? 0.9 : 0.35;
  }
  if (inSet) { const it = over && over !== 'cam' && over !== 'mood' ? over : sel, on = S.cast[it] && !S.cast[it].gone ? bodyFor(it, S.cast[it]).g : S.room === 'lift' && set.find((o) => o.id === it)?.mesh || lamps[it]?.ball || (it === 'sun' && S.sun.on ? sunBall : null); halo.visible = Boolean(on); if (on) halo.setFromObject(on); } else hideForShot();
  cam.aspect = r.width / r.height; cam.updateProjectionMatrix(); const y = all.bottom - r.bottom; renderer.setViewport(r.left - all.left, y, r.width, r.height); renderer.setScissor(r.left - all.left, y, r.width, r.height); renderer.setScissorTest(true);
  renderer.setClearColor(inSet ? '#141210' : S.room === 'lift' ? '#020202' : '#2a2d31'); renderer.clear(); renderer.render(scene, cam); if (!inSet && S.cam.view === 'pov') pose();
}
/** A still of a shot through its own camera. */
function snap(shot, at = 0, other) {
  const was = [S, t, now, rec]; now = shot; rec = null; S = other ? { ...shot.state, cam: other } : shot.state; t = at; pose(); hideForShot(); const el = $('gl'), r = el.width / el.clientWidth, w = Math.min(960, el.clientWidth), h = Math.round(w * 9 / 16); setOnly.visible = false; for (const z of gizmos) z.helper.visible = false;
  for (const o of set) { o.mesh.visible = !S.out.includes(o.id); o.mesh.material.opacity = 1; o.mesh.material.depthWrite = true; o.edges.visible = false; }
  shotCam.aspect = 16 / 9; shotCam.updateProjectionMatrix(); renderer.setViewport(0, 0, w, h); renderer.setScissor(0, 0, w, h); renderer.setScissorTest(true); renderer.setClearColor(S.room === 'lift' ? '#020202' : '#2a2d31'); renderer.clear(); renderer.render(scene, shotCam);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(el, 0, el.height - h * r, w * r, h * r, 0, 0, w, h); [S, t, now, rec] = was; pose(); return c;
}
const photograph = (shot) => { shot.thumb = shot.state.stage === 'ready' && shot.state.room ? snap(shot).toDataURL('image/jpeg', 0.75) : ''; };

// ---- Icons ---------------------------------------------------------------------------------------------------
const ICON = {
  save: '<path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14"/>', box: '<path d="M4 5h16v4H4zM5.500 9v10h13V9M10 13h4"/>',
  mv_still: '<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M10 9v6M14 9v6"/>', mv_path: '<path d="M4 19c0-9 7-3 8-8s3-6 8-6"/><circle cx="4" cy="19" r="1.500"/><circle cx="20" cy="5" r="1.500"/>',
  mv_in: '<path d="M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5M9 5.500V9H5.500M15 5.500V9h3.500M9 18.500V15H5.500M15 18.500V15h3.500"/>', mv_out: '<path d="M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4"/>',
  mv_rise: '<path d="M5 20h14M12 16V4M7.500 8.500L12 4l4.500 4.500"/>', mv_sink: '<path d="M5 4h14M12 8v12M7.500 15.500L12 20l4.500-4.500"/>', mv_around: '<circle cx="12" cy="10" r="2.500"/><path d="M6 7c-5 4-1 10 6 10 3 0 6-1 8-3M20 9v5h-5"/>',
  mv_follow: '<circle cx="18" cy="8" r="2.500"/><path d="M14.500 19c0-3 1.500-5 3.500-5s3.500 2 3.500 5M3 13h8M7.500 9.500L11 13l-3.500 3.500"/>', mv_left: '<path d="M19 18c0-6-4-9-9-9H5M9 5L5 9l4 4"/>', mv_right: '<path d="M5 18c0-6 4-9 9-9h5M15 5l4 4-4 4"/>',
  mv_up: '<path d="M18 19c-6 0-9-4-9-9V5M5 9l4-4 4 4"/>', mv_down: '<path d="M18 5c-6 0-9 4-9 9v5M5 15l4 4 4-4"/>', mv_whip: '<path d="M4 6l6 6-6 6M12 6l6 6-6 6M21 6v12"/>', mv_zoom: '<circle cx="10.500" cy="10.500" r="6"/><path d="M15 15l5 5M8 10.500h5M10.500 8v5"/>', mv_vertigo: '<rect x="3.500" y="5" width="17" height="14" rx="1"/><rect x="9" y="9.500" width="6" height="5"/><path d="M3.500 5L9 9.500M20.500 5L15 9.500M3.500 19L9 14.500M20.500 19L15 14.500"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',  tostart: '<path d="M6 5v14M19 6l-9 6 9 6z"/>', premark: '<path d="M15 7l5 5-5 5-5-5zM7 8l-4 4 4 4"/>', nextmark: '<path d="M9 7l5 5-5 5-5-5zM17 8l4 4-4 4"/>', diamond: '<path d="M12 5l7 7-7 7-7-7z"/>', smooth: '<path d="M3 15c3 0 3-7 6-7s3 7 6 7 3-7 6-7"/>',
  fromeye: '<rect x="2.500" y="9" width="11" height="9" rx="2"/><path d="M13.500 12l5-2.500v8l-5-2.500M8 2v4M6 4.500L8 6.500l2-2"/>', tag: '<path d="M4 5h9l7 7-7 7H4z"/><circle cx="8" cy="12" r="1.200"/>', openset: '<path d="M11 5H5v14h14v-6M14 4h6v6M20 4l-9 9"/>',
  fold: '<path d="M4 5v14M20 12H9M13 8l-4 4 4 4"/>',
  list: '<path d="M4 6h6M8 12h12M8 18h12M4 6v12h4M4 12h4"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>', turn: '<path d="M20 12a8 8 0 1 1-2.6-5.900"/><path d="M20 3v4.500h-4.500"/>',
  around: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>', above: '<path d="M4 4h16v16H4zM4 11h7M11 4v9M15 20v-6h5"/>', side: '<path d="M2 12h7M6 9l3 3-3 3M13 5h8v14h-8z"/>',
  find: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="3"/>',
  light: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.600 10.800c.7.6 1.100 1.300 1.100 2.200h5c0-.9.4-1.600 1.100-2.200A6 6 0 0 0 12 3z"/>', mood: '<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500v17a8.500 8.500 0 0 0 0-17z" fill="currentColor"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2.500M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300L7 7M17 17l1.700 1.700M18.700 5.300L17 7M7 17l-1.700 1.700"/>',
  swap: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1"/>', camera: '<rect x="2.500" y="7" width="13" height="11" rx="2"/><path d="M15.500 11l6-3v9l-6-3z"/>', here: '<rect x="2.500" y="9" width="12" height="10" rx="2"/><path d="M14.500 13l5-2.500v7l-5-2.500M18 2v6M15 5h6"/>',
  person: '<circle cx="12" cy="7" r="3.500"/><path d="M5 21c0-4.500 3-7 7-7s7 2.500 7 7"/>', thing: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9"/>', wall: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 9.700h18M3 14.300h18M9 5v4.700M15 9.700v4.600M9 14.300V19"/>',
  look: '<path d="M2 12s3.600-6.500 10-6.500S22 12 22 12s-3.600 6.500-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="2.800"/>', slide: '<path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  off: '<path d="M4 4l16 16M9.500 5.800A11 11 0 0 1 12 5.500c6.400 0 10 6.500 10 6.500a17 17 0 0 1-3 3.700M6 7.700A17 17 0 0 0 2 12s3.600 6.500 10 6.500c1.500 0 2.900-.4 4.100-.9"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', down: '<path d="M6 9l6 6 6-6"/>', play: '<path d="M7 4.500v15l12-7.500z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>', back1: '<path d="M18 5.500v13L9 12zM6 5.500v13"/>', on1: '<path d="M6 5.500v13l9-6.500zM18 5.500v13"/>',
  path: '<path d="M4 19c0-9 7-3 8-8s3-6 8-6"/><circle cx="4" cy="19" r="1.500"/><circle cx="20" cy="5" r="1.500"/>', grid: '<path d="M3 5h18v14H3zM9 5v14M15 5v14M3 9.700h18M3 14.300h18"/>', full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>', dots: '<circle cx="5" cy="12" r="1.300" fill="currentColor"/><circle cx="12" cy="12" r="1.300" fill="currentColor"/><circle cx="19" cy="12" r="1.300" fill="currentColor"/>',
  warn: '<path d="M12 4l9 16H3zM12 10v4.500M12 17.300v.2"/>', compare: '<path d="M3 5h8v14H3zM13 5h8v14h-8z"/>', up: '<path d="M7 11v9H4v-9zM7 11l4-7c1.500 0 2.300 1 2 2.500L12.500 10H19a1.500 1.500 0 0 1 1.500 1.800l-1.300 7A1.500 1.500 0 0 1 17.700 20H7"/>', dn: '<path d="M7 13V4H4v9zM7 13l4 7c1.500 0 2.300-1 2-2.500l-.5-3.500H19a1.500 1.500 0 0 0 1.500-1.800l-1.300-7A1.500 1.500 0 0 0 17.700 4H7"/>',
  ai: '<path d="M12 4l1.800 5.200L19 11l-5.200 1.800L12 18l-1.800-5.200L5 11l5.200-1.800zM19 16v4M17 18h4"/>', undo: '<path d="M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3"/>', redo: '<path d="M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h3"/>', sound: '<path d="M4 9.500v5h3.500L12 18V6L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>', mute: '<path d="M4 9.500v5h3.500L12 18V6L7.500 9.500zM16 10l5 5M21 10l-5 5"/>', tick: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const ib = (n, name, key, attrs, on) => `<button class="ib" ${attrs} aria-label="${esc(name)}" ${on === undefined ? '' : `aria-pressed="${on}"`}>${icon(n)}<span class="tip">${esc(name)}${key ? `<kbd>${key}</kbd>` : ''}</span></button>`;
const btn = (words, does, v = '', cls = '', more = '') => `<button class="${cls}" data-do="${does}" data-v="${esc(v)}" ${more}>${words}</button>`;
const inApp = (words, v, cls = '') => btn(words, 'fake', 'In the app, ' + v, cls);
let toastTimer; const toast = (words) => { const e = $('toast'); e.textContent = words; e.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { e.hidden = true; }, 3600); };

// ---- What state a step is in, and what is wrong ----------------------------------------------------------------
const frameNow = (end = S.tab) => S.frames[end][S.f[end]], takesSeen = () => S.takes.filter((x) => !x.archived || S.showOld), takeNow = () => takesSeen()[S.k];
const okKey = () => S.ok?.key, camState = () => S.stage === 'nocam' ? 'done' : S.stage !== 'ready' ? 'todo' : !S.ok ? 'todo' : S.relit || (S.ok.i === S.i && camKey(S.cam) !== S.ok.key) ? 'check' : 'done';
const frameState = () => !S.frameOk ? 'todo' : frameNow('start')?.key === okKey() || S.kept?.frame === okKey() || S.stage === 'nocam' ? 'done' : 'check';
const takeState = () => !S.used ? 'todo' : S.takes.find((x) => x.id === S.used)?.key === okKey() || S.kept?.take === okKey() ? 'done' : 'check';
const stepState = { plan: () => (S.plan.text ? 'done' : 'todo'), camera: camState, frame: frameState, take: takeState };
const whyNot = { frame: () => camState() === 'todo' && !S.frames.start.length ? 'Needs an approved camera first' : '', take: () => !S.frameOk && !S.takes.length ? 'Needs an approved frame first' : '' };
const lineLong = (l) => Math.max(0.6, round(l.text.split(/\s+/).length / 2.5, 1));
const demo = (x) => S.demo === x;
/** Everything that can wait, in one list. What blocks the picture itself is said in the set. */
function problems() {
  const list = [], add = (level, text, ...buttons) => { if (!S.solved?.includes(text)) list.push({ level, text, buttons: buttons.map((b) => b[1] === 'undemo' ? [b[0], 'undemo', text] : b) }); }, sec = SEC();
  const late = S.lines.filter((l) => l.on && l.at + lineLong(l) > sec + 0.05);
  if (late.length && !S.hush?.line) { const need = round(Math.max(...late.map((l) => l.at + lineLong(l))) + 0.2, 1); add('calm', `A line needs more time than the ${sec} s of this shot.`, [`Make it ${need} seconds`, 'seconds', need], ['Keep', 'hush', 'line']); }
  if (step === 'plan') { const k = S.sketches[S.sk]; if (k && k.text !== S.plan.text && !k.kept) add('calm', `Sketch ${S.sk + 1} shows an older plan.`, ['Make another', 'make', 'sketch'], ['Keep', 'keepsketch']); }
  if (['plan', 'camera'].includes(step) && S.stage === 'ready') {
    if (S.cam.planKey !== planKey(S.plan)) add('warn', 'The plan changed since this camera was set up.', ['Make a camera for the new plan', 'replan'], ['Keep this one', 'keepplan']);
    if (S.cam.followed) add('calm', `Camera ${S.i + 1} follows the new plan. The one before is still there.`, ['Compare', 'compare', 'cam:' + (S.i - 1)], ['Go back', 'version', 'cam:-1']);
  }
  if (step === 'camera' && S.stage === 'ready') {
    if (S.room === 'plain' && PLACES[now.scene] === 'Lift car') add('warn', 'This camera stands on a plain floor, not in the 3D set.', ['Place it in the set', 'inset']);
    if (S.room === 'plain' && !S.made && PLACES[now.scene] !== 'Lift car') add('calm', `The ${S.plan.where.toLowerCase()} has no 3D set yet.`, ['Make the 3D set', 'makeset'], ['Choose a place', 'pop', 'place']);
    if (S.relit) add('warn', 'The light here changed after this camera was approved.', ['Keep the camera', 'relit'], ['Look at the light', 'select', 'mood']);
    if (demo('several')) {
      add('warn', 'The 3D set has a new version since this camera was approved.', ['Keep the camera', 'undemo'], ['Check it again', 'undemo'], ['Open the 3D set', 'fake', 'In the app, this opens the 3D set of the place.']);
      add('calm', 'The scene’s settings changed: weather.', ['Keep the camera', 'undemo']); add('calm', 'The set has no “cut phone cord”, which the plan mentions.', ['Add it to the set', 'pop', 'extend'], ['Change the plan', 'step', 'plan']);
    }
  }
  if (demo('broken')) add('warn', 'The recording stopped after 2.1 s because the page was left.', ['Use it', 'undemo'], ['Throw it away', 'undemo']);
  if (step === 'frame') {
    if (frameNow('start') && okKey() && frameNow('start').key !== okKey() && S.kept?.frame !== okKey()) add('warn', `Frame ${S.f.start + 1} was made with an older camera.`, ['Make it again', 'make', 'frame'], ['Keep it', 'keepframe']);
    if (S.hasEnd && S.cam.keys.length < 2) add('warn', 'The camera and the people end where they start, so the end looks the same.', ['Go to the camera', 'step', 'camera'], ['Leave out the end', 'noend']);
    if (demo('several')) add('warn', 'The film look contradicts itself: “black and white” and “warm amber light”.', ['Open the look', 'fake', 'In the app, this opens Look.'], ['Use it anyway', 'undemo']);
  }
  if (step === 'take') { const k = takeNow(); if (k && k.key !== okKey() && S.kept?.take !== okKey()) add('warn', `${k.name} was made with an older camera.`, ['Make a new one', 'tknew'], ['Keep it', 'keeptake']); else if (S.frameOk && frameState() === 'check') add('calm', 'The frame is older than the camera.', ['Go to the frame', 'step', 'frame'], ['Keep it', 'keepframe']); }
  return list;
}
function warnings() {
  const el = $('alert'); let html = '';
  recUi();
  if (draw) html = `<span>Draw the camera’s way with one stroke. It looks at</span><select id="drawat" aria-label="It looks at">${opts([...there().map(([id, c]) => [id, c.name]), ['ahead', 'Where it goes']], drawAt)}</select>${btn('Cancel', 'drawpath')}`;
  if (el.was !== html) el.innerHTML = el.was = html; el.hidden = !html || Boolean(rec); el.classList.toggle('calm', Boolean(draw));
}
let drawAt = 'mara';

// ---- Jobs: what a model makes. Here it is only acted out. ------------------------------------------------------
const MODELS = { picture: [['Nano Banana', '$0.04', '20 s'], ['Gemini 3 Pro Image Preview', '$0.13', '40 s'], ['Flux Dev · ComfyUI', 'no cost', '1 min']], video: [['Veo', '$1.60', '2 min'], ['Kling', '$0.90', '3 min'], ['ComfyUI', 'no cost', '12 min']], set: [['Codex', 'your subscription', '4 min'], ['Ollama', 'no cost', '10 min']] };
const chosen = { picture: 0, video: 0, set: 0 }, KIND = { sketch: 'picture', frame: 'picture', edit: 'picture', take: 'video', set: 'set', camera: 'set' };
let job = null;
const makeBtn = (what, words, cls = '') => { const k = KIND[what], [m, cost, time] = MODELS[k][chosen[k]]; return `<div class="make ${cls}"><button data-do="${what === 'set' ? 'makeset' : 'make'}" data-v="${what}" ${job ? 'disabled' : ''}>${words}<small>${m}, ${cost}, about ${time}</small></button><button data-do="pop" data-v="model:${k}" aria-label="Choose the model" ${job ? 'disabled' : ''}>${icon('down')}</button></div>`; };
const jobLine = (what) => !job || job.shot !== now || job.what !== what ? '' : job.failed === 'lost' ? `<div class="job bad"><p>The connection broke while the take was sent. It may still be in the queue, so trying again could cost twice.</p><div class="chips">${btn('Look again', 'retry')}${btn('It is not there, make it', 'retry')}</div></div>` : job.failed ? `<div class="job bad"><p>${job.words ?? 'That did not work. Nothing was lost.'}</p><div class="chips">${btn('Try again', 'retry')}${btn('Close', 'canceljob')}</div></div>` : `<div class="job"><p>${job.words}</p><i></i>${btn('Cancel', 'canceljob')}</div>`;
function startJob(what, words, done, time = 2200) { job = { what, words, done, shot: now, timer: setTimeout(() => { const { shot } = job; job = null; const back = now, was = S; now = shot; S = shot.state; remember(); done(); if (back !== shot) { now = back; S = was; } touched(); }, time) }; dirty = true; }
/** A drawing made from the camera's picture: its edges. Stands in for a sketch of a model. */
function pencil() {
  const src = S.stage === 'ready' ? snap(now) : document.createElement('canvas'), w = 480, h = 270, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
  if (S.stage === 'ready') x.drawImage(src, 0, 0, w, h); else { x.fillStyle = '#888'; x.fillRect(0, 0, w, h); x.fillStyle = '#333'; x.beginPath(); x.arc(240, 95, 26, 0, 7); x.fill(); x.fillRect(205, 125, 70, 145); x.strokeStyle = '#333'; x.strokeRect(50, 30, 110, 190); x.strokeRect(330, 60, 90, 120); }
  const a = x.getImageData(0, 0, w, h), g = new Float32Array(w * h); for (let i = 0; i < g.length; i += 1) g[i] = a.data[i * 4] * 0.3 + a.data[i * 4 + 1] * 0.6 + a.data[i * 4 + 2] * 0.1;
  for (let y = 0; y < h; y += 1) for (let i = 0; i < w; i += 1) { const p = y * w + i, e = i && y ? Math.abs(g[p] - g[p - 1]) + Math.abs(g[p] - g[p - w]) : 0, v = clamp(238 - e * 9 - (90 - Math.min(90, g[p])) * 0.55, 20, 245); a.data.set([v, v, v - 4, 255], p * 4); }
  x.putImageData(a, 0, 0); return c.toDataURL('image/jpeg', 0.85);
}
const newId = (x) => x + Math.random().toString(36).slice(2, 8);
const JOBS = {
  sketch: () => startJob('sketch', `Making a ${S.sketchStyle.toLowerCase()}…`, () => { S.sketches.push({ src: S.sketchStyle === 'Sketch' || S.stage !== 'ready' ? pencil() : snap(now).toDataURL('image/jpeg', 0.85), text: S.plan.text }); S.sk = S.sketches.length - 1; }),
  frame: () => makeFrames(), edit: () => changeFrame(),
  take: () => makeTakes(),
};

// ---- What the buttons do -------------------------------------------------------------------------------------
const act = {};
let pop = null, photo = null, trying = false;
const scopeOf = (id) => id === 'mood' || id === 'sun' ? S.mood : S.lights[id] ?? S.cast[id] ?? S.parts[id];
/** Before a change that counts for other shots too: remember how it was, and ask beside the main button. */
function reaching() { const o = scopeOf(sel); if (!o || o.scope !== 'all' || reach) return; const n = sameRoom().filter((x) => x.state.ok && (!S.cast[sel] || x.scene === now.scene)).length; if (n) reach = { n, id: sel, was: JSON.stringify({ lights: S.lights, mood: S.mood, sun: S.sun, cast: S.cast, parts: S.parts }) }; }
const marksOf = (id) => id === 'cam' ? S.cam.keys : S.cast[id].marks;
const addMark = (id) => change(() => {
  const list = marksOf(id), on = list.findIndex((m) => Math.abs(m.at - t) < 0.02);
  if (on >= 0) { if (list.length > 1) list.splice(on, 1); } else { list.push({ ...copy(id === 'cam' ? camAt() : sample(list, t)), at: t }); list.sort((a, c) => a.at - c.at); }
  if (id === 'cam') { S.cam.move = S.cam.keys.length > 1 ? 'path' : 'still'; sel = 'cam'; whole = on >= 0 || S.cam.keys.length < 2; }
});
const spot = (id) => id === 'cam' ? shotCam.position.clone() : id === 'look' ? V(camAt().look) : id === 'sun' ? sunSpot() : id === 'mood' || S.moments.some((m) => m.id === id) ? MID.clone() : S.cast[id] ? V(castAt(id).pos) : S.lights[id] ? V(S.lights[id].pos) : V(isPart(id) ? partAt(id) : [0, 1, 0]);
const pick = (id) => { if (pop?.name === 'parts') pop = null; if (isPart(id)) shut.delete(id.startsWith('landing') ? 'landing' : 'car'); sel = id; whole = true; playing = false; dirty = true; };
function useVersion(i, note) { S.cams[S.i] = copy(S.cam); S.i = i; S.cam = copy(S.cams[i]); if (note) S.cam.followed = true; }
function newVersion(fn) { S.cams[S.i] = copy({ ...S.cam, followed: false }); S.cams.push(copy({ ...S.cam, followed: false })); S.i = S.cams.length - 1; S.cam = copy(S.cams[S.i]); fn?.(); }
const fromPlan = () => { const c = start(now.src ?? data.scenes[now.scene].shots[0], now.scene).cam; S.cam.sec = S.plan.sec; S.cam.mm = S.plan.mm; S.cam.keys = copy(c.keys); for (const k of S.cam.keys) delete k.mm; if (S.plan.move !== 'Custom path') { const id = Object.entries(MOVES).find(([, n]) => n === S.plan.move)?.[0]; if (id) setMove(id); S.cam.shake = S.plan.move === 'Handheld'; } const size = SIZES.find(([n]) => n === S.plan.size); pose(); if (size) { t = 0; pose(); const w = whole; whole = true; setTall(size[1]); whole = w; } S.cam.planKey = planKey(S.plan); };
const simplify = (path, n) => Array.from({ length: n }, (_, i) => { const p = path[Math.round(i / (n - 1) * (path.length - 1))]; return { at: i / (n - 1), pos: p.pos.map((v) => round(v, 3)), look: p.look.map((v) => round(v, 3)) }; });
const blank = (scene) => ({ id: newId('s'), label: 'New shot', action: '', notes: '', lens: '35mm', duration: 4, movement: 'Static', shotType: 'MS', lookTarget: '' });
function addShot(after, shot) { SHOTS.splice(SHOTS.indexOf(after) + 1, 0, shot); openShot(shot); }
const rootOf = (x) => SHOTS.find((y) => y.id === x.angleOf) ?? x, groupOf = (x) => SHOTS.filter((y) => rootOf(y) === rootOf(x)), inFilm = (x) => { const r = rootOf(x); return SHOTS.find((y) => y.id === r.use) ?? r; }, film = () => SHOTS.filter((x) => !x.angleOf).map(inFilm);
const placeKind = () => S.room === 'lift' ? 'lift car' : 'plain floor';
const setReady = (words) => { S.stage = 'ready'; now.past = []; main = 'set'; sel = 'cam'; lookFrom('around'); toast(words); };
Object.assign(act, {
  fake: (b) => toast(b.dataset.v), pop: (b) => { const v = b.dataset.v; pop = pop?.name === v ? null : { name: v, at: b.getBoundingClientRect() }; dirty = true; }, step: (b) => show(b.dataset.v), select: (b) => pick(b.dataset.id ?? b.dataset.v), hush: (b) => change(() => { S.hush = { ...S.hush, [b.dataset.v]: true }; }), undemo: (b) => change(() => { S.solved = [...(S.solved ?? []), b.dataset.v]; }),
  // In the set
  out: (b) => { change(() => { S.out.push(b.dataset.id); }); toast(`${nameOf(b.dataset.id)} is hidden in this shot.`); }, back: (b) => change(() => { S.out = S.out.filter((id) => id !== b.dataset.id); }),
  front: () => change(() => { const c = chest(), pos = V(camAt().pos), h = between(c, pos); if (h) place(c.clone().add(pos.sub(c).normalize().multiplyScalar(Math.max(0.3, h.d - GAP))), V(camAt().look)); }),
  tool: (b) => { tool = b.dataset.v; dirty = true; }, drag: (b) => { drag = b.dataset.v; dirty = true; }, scope: (b) => { whole = b.dataset.v === 'whole'; dirty = true; }, view: (b) => lookFrom(b.dataset.v),
  find: () => { const p = spot(sel), d = freeCam.position.clone().sub(orbit.target).setLength(3.2); orbit.target.copy(p); freeCam.position.copy(p).add(d); orbit.update(); }, swap: () => { main = main === 'cam' ? 'set' : 'cam'; arrange(); }, closer: (b) => change(() => dolly(Number(b.dataset.v))),
  fromview: () => { change(() => place(freeCam.position.clone(), orbit.target.clone())); toast('The camera stands where you were looking from.'); }, names: () => { names = !names; dirty = true; }, thirds: () => { thirds = !thirds; dirty = true; }, full: () => { document.body.classList.toggle('full'); arrange(); },
  drawpath: () => { draw = draw ? false : []; orbit.enabled = !draw; if (draw) { main = 'set'; sel = 'cam'; drawAt = lead(); lookFrom('above'); arrange(); } dirty = true; },
  rec: () => { main = 'cam'; sel = 'cam'; whole = true; t = 0; playing = false; pop = null; tryMove = null; const c = copy(camAt(0)); rec = { step: 'ready', now: c, goal: copy(c), path: [], film: [], past: [], fixes: [], tapes: [], from: 0, aim: true, pace: recPace, steady: 'steady', help: true }; arrange(); dirty = true; },
  recgo: () => {
    if (rec.step === 'on') return recDone(); if (rec.step === 'count') return; held.clear(); settle(); rec.help = false; rec.from = 0; rec.old = null; rec.filmAt = undefined;
    if (rec.step === 'review') { const old = rec.fixes.length ? Array.from({ length: 121 }, (_, i) => ({ at: i / 120, ...spotAt(i / 120) })) : rec.path; rec.from = rec.cut ?? 0; rec.now = spotAt(rec.from); rec.past.push(saved()); rec.old = old; rec.path = old.filter((p) => p.at < rec.from); rec.fixes = []; rec.goal = copy(rec.now); playing = false; t = rec.from; } else { rec.start = copy(rec.goal); rec.path = []; rec.film = []; }
    rec.step = 'count'; rec.left = 3; dirty = true; },
  recundo: () => { const p = rec.past.pop(); if (!p) return; held.clear(); rec.open = false; Object.assign(rec, p, { step: 'review', filmDue: 0 }); rebuild(); playing = false; t = rec.cut ?? 0; rec.cut = t; dirty = true; },
  recnew: () => { if (rec.step !== 'review') return; settle(); stash(); rec.last = rec.cur; rec.cur = undefined; act.recagain(); },
  rectape: (b) => openTape(Number(b.dataset.v)), recback: () => openTape(rec.last ?? 0),
  reckeys: () => { rec.help = !rec.help; dirty = true; }, recstrip: () => {},
  recset: (b) => { const [k, v] = b.dataset.v.split(':'); if (k === 'aim') rec.aim = v === '1'; else if (k === 'pace') recPace = rec.pace = Number(v); else { rec.steady = v; rebuild(); rec.filmDue = 0; rec.cut = undefined; t = 0; playing = true; } dirty = true; },
  recagain: () => { const c = copy(rec.start ?? rec.goal); playing = false; t = 0; Object.assign(rec, { step: 'ready', now: { pos: c.pos, look: c.look }, goal: { pos: [...c.pos], look: [...c.look] }, path: [], film: [], past: [], fixes: [], old: null, keys: null, from: 0, cut: undefined }); dirty = true; },
  recstop: (b) => { const r = rec; rec = null; held.clear(); playing = false; t = 0; main = 'set'; if (b.dataset.v && r?.keys) { change(() => { S.cam.keys = r.keys; S.cam.move = 'path'; S.cam.ease = 'both'; S.cam.view = undefined; }); t = 0; playing = true; } arrange(); dirty = true; },
  // Camera
  plansize: () => change(() => setTall(SIZES.find(([n]) => n === S.plan.size)[1])), planlens: () => change(() => { S.cam.mm = S.plan.mm; }), plansec: () => change(() => { S.cam.sec = S.plan.sec; }), planmove: () => change(() => { const id = Object.entries(MOVES).find(([, n]) => n === S.plan.move)?.[0]; if (id) setMove(id); else { S.cam.shake = true; } }),
  far: (b) => change(() => { const c = S.cam.keys[0]; setMove(S.cam.move, b.dataset.v); return c; }), ease: (b) => { tryMove = null; change(() => setEase(b.dataset.v)); }, follow: () => change(() => setMove('follow')),
  replan: () => { change(() => { newVersion(fromPlan); S.cam.followed = true; }); toast(`Camera ${S.i + 1} follows the plan. Camera ${S.i} is still there.`); }, keepplan: () => change(() => { S.cam.planKey = planKey(S.plan); }), relit: () => change(() => { S.relit = false; }), seconds: (b) => change(() => { S.cam.sec = S.plan.sec = Number(b.dataset.v); S.cam.planKey = planKey(S.plan); }),
  version: (b) => { const [kind, n] = b.dataset.v.split(':'), by = Number(n); change(() => { if (kind === 'cam' && S.cams[S.i + by]) useVersion(S.i + by); if (kind === 'sketch') S.sk = clamp(S.sk + by, 0, S.sketches.length - 1); if (kind === 'frame') S.f[S.tab] = clamp(S.f[S.tab] + by, 0, S.frames[S.tab].length - 1); if (kind === 'take') { S.k = clamp(S.k + by, 0, takesSeen().length - 1); t = 0; } }); },
  show: (b) => { const [kind, n] = b.dataset.v.split(':'); pop = null; change(() => { if (kind === 'cam') useVersion(Number(n)); if (kind === 'frame') S.f[S.tab] = Number(n); if (kind === 'take') { S.k = Number(n); t = 0; } }); },
  another: () => { change(() => newVersion()); toast(`Camera ${S.i + 1} is a copy. Change it freely; camera ${S.i} stays as it is.`); }, again: () => { pop = null; change(fromPlan); toast('The camera is set up from the plan again. Undo brings yours back.'); },
  approve: () => { if (trouble()?.stuck) return toast(`The camera is inside the ${nameOf(trouble().o.id).toLowerCase()}. Move it out first.`); if (reach) return toast('First decide which shots the change counts for.'); if (false) return; if (demo('approve')) { S.failed = 'approve'; dirty = true; return; } change(() => { S.cams[S.i] = copy(S.cam); S.ok = { i: S.i, key: camKey(S.cam) }; S.relit = false; }); show('frame'); },
  unapprove: () => { pop = null; change(() => { S.ok = null; }); toast('The camera is not approved any more.'); }, nocam: () => { pop = null; change(() => { S.stage = 'nocam'; S.ok = { i: 0, key: 'none' }; }); arrange(); },
  setup: () => startJob('camera', 'Setting up the camera from the plan…', () => setReady('The camera is set up from the plan. Now change what you like.')),
  makeset: () => { pop = null; startJob('set', `Making the 3D set of the ${S.plan.where.toLowerCase()}, then the camera…`, () => { S.room ??= S.plan.where === 'Lift car' ? 'lift' : 'plain'; S.made = true; setReady(S.room === 'lift' ? 'The set and the camera are ready.' : 'In the app, the real place stands here now. This prototype only has the lift car, so it goes on with a plain floor.'); }, 3000); dirty = true; },
  byhand: () => { change(() => { S.room = 'plain'; setReady('A plain floor, with everybody of this shot on it.'); }); arrange(); }, inset: () => { change(() => { S.room = 'lift'; S.lights = copy(SHOTS.find((x) => x.state.room === 'lift' && Object.keys(x.state.lights).length)?.state.lights ?? {}); }); toast('The same framing, now in the lift car.'); },
  make: (b) => { pop = null; JOBS[b.dataset.v](); }, canceljob: () => { clearTimeout(job?.timer); job = null; dirty = true; }, retry: () => { const w = job.what; job = null; w === 'camera' ? act.setup() : JOBS[w]?.(); },
  // People, things, lights
  add: (b) => { const v = b.dataset.v, id = newId('o'), n = Object.values(S.cast).filter((c) => c.added).length, at = { at: 0, pos: [-0.5 + n * 0.25, v === 'thing' ? 0.17 : 0.84, 0.5], face: 180, stance: 'stand' }; pop = null; if (v === 'light') return act.lamp(); change(() => { S.cast[id] = v === 'thing' ? thing('New thing', [at], { added: true, is: '' }) : person(v === 'person' ? 'New person' : v, [at], { added: true, is: v === 'person' ? '' : v }); }); pick(id); },
  lamp: () => { const id = newId('lamp'); change(() => { const n = Object.values(S.lights).filter((l) => !l.fixed).length + 1; S.lights[id] = { name: n > 1 ? `Your light ${n}` : 'Your light', pos: [-0.6, 1.9, -0.6], power: 30, warm: 55, on: true, scope: 'shot', from: now.id }; }); pick(id); },
  drop: () => { const gone = sel; for (const x of SHOTS) if (x !== now) delete x.state.lights[gone]; change(() => { delete S.lights[gone]; }); pick('cam'); }, power: (b) => { sel = b.dataset.id; reaching(); change(() => { const o = S.lights[sel] ?? S.sun; o.on = !o.on; }); },
  takeout: (b) => { const { id } = b.dataset; if (there().length < 2 && !S.cast[id].gone) return toast('Somebody has to stay in the shot.'); change(() => { S.cast[id].gone = !S.cast[id].gone; S.cast[id].lost = false; }); }, puthere: (b) => change(() => { S.cast[b.dataset.id].lost = false; }),
  reset: () => { reaching(); change(() => { if (S.cast[sel]) S.cast[sel].marks = copy(S.cast[sel].first); else { const f = start(now.src ?? blank(), now.scene); S.mood = { ...f.mood, scope: S.mood.scope }; S.sun = f.sun; } }); toast(S.cast[sel] ? `${nameOf(sel)} stands as the scene has it.` : 'The light is as the set has it.'); },
  counts: (b) => { if (isPart(sel)) changePart(sel); const o = scopeOf(sel), id = sel; if (b.dataset.v === 'all') { o.scope = 'shot'; } change(() => { o.scope = b.dataset.v; if (b.dataset.v === 'all') reaching(); }); return id; },
  reach: (b) => { const r = reach, v = b.dataset.v; reach = null; if (v === 'every') { for (const x of sameRoom()) if (x.state.ok) x.state.relit = true; share(); toast(`Changed in every shot here. ${r.n} approved ${r.n > 1 ? 'cameras ask' : 'camera asks'} for a look.`); } else if (v === 'only') { scopeOf(r.id).scope = 'shot'; toast('Changed in this shot only.'); } else Object.assign(S, JSON.parse(r.was)); touched(); },
  moment: () => { const id = newId('m'); change(() => { S.moments.push({ id, at: round(t * SEC(), 2), name: 'New moment' }); }); pick(id); }, unmoment: () => { const id = sel; change(() => { S.moments = S.moments.filter((m) => m.id !== id); }); pick('cam'); }, toend: () => change(() => { for (const m of S.moments) m.at = Math.min(m.at, SEC()); }),
  // Time
  go: (b) => { t = Number(b.dataset.v); dirty = true; }, mark: (b) => addMark(b.dataset.id), play: () => { if (rec && rec.step !== 'review') return; playing = !playing; if (playing && t >= 0.999) t = 0; if (rec) { settle(); rec.cut = playing ? undefined : t; } dirty = true; }, nudge: (b) => { playing = false; t = clamp(t + Number(b.dataset.v) / 24 / SEC(), 0, 1); dirty = true; }, mute: () => { S.mute = !S.mute; dirty = true; },
  // Sketch
  pad: () => { photo = 'pad'; pad.open(); dirty = true; }, rate: (b) => { const [k, v] = b.dataset.v.split(':'), o = { sketch: S.sketches[S.sk], frame: frameNow(), take: takeNow() }[k]; if (o) { o.rate = o.rate === Number(v) ? 0 : Number(v); dirty = true; } }, keepsketch: () => change(() => { S.sketches[S.sk].kept = true; }),
  fromsketch: () => { pop = null; if (!S.sketches.length) return toast('There is no sketch yet.'); startJob('camera', `Reading the framing of sketch ${S.sk + 1}…`, () => { if (S.stage === 'ready') newVersion(); else setReady(''); toast('In the app, this camera has the framing of the sketch.'); }); },
  compare: (b) => { pop = null; if (cmp) cmp = null; else { const all = pictures(), a = { plan: 'sketch:' + S.sk, camera: 'cam:' + S.i, frame: 'frame:' + S.f[S.tab], take: 'take:' + S.k }[step]; cmp = { a: all.some((p) => p[0] === a) ? a : all[0]?.[0], b: b.dataset.v || all.find((p) => p[0] !== a)?.[0] }; if (!cmp.b) { cmp = null; toast('There is nothing else to compare with yet.'); } } dirty = true; },
  // Frame
  tab: (b) => { S.tab = b.dataset.v; now.fr = 'change'; dirty = true; }, end: () => change(() => { S.hasEnd = true; S.tab = 'end'; }), noend: () => change(() => { S.hasEnd = false; S.tab = 'start'; }), keepframe: () => change(() => { S.kept = { ...S.kept, frame: okKey() }; }), keeptake: () => change(() => { S.kept = { ...S.kept, take: okKey() }; }),
  okframe: () => { if (S.hasEnd && !S.frames.end.length) return toast('The end has no frame yet. Make it, or remove the end.'); change(() => { S.frameOk = true; S.from = `Frame ${S.f.start + 1}`; }); show('take'); }, unokframe: () => { pop = null; change(() => { S.frameOk = false; }); }, wish: (b) => { change(() => { S.picked = S.picked.includes(b.dataset.v) ? S.picked.filter((x) => x !== b.dataset.v) : [...S.picked, b.dataset.v]; }); },
  copy: () => toast('Copied.'),
  // Take
  use: (b) => { const k = S.takes.find((x) => x.id === b.dataset.v); change(() => { S.used = k.id; }); if (b.dataset.next) { const f = film(), n = f[f.indexOf(inFilm(now)) + 1]; if (n) openShot(n); toast(`${k.name} is in the film.`); } }, archive: (b) => change(() => { const k = S.takes.find((x) => x.id === b.dataset.v); k.archived = !k.archived; S.k = clamp(S.k, 0, Math.max(0, takesSeen().length - 1)); if (S.used === k.id) S.used = null; }), deltake: (b) => change(() => { S.takes = S.takes.filter((x) => x.id !== b.dataset.v); S.k = 0; }), oldtakes: () => { S.showOld = !S.showOld; S.k = 0; dirty = true; }, line: (b) => change(() => { const l = S.lines.find((x) => x.id === b.dataset.id); l.on = !l.on; }),
  // Around the steps
  shot: (b) => openShot(SHOTS.find((x) => x.id === b.dataset.id)), near: (b) => { const f = film(), n = f[f.indexOf(inFilm(now)) + Number(b.dataset.v)]; if (n) openShot(n); }, addshot: (b) => { const after = SHOTS.find((x) => x.id === b.dataset.id) ?? now, src = blank(), last = groupOf(after).at(-1); pop = null; addShot(last, { id: src.id, label: src.label, scene: after.scene, src, state: start(src, after.scene), past: [], future: [] }); show('plan'); },
  twin: () => { pop = null; addShot(groupOf(now).at(-1), { ...now, id: newId('s'), angleOf: undefined, use: undefined, label: now.label + ', copy', state: copy(S), past: [], future: [] }); }, angle: (b) => { pop = null; const r = rootOf(now), x = { ...now, id: newId('s'), angleOf: r.id, use: undefined, label: r.label, state: copy(S), past: [], future: [] }; Object.assign(x.state, { ok: null, frames: { start: [], end: [] }, takes: [], used: null, frameOk: false }); addShot(groupOf(now).at(-1), x); pose(); if (S.stage === 'ready') ({ Closer: () => setTall(tall() * 0.6), Wider: () => setTall(tall() * 1.7), 'Other side': () => swing(-polar().az, polar().up), 'Over the shoulder': () => setView('ots', there().find(([, c]) => c.kind === 'person')[0]), 'From above': () => swing(polar().az, 60) })[b.dataset.v]?.(); touched(); show('camera'); }, usefilm: () => { rootOf(now).use = now.id; pop = null; toast('This angle is in the film now.'); dirty = true; },
  delshot: () => { pop = null; const f = film(), i = f.indexOf(inFilm(now)), gone = now.angleOf ? [now] : groupOf(now); const nextShot = now.angleOf ? rootOf(now) : f[i + 1] ?? f[i - 1]; if (rootOf(now).use === now.id) rootOf(now).use = undefined; SHOTS = SHOTS.filter((x) => !gone.includes(x)); openShot(nextShot); toast('The shot is deleted.'); },
  place: (b) => { pop = null; change(() => { S.plan.where = b.dataset.v; const lift = b.dataset.v === 'Lift car'; if (S.stage !== 'noplace' && lift === (S.room === 'lift')) return; S.room = lift ? 'lift' : null; S.stage = 'none'; }); arrange(); }, state: (b) => forceState(b.dataset.v), retrysave: () => { S.failed = null; if (demo('approve') || demo('save')) S.demo = null; dirty = true; toast('Saved.'); }, board: () => toast('In the app, this goes back to all shots.'), close: () => { pop = null; photo = null; cmp = null; dirty = true; },
});
document.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b && !b.disabled) act[b.dataset.do]?.(b); else if (pop && !e.target.closest('#pop') && !e.target.closest('input,select')) { pop = null; dirty = true; } });
function openShot(shot) {
  if (reach) return toast('First decide which shots the change counts for.'); if (rec) act.recstop({ dataset: { v: '' } });
  now = shot; S = now.state; t = 0; wipe = null; now.fr = 'change'; playing = false; whole = true; cmp = null; photo = null; pop = null; draw = false; if (!exists(sel) || S.cast[sel]?.never) sel = 'cam'; show(whyNot[step]?.() ? 'camera' : step);
  requestAnimationFrame(() => document.querySelector('#strip [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }));
}
/** The prototype's own switch: puts this shot into a state that is hard to reach by hand. */
const STATES = { noplace: 'No place chosen', noset: 'Place without a 3D set', nocamera: 'Set, but no camera yet', nocam: 'No camera needed', camfail: 'Setting up the camera failed', several: 'Several problems at once', broken: 'A recording that broke off', lost: 'Somebody without a place', save: 'Saving failed', approve: 'Approving fails', view: 'The 3D view failed', frames: 'Three frames, two takes', framefail: 'Making a frame failed', takelost: 'A take got lost while it was sent', noshots: 'A scene without shots' };
function forceState(v) {
  pop = null; clearTimeout(job?.timer); job = null; remember(); S.demo = v; S.solved = []; S.failed = null; const fail = (what, failed, words) => { job = { what, failed, words, shot: now }; };
  if (['noplace', 'noset', 'nocamera', 'noshots', 'camfail'].includes(v)) { S.stage = v === 'noplace' || v === 'noshots' ? v : 'none'; S.room = v === 'nocamera' || v === 'camfail' ? 'lift' : null; if (v === 'camfail') fail('camera', true, 'The camera could not be set up: no answer from the model.'); show('camera'); }
  if (v === 'nocam') { S.stage = 'nocam'; S.ok = { i: 0, key: 'none' }; show('camera'); }
  if (['several', 'broken', 'lost', 'approve', 'view'].includes(v)) { if (S.stage !== 'ready') { S.stage = 'ready'; S.room ??= 'plain'; } if (v === 'lost') { S.cast.tomas = person('Tomas', [{ at: 0, pos: [-0.4, 0.84, 0.9], face: 160, stance: 'stand' }], { lost: true }); } show(v === 'several' && step !== 'plan' ? step : 'camera'); }
  if (v === 'save') S.failed = 'save';
  if (['frames', 'framefail', 'takelost'].includes(v)) { S.stage = 'ready'; S.room ??= 'plain'; S.ok ??= { i: S.i, key: camKey(S.cam) }; for (let i = S.frames.start.length; i < 3; i += 1) S.frames.start.push({ src: snap(now, i * 0.4).toDataURL('image/jpeg', 0.9), words: ['From the camera', 'Harder light', 'Water on her face'][i], key: okKey(), example: true }); S.frameOk = v !== 'framefail'; if (v !== 'framefail' && S.takes.length < 2) { S.takes = []; for (const [i, words] of ['From the frame and the plan', 'She hesitates longer'].entries()) S.takes.push(newTake(words, { look: i, shift: i ? 0.5 : -0.3 })); } if (v === 'framefail') fail('frame', true, 'The frame could not be made: the model refused the words.'); if (v === 'takelost') fail('take', 'lost'); show(v === 'framefail' ? 'frame' : 'take'); }
  arrange(); dirty = true;
}

// ---- Right panel ---------------------------------------------------------------------------------------------
const opts = (list, value) => list.map((o) => { const [v, l = v] = Array.isArray(o) ? o : [o]; return `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''} ${v === 'Custom' ? 'disabled' : ''}>${esc(l)}</option>`; }).join('');
const field = (name, control, hint = '') => `<div class="f"><span>${name}</span>${control}${hint}</div>`;
const pickOne = (id, name, list, value, hint, bind = '') => field(name, `<select id="${id}" ${bind ? `data-set="${bind}"` : ''} aria-label="${name}">${opts(list, value)}</select>`, hint);
const slide = (id, name, v, a, b, words) => field(name, `<input type="range" id="${id}" aria-label="${name}" min="${a}" max="${b}" value="${v}">`, words ? `<output>${words}</output>` : '');
const toggle = (id, name, on) => field(name, `<input type="checkbox" role="switch" id="${id}" aria-label="${name}" ${on ? 'checked' : ''}>`);
const seg = (does, list, value) => `<span class="seg" role="group">${list.map(([v, l]) => `<button data-do="${does}" data-v="${v}" aria-pressed="${v === value}">${l}</button>`).join('')}</span>`;
const nums = (list) => `<div class="xyz" role="group">${list.map(([id, short, v, name, cls = '', stepBy = 0.05]) => `<label class="${cls}"><i>${short}</i><input type="number" step="${stepBy}" id="${id}" value="${v}" aria-label="${name}"></label>`).join('')}</div>`;
const exact = (pos, axes = 'xyz') => nums([...axes].map((a) => { const i = 'xyz'.indexOf(a); return [`n${i}`, a.toUpperCase(), pos[i].toFixed(2), ['Left and right, in metres', 'Height, in metres', 'Near and far, in metres'][i], a]; }));
const planned = (words, does) => `<button class="differs" data-do="${does}" title="Use what the plan says">Plan: ${words}</button>`;
const text = (bind, rows, ph = '', name = '') => `<textarea rows="${rows}" data-set="${bind}" id="t-${bind.replaceAll('.', '-')}" placeholder="${esc(ph)}" aria-label="${esc(name)}">${esc(bind.split('.').reduce((o, k) => o[k], S))}</textarea>`;
const opened = new Set(); document.addEventListener('toggle', (e) => { const k = e.target.dataset?.fold; if (k) opened[e.target.open ? 'add' : 'delete'](k); }, true);
const fold = (id, name, html, now2 = '') => `<details class="fold" data-fold="${id}" ${opened.has(id) ? 'open' : ''}><summary>${name}${now2 ? `<span>${esc(now2)}</span>` : ''}</summary><div>${html}</div></details>`;
const counts = (o) => `<div class="group"><h3>Counts for</h3>${seg('counts', [['all', 'All shots here'], ['shot', 'Only this shot']], o.scope)}</div>`;
const warmth = (v) => v < 35 ? 'Cold' : v > 65 ? 'Warm' : 'Neutral';

function sizeScale() {
  const s = sizeNow(), p = SIZES.find(([n]) => n === S.plan.size);
  return `<div class="scale"><div class="row"><span>Size</span><b>${s.exact ? s.name : `Custom, near ${s.name.toLowerCase()}`}</b></div>
    <div class="track"><input type="range" id="size" aria-label="Size of ${esc(who())} in the picture" aria-valuetext="${s.name}" min="0" max="100" step="0.5" value="${toScale(tall())}">${SIZES.map(([n, h]) => `<button class="stop ${p?.[0] === n ? 'planned' : ''}" data-size="${n}" style="left:${toScale(h)}%" aria-label="${n}${p?.[0] === n ? ', as planned' : ''}"><span class="tip">${n}${p?.[0] === n ? ', as planned' : ''}</span></button>`).join('')}</div>
    <div class="row ends"><span>Very close</span>${p && !(s.exact && s.name === p[0]) ? planned(p[0].toLowerCase(), 'plansize') : p ? '<span>As planned</span>' : `<span>Plan: ${S.plan.size.toLowerCase()}</span>`}<span>Very wide</span></div></div>`;
}
const KINDS = { person: 'person', thing: 'thing' };
function objects() {
  const inPlan = step === 'plan', cast = Object.entries(S.cast).filter(([, c]) => !c.never), many = cast.length > 6;
  const row = (id, ic, end = '', cls = '') => `<li class="${cls}" data-name="${esc(nameOf(id).toLowerCase())}"><button data-do="select" data-id="${id}" ${inPlan ? 'disabled' : ''} aria-pressed="${!inPlan && (sel === id || (id === 'cam' && sel === 'look'))}">${icon(ic)}<span>${esc(nameOf(id))}</span></button>${end}</li>`;
  const castRows = cast.map(([id, c]) => row(id, KINDS[c.kind], c.lost ? `${btn('Put here', 'puthere', '', 'back', `data-id="${id}"`)}${btn('Leave out', 'takeout', '', 'back', `data-id="${id}"`)}` : c.gone ? btn('Put back', 'takeout', '', 'back', `data-id="${id}"`) : `<button class="eye quiet" data-do="takeout" data-id="${id}" aria-label="Take ${esc(c.name)} out of this shot">${icon('minus')}<span class="tip">Take out of this shot</span></button>`, c.gone ? 'dim gone' : c.lost ? 'lost' : '')).join('');
  const lamp = (id, on) => `<button class="eye" data-do="power" data-id="${id}" aria-pressed="${on}" aria-label="${esc(nameOf(id))}: ${on ? 'on' : 'off'}">${icon(on ? 'look' : 'off')}</button>`;
  const other = !['cam', 'look', 'mood', 'sun'].includes(sel) && !S.cast[sel] && !S.lights[sel] && !S.out.includes(sel) && set.some((o) => o.id === sel);
  return `<section class="objects"><div class="row"><h3>In this shot</h3>${ib('plus', 'Add a person, a thing or a light', '', 'data-do="pop" data-v="add"')}</div>${many ? '<input type="search" id="findrow" placeholder="Find" aria-label="Find in this shot">' : ''}<ul>${inPlan ? castRows : `${row('cam', 'camera')}${castRows}${row('mood', 'mood', `<span class="is">${esc(S.mood.name)}</span>`)}${row('sun', 'sun', lamp('sun', S.sun.on), S.sun.on ? '' : 'dim')}${Object.entries(S.lights).map(([id, l]) => row(id, 'light', lamp(id, l.on), l.on ? '' : 'dim')).join('')}${S.out.map((id) => row(id, 'wall', btn('Put back', 'back', '', 'back', `data-id="${id}"`), 'dim gone')).join('')}${other ? row(sel, 'wall') : ''}`}</ul></section>`;
}
function inspector() {
  const head = (note = '', rename = false) => `<div class="row">${rename ? `<input class="h2" id="rename" value="${esc(nameOf(sel))}" aria-label="Name">` : `<h2>${esc(nameOf(sel))}</h2>`}</div>${note ? `<p class="note">${note}</p>` : ''}`;
  if (sel === 'cam' || sel === 'look') {
    const p = polar(), c = camAt(), a = angles(), mm = Math.round(mmAt()), lenses = [...new Set([24, 35, 50, 85, mm])].sort((x, y) => x - y), people = there().filter(([, x]) => x.kind === 'person'), view = S.cam.view ? { pov: 'Through their eyes', ots: 'Over the shoulder' }[S.cam.view] : nearest(SIDES, p.az, 12, true), custom = S.cam.move === 'path' && S.cam.keys.length > 1, far = HAS_FAR.includes(S.cam.move);
    return `${head(sel === 'look' ? 'Drag the yellow point and the camera turns to it.' : '')}${sizeScale()}<div class="fields">${there().length > 1 ? pickOne('keepin', 'In view', there().map(([id, x]) => [id, x.name]), lead()) : ''}${pickOne('side', 'Side', [...SIDES.map(([n]) => n), ...(leadCast().kind === 'person' ? [['Over the shoulder', `Over ${who()}’s shoulder`], ['Through their eyes', `Through ${who()}’s eyes`]] : []), 'Custom'], view)}${pickOne('height', 'Height', [...HEIGHTS.map(([n]) => n), 'Custom'], nearest(HEIGHTS, p.up, 9))}${pickOne('lens', 'Lens', [...lenses.map((x) => [x, x + ' mm']), ['other', 'Another length…']], mm, mm === S.plan.mm ? '' : planned(S.plan.mm + ' mm', 'planlens'))}${pickOne('blur', 'Background', [['f/1.4', 'Very soft, f/1.4'], ['f/2.8', 'Soft, f/2.8'], ['f/5.6', 'A little soft, f/5.6'], ['f/11', 'Sharp, f/11']], S.cam.blur, '', 'cam.blur')}</div>
      <div class="group"><h3>Movement</h3><div class="fields">${pickOne('move', 'Move', Object.entries(MOVES).filter(([k]) => k !== 'path' || S.cam.move === 'path'), S.cam.move, [MOVES[S.cam.move], 'Custom path'].includes(S.plan.move) || (S.plan.move === 'Handheld' && S.cam.shake) ? '' : planned(S.plan.move.toLowerCase(), 'planmove'))}${far ? field('How far', seg('far', [['little', 'A little'], ['some', 'Some'], ['lot', 'A lot']], S.cam.far)) : ''}${toggle('shake', 'Handheld', S.cam.shake)}</div><p class="note">${inWords()}</p></div>
      ${S.cam.keys.length > 1 ? `<div class="group"><h3>A change counts for</h3>${seg('scope', [['whole', 'The whole move'], ['now', `Only ${(t * SEC()).toFixed(1)} s`]], whole ? 'whole' : 'now')}</div>` : ''}
      ${fold('camx', 'Exact place and more', `${exact(c.pos)}${nums([['turnto', 'Turn', a.turn, 'Turn, in degrees', '', 1], ['tilt', 'Tilt', a.tilt, 'Tilt, in degrees', '', 1], ['lean', 'Lean', S.cam.lean, 'Lean, in degrees', '', 1]])}<div class="fields">${pickOne('filmcam', 'Film camera', Object.keys(FILMS), S.cam.film, '', 'cam.film')}</div>`)}`;
  }
  const c = S.cast[sel];
  if (c) {
    if (c.lost) return `${head(`${esc(c.name)} is in the plan, but has no place in this set yet.`)}<div class="chips">${btn('Put them here', 'puthere', '', '', `data-id="${sel}"`)}${btn('Leave them out', 'takeout', '', '', `data-id="${sel}"`)}</div>`;
    if (c.gone) return `${head('Not in this shot.')}${btn('Put back', 'takeout', '', '', `data-id="${sel}"`)}`;
    const list = c.marks, m = nearMark(list), face = Math.round(((m.face + 540) % 360) - 180), man = c.kind === 'person';
    return `${head('', true)}<div class="fields">${c.added ? pickOne('is', 'Represents', [['', 'Nobody from the film'], 'Mara', 'Tomas', 'Handset'], c.is) : ''}${list.length > 1 ? pickOne('mark', 'Step', list.map((x, i) => [i, `${i + 1} of ${list.length}, at ${(x.at * SEC()).toFixed(1)} s`]), list.indexOf(m)) : field('Step', '<b>Stays the whole shot</b>')}${pickOne('faces', 'Turns to', [['', 'Choose'], ['cam', 'Camera'], ...there().filter(([id]) => id !== sel).map(([id, x]) => [id, x.name]), ...(S.room === 'lift' ? [['doors', 'Doors']] : [])], '')}${slide('face', 'Faces', face, -180, 180, face + '°')}${man ? pickOne('stance', 'Posture', [['stand', 'Standing'], ['sit', 'Sitting'], ['crouch', 'Crouching'], ['kneel', 'Kneeling'], ['lie', 'Lying']], m.stance) : ''}</div>${exact(m.pos, man ? 'xz' : 'xyz')}
      <p class="note">${man ? 'Two marks in different places and they walk.' : sel === 'phone' ? 'Mara carries it once she has taken it.' : 'Two marks in different places and it moves.'}</p>${counts(c)}${fold('castx', 'More', `<div class="fields">${man ? pickOne('bodytype', 'Body', ['Person', 'Four legs'], c.body) : ''}</div><div class="chips">${btn('Reset to the scene', 'reset')}${btn('Take out of this shot', 'takeout', '', '', `data-id="${sel}"`)}</div>`)}`;
  }
  const mo = S.moments.find((x) => x.id === sel), li = S.lines.find((x) => x.id === sel);
  if (mo) return `${head('A moment the take should hit. Drag its mark in the timeline.', true)}<div class="fields">${field('At', `<input type="number" id="moat" step="0.1" value="${mo.at}" aria-label="Seconds">`)}</div>${btn('Delete the moment', 'unmoment')}`;
  if (li) return `${head()}<p>${esc(li.who)}: “${esc(li.text)}”</p><p class="note">Starts at ${li.at} s and takes about ${lineLong(li)} s. Drag it in the timeline. Its words belong to the script.</p>${inApp('Open in the script', 'this opens the line in Script.')}`;
  if (sel === 'mood') return `${head()}<div class="fields">${pickOne('moodname', 'Mood', Object.keys(MOODS), S.mood.name)}${slide('mwarm', 'Warmth', S.mood.warm, 0, 100, warmth(S.mood.warm))}${slide('mpower', 'Strength', S.mood.power, 10, 100, S.mood.power < 40 ? 'Soft' : S.mood.power > 65 ? 'Strong' : 'Medium')}${Object.values(S.lights).some((l) => l.fixed) ? pickOne('lampsall', 'Lamps here', [['built', 'As built'], ['on', 'All on'], ['off', 'All off']], S.mood.lamps) : ''}</div>${counts(S.mood)}${fold('moodx', 'What gives the light', `${text('mood.source', 2, 'The ceiling tube, and light through the door', 'What gives the light')}<p class="note">Only goes into the words for the model.</p>`)}${btn('Reset', 'reset')}`;
  if (sel === 'sun') return `${head(S.sun.on ? 'Drag it in the set, or use the fields.' : '')}<div class="fields">${toggle('on', 'On', S.sun.on)}${S.sun.on ? `${slide('sunaz', 'From', S.sun.az, -180, 180, S.sun.az + '°')}${slide('sunup', 'Height', S.sun.up, 2, 88, S.sun.up + '°')}${field('Shadows', seg('edge', [['Soft', 'Soft'], ['Hard', 'Hard']], S.sun.edge))}` : ''}</div>${counts(S.mood)}`;
  const l = S.lights[sel];
  if (l) return `${head(l.fixed ? 'Its place belongs to the location.' : '', !l.fixed)}<div class="fields">${toggle('on', 'On', l.on)}${slide('power', 'Brightness', l.power, 0, 100, l.power + '%')}${slide('warm', 'Warmth', l.warm, 0, 100, warmth(l.warm))}</div>${l.fixed ? '' : exact(l.pos)}${counts(l)}${l.fixed ? '' : btn('Remove light', 'drop')}`;
  return `${head('Part of the location, the same in every shot.')}${S.out.includes(sel) ? btn('Put it back', 'back', '', '', `data-id="${sel}"`) : btn('Take it out for this shot', 'out', '', '', `data-id="${sel}"`)}`;
}
act.edge = (b) => change(() => { S.sun.edge = b.dataset.v; });
const SCENE_PLACES = ['Lift car', 'Machine room', 'Floor 9 corridor'];
function planPanel() {
  const ready = S.stage === 'ready', s = ready && sizeNow(), p = S.plan;
  return `<label class="group"><h3>What we see</h3>${text('plan.text', 7, 'Who does what, and what matters in the picture', 'What we see')}</label>
    <div class="fields">${field('Where', btn(`${esc(p.where || 'Choose a place')}`, 'pop', 'place', 'value'))}${pickOne('psize', 'Size', [...SIZES.map(([n]) => n), 'Detail', 'Two people', 'Over the shoulder', 'Point of view'], p.size, '', 'plan.size')}${pickOne('pmm', 'Lens', [24, 35, 50, 85].map((m) => [m, m + ' mm']), p.mm, '', 'plan.mm')}${pickOne('pmove', 'Movement', [...Object.values(MOVES).filter((m) => m !== 'Custom path'), 'Handheld'], p.move, '', 'plan.move')}${field('Seconds', `<input type="number" id="psec" data-set="plan.sec" min="0.5" max="15" step="0.25" value="${p.sec}" aria-label="Seconds">`)}</div>${objects()}
    ${fold('pmore', 'More for the camera', `<div class="fields">${pickOne('plooks', 'They look', [['', 'Not set'], ['camera', 'Into the camera'], ['off', 'Past the camera'], ...(p.looks && !['camera', 'off'].includes(p.looks) ? [p.looks] : [])], p.looks, '', 'plan.looks')}${pickOne('ptravel', 'They go', ['Stays', 'Left to right', 'Right to left', 'Towards the camera', 'Away from it'], p.travel, '', 'plan.travel')}</div><label class="group"><span class="note">Look of the picture</span>${text('plan.look', 2, 'Cold, grainy, water on the lens', 'Look of the picture')}</label>`)}
    ${fold('pnotes', 'Notes', text('plan.notes', 3, '', 'Notes'), p.notes ? p.notes : 'None')}
    <div class="group"><h3>Sketch</h3><p class="note">Optional. A quick picture to agree on the idea; the camera decides the framing.</p>${seg('skstyle', [['Sketch', 'Drawn'], ['Film picture', 'Like the film']], S.sketchStyle)}${jobLine('sketch') || makeBtn('sketch', S.sketches.length ? 'Make another sketch' : 'Make a sketch')}<div class="chips">${btn('Draw it', 'pad')}${inApp('Import', 'this imports a picture as a sketch.')}</div></div>
    ${!ready ? '' : (p.size in Object.fromEntries(SIZES) && !(s.exact && s.name === p.size)) || S.cam.mm !== p.mm ? `<p class="note warn">The camera differs: it shows ${s.exact ? '' : 'about '}${s.name.toLowerCase()}, ${S.cam.mm} mm.</p>` : '<p class="note">The camera matches this plan.</p>'}`;
}
act.skstyle = (b) => change(() => { S.sketchStyle = b.dataset.v; });
const madeFrom = (take) => { const parts = take ? [S.from, ...S.lines.filter((l) => l.on).map(() => 'a line')] : S.picked; return `<button class="from" data-do="pop" data-v="from"><span>Made from</span><b>${esc(parts.join(', '))}</b>${icon('next')}</button>`; };
act.noseed = () => change(() => { S.say.seed = ''; });
function foot() {
  const fail = S.failed === 'approve' ? `<p class="note warn">The approval could not be saved. ${btn('Try again', 'retrysave', '', 'link')}</p>` : '';
  if (step === 'plan') return `${S.stage === 'nocam' ? btn('Go to the frame', 'step', 'frame', 'main') : btn('Go to the camera', 'step', 'camera', 'main')}`;
  if (step === 'camera') { if (S.stage !== 'ready') return ''; const st = camState(), here = S.ok?.i === S.i && st === 'done'; return `${reach ? `<div class="job bad"><p>This changes ${reach.n} approved ${reach.n > 1 ? 'cameras' : 'camera'} of other shots.</p><div class="chips">${btn('Every shot', 'reach', 'every')}${btn('Only this shot', 'reach', 'only')}${btn('Discard', 'reach', '')}</div></div>` : ''}${fail}${here ? btn('Go to the frame', 'step', 'frame', 'main') : btn(`Approve camera ${S.i + 1}, go to the frame`, 'approve', '', 'main')}`; }
  if (step === 'frame') return whyNot.frame() ? btn(S.stage === 'ready' ? 'Go to the camera' : 'Set up the camera', 'step', 'camera', 'main') : S.frameOk ? btn('Go to the take', 'step', 'take', 'main') : frameNow('start') ? btn(S.hasEnd ? 'Approve both frames, go to the take' : `Approve frame ${S.f.start + 1}, go to the take`, 'okframe', '', 'main') : '';
  const k = takeNow(); return whyNot.take() ? btn('Make its frame', 'step', 'frame', 'main') : k ? btn(S.used === k.id ? `${esc(k.name)} is in the film. Next shot` : `Use ${esc(k.name.toLowerCase())}, go to the next shot`, 'use', k.id, 'main', 'data-next="1"') : '';
}

// ---- On the picture: versions, problems, comparing ---------------------------------------------------------------
const pictures = () => [...S.sketches.map((x, i) => ['sketch:' + i, `Sketch ${i + 1}`, () => x.src]), ...(S.stage === 'ready' ? S.cams.map((c, i) => ['cam:' + i, `Camera ${i + 1}${S.ok?.i === i ? ', approved' : ''}`, () => snap(now, 0, i === S.i ? S.cam : c).toDataURL('image/jpeg', 0.9)]) : []), ...S.frames.start.map((f, i) => ['frame:' + i, `Frame ${i + 1}`, () => f.src]), ...takesSeen().map((k, i) => ['take:' + i, k.name, () => snap(now, t, k.cam).toDataURL('image/jpeg', 0.9)]), ...(() => { const f = film(), b = f[f.indexOf(inFilm(now)) - 1]; return b?.thumb ? [['before', `Shot before, ${noOf(b)}`, () => b.thumb]] : []; })()];
const versions = (kind, name, i, n, note, list, extra = '') => n ? `<span class="pill">${n > 1 ? ib('prev', 'The one before', '', `data-do="version" data-v="${kind}:-1" ${i ? '' : 'disabled'}`) : ''}<button data-do="${list ? 'pop' : ''}" data-v="${list ?? ''}" ${list ? '' : 'tabindex="-1"'}>${name} ${n > 1 ? `of ${n}` : ''}${note ? `<small>${note}</small>` : ''}</button>${n > 1 ? ib('next', 'The next one', '', `data-do="version" data-v="${kind}:1" ${i < n - 1 ? '' : 'disabled'}`) : ''}${extra}</span>` : '';
const rating = (kind, o) => o ? `<span class="pill rate">${ib('up', 'Good', '', `data-do="rate" data-v="${kind}:1"`, o.rate === 1)}${ib('dn', 'Not good', '', `data-do="rate" data-v="${kind}:-1"`, o.rate === -1)}</span>` : '';
function bar() {
  const list = problems(), worst = list.some((p) => p.level === 'warn'), ready = S.stage === 'ready', can = pictures().length > 1; let left = '', mid = '';
  if (step === 'plan') left = versions('sketch', `Sketch ${S.sk + 1}`, S.sk, S.sketches.length, '') + rating('sketch', S.sketches[S.sk]);
  if (step === 'camera' && ready) { left = versions('cam', `Camera ${S.i + 1}`, S.i, S.cams.length, S.ok?.i === S.i ? (camState() === 'done' ? 'Approved' : 'Changed') : S.ok ? `Camera ${S.ok.i + 1} is approved` : '', S.cams.length > 1 ? 'cams' : null, ib('plus', 'Try another camera', '', 'data-do="another"')); mid = cmp || rec ? '' : tools(); }
  if (step === 'frame' && !whyNot.frame()) left = `<span class="pill tabs">${[['start', 'How it starts'], ...(S.hasEnd ? [['end', 'How it ends']] : [])].map(([v, l]) => btn(l, 'tab', v, '', `aria-pressed="${S.tab === v}"`)).join('')}${S.hasEnd ? ib('minus', 'Remove how it ends', '', 'data-do="noend"') : btn('Set how it ends', 'end')}</span>${versions('frame', `Frame ${S.f[S.tab] + 1}`, S.f[S.tab], S.frames[S.tab].length, S.frameOk ? 'Approved' : '', 'frames')}${rating('frame', frameNow())}`;
  return `<div class="l">${left}</div><div class="m">${mid}</div><div class="r">${list.length ? `<button class="ib prob ${worst ? 'warn' : ''}" data-do="pop" data-v="problems" aria-label="${list.length} things to know">${icon('warn')}<b>${list.length}</b><span class="tip">${list.length} ${list.length > 1 ? 'things' : 'thing'} to know</span></button>` : ''}${ib('compare', 'Compare', '', `data-do="compare" ${can ? '' : 'disabled'}`, Boolean(cmp))}${step === 'take' || step === 'camera' ? ib('full', 'Full screen', '', 'data-do="full"', document.body.classList.contains('full')) : ''}${ib('dots', 'More', '', 'data-do="pop" data-v="more"')}</div>`;
}
function tools() {
  const inCam = main === 'cam', free = inCam && !(S.cast[sel] || S.lights[sel]), mv = canMove(sel), tr = canTurn(sel);
  const groups = [free ? [ib('turn', `Go around ${who()}`, '', 'data-do="drag" data-v="around"', drag === 'around'), ib('look', 'Look around', '', 'data-do="drag" data-v="look"', drag === 'look'), ib('slide', 'Slide', '', 'data-do="drag" data-v="slide"', drag === 'slide')] : [ib('move', 'Move', 'W', `data-do="tool" data-v="move" ${mv ? '' : 'disabled'}`, tool === 'move' && mv), ib('turn', 'Turn', 'E', `data-do="tool" data-v="turn" ${tr ? '' : 'disabled'}`, tool === 'turn' && tr), ib('path', 'Draw the camera’s way', '', 'data-do="drawpath"', Boolean(draw))],
    inCam ? [ib('plus', 'Closer', '', 'data-do="closer" data-v="0.88"'), ib('minus', 'Further away', '', 'data-do="closer" data-v="1.14"')] : [ib('around', 'See it from the corner', '1', 'data-do="view" data-v="around"'), ib('above', 'See it from above', '2', 'data-do="view" data-v="above"'), ib('side', 'See it from the side', '3', 'data-do="view" data-v="side"'), ib('find', `Go to ${nameOf(sel)}`, 'F', 'data-do="find"'), ib('here', 'Camera from this view', '', 'data-do="fromview"')],
    [ib('grid', 'Names and thirds', '', 'data-do="pop" data-v="view"', names || thirds), ib('swap', inCam ? 'Back to the set' : 'Enlarge the camera’s picture', 'C', 'data-do="swap"', inCam)]];
  return `<div id="tools" role="toolbar" aria-label="Tools">${groups.map((g) => `<span>${g.join('')}</span>`).join('')}</div>`;
}
/** What lies over the stage when there is no picture to show, or something to wait for. */
function cover() {
  if (step === 'camera' || (step === 'plan' && !S.sketches.length && S.stage !== 'ready')) {
    const box = (title, words, ...buttons) => `<div class="cover"><h2>${title}</h2><p>${words}</p>${buttons.join('')}</div>`;
    if (step === 'plan') return box('No picture yet', 'Make a sketch, or go on to the camera.');
    const j = jobLine('camera') || jobLine('set'); if (j) return `<div class="cover">${j}</div>`;
    if (demo('view')) return box('The 3D view could not start', 'Nothing is lost.', btn('Try again', 'retrysave2', '', 'main'));
    const byHand = btn('Set it up myself', 'byhand'), no = btn('This shot needs no camera', 'nocam', '', 'link');
    if (S.stage === 'noshots') return box('This scene has no shots yet', 'A model reads the scene and proposes them.', inApp('Plan the shots', 'this plans the shots of the scene.', 'main'));
    if (S.stage === 'nocam') return box('This shot needs no camera', 'Its frame is made from the words of the plan.', btn('Set one up after all', 'aftercam'), btn('Go to the frame', 'step', 'frame', 'main'));
    if (S.stage === 'noplace') return box('Where does this happen?', 'The camera needs a place to stand in.', btn('Choose a place', 'pop', 'place', 'main'), byHand, no);
    if (S.stage === 'none' && S.room !== 'lift') return box(`The ${esc(S.plan.where.toLowerCase())} has no 3D set yet`, 'It is made once and then used by every shot here. The camera is set up right after.', makeBtn('set', 'Make the 3D set', 'first'), byHand, no);
    if (S.stage === 'none') return box('No camera yet', `It is set up from the plan: ${S.plan.size.toLowerCase()}, ${S.plan.mm} mm, ${S.plan.move.toLowerCase()}.`, btn('Set up the camera', 'setup', '', 'main'), S.sketches.length ? btn('Start from the sketch', 'fromsketch') : '', byHand, no);
  }
  return '';
}
Object.assign(act, { aftercam: () => { change(() => { S.stage = 'none'; S.ok = null; }); arrange(); }, retrysave2: () => { S.demo = null; dirty = true; arrange(); } });
/** The picture of Plan, Frame and Take, or nothing when the 3D view itself is the picture. */
const stillNow = () => step === 'plan' ? S.sketches[S.sk]?.src : step === 'frame' ? frameNow()?.src : step === 'take' && !takeNow() ? frameNow('start')?.src : '';
function compareView() {
  const all = pictures(), side = (k) => { const p = all.find((x) => x[0] === cmp[k]) ?? all[0]; return `<figure><img src="${p[2]()}" alt="${esc(p[1])}"><figcaption><select id="cmp-${k}" aria-label="Compare">${opts(all.map((x) => [x[0], x[1]]), p[0])}</select></figcaption></figure>`; };
  return `${side('a')}${side('b')}<div class="chips">${[cmp.a, cmp.b].some((x) => x?.startsWith('take')) ? inApp('Hear the other', 'this switches the sound between the two takes.') : ''}${btn('Close', 'close', '', 'main')}</div>`;
}
// The drawing pad
const padOf = { lines: [], thin: 3 };
const pad = { open() { padOf.lines = []; padOf.trace = false; }, draw() { const c = $('padc'); if (!c) return; const x = c.getContext('2d'); x.fillStyle = '#f3f1ea'; x.fillRect(0, 0, 960, 540); if (padOf.trace && padOf.img) { x.globalAlpha = 0.3; x.drawImage(padOf.img, 0, 0, 960, 540); x.globalAlpha = 1; } x.lineCap = x.lineJoin = 'round'; x.strokeStyle = '#1b1b1b'; for (const l of padOf.lines) { x.lineWidth = l.w; x.beginPath(); l.p.forEach((q, i) => x[i ? 'lineTo' : 'moveTo'](...q)); x.stroke(); } } };
Object.assign(act, { padw: (b) => { padOf.thin = Number(b.dataset.v); dirty = true; }, padundo: () => { padOf.lines.pop(); pad.draw(); }, padclear: () => { padOf.lines = []; pad.draw(); }, padtrace: () => { padOf.trace = !padOf.trace; const src = S.sketches[S.sk]?.src ?? (S.stage === 'ready' ? snap(now).toDataURL('image/jpeg', 0.9) : ''); if (!src) return; padOf.img = new Image(); padOf.img.onload = pad.draw; padOf.img.src = src; dirty = true; }, padsave: () => { padOf.trace = false; pad.draw(); const src = $('padc').toDataURL('image/jpeg', 0.9); photo = null; change(() => { S.sketches.push({ src, text: S.plan.text }); S.sk = S.sketches.length - 1; }); } });
document.addEventListener('pointerdown', (e) => { if (e.target.id !== 'padc') return; const c = e.target, r = c.getBoundingClientRect(), at = (v) => [(v.clientX - r.left) / r.width * 960, (v.clientY - r.top) / r.height * 540], l = { w: padOf.thin, p: [at(e), at(e)] }; padOf.lines.push(l); pad.draw(); const mv = (v) => { l.p.push(at(v)); pad.draw(); }; addEventListener('pointermove', mv); addEventListener('pointerup', () => removeEventListener('pointermove', mv), { once: true }); });

// ---- Menus ---------------------------------------------------------------------------------------------------
const item = (words, does, v = '', more = '', cls = '') => `<button class="item ${cls}" data-do="${does}" data-v="${esc(v)}" ${more}>${words}</button>`;
const fakeItem = (words, v) => item(words, 'fake', 'In the app, ' + v);
const POPS = {
  title: () => { const g = groupOf(now); return `${g.length > 1 ? `<h3>Angles of this shot</h3>${g.map((x) => `<div class="line"><button class="item" data-do="shot" data-id="${x.id}" aria-pressed="${x === now}">${noOf(x)} ${esc(x.label)}</button>${inFilm(x) === x ? '<small>In the film</small>' : ''}</div>`).join('')}${inFilm(now) === now ? '' : item('Use this angle in the film', 'usefilm')}<hr>` : ''}${item('Previous shot', 'near', '-1', film()[0] === inFilm(now) ? 'disabled' : '')}${item('Next shot', 'near', '1', film().at(-1) === inFilm(now) ? 'disabled' : '')}${item('All shots…', 'pop', 'shots')}<hr>${item('Settings of the scene', 'pop', 'scene', '', 'phone')}${item('Rename', 'renameshot')}${item('Add a shot after this', 'addshot', '', `data-id="${now.id}"`)}<details class="sub"><summary class="item">Add another angle</summary>${['Closer', 'Wider', 'Other side', 'Over the shoulder', 'From above'].map((x) => item(x, 'angle', x)).join('')}</details>${item('Duplicate', 'twin')}<hr>${item('Delete this shot…', 'pop', 'delete')}`; },
  delete: () => `<p>Delete shot ${noOf(now)}, “${esc(now.label)}”, with its cameras, frames and takes?</p><div class="chips">${btn('Delete', 'delshot', '', 'main')}${btn('Cancel', 'close')}</div>`,
  shots: () => `<input type="search" id="findshot" placeholder="Find a shot" aria-label="Find a shot"><div class="list">${film().map((x) => `<button class="item pic" data-do="shot" data-id="${x.id}" data-name="${esc((noOf(x) + ' ' + x.label).toLowerCase())}" aria-pressed="${x === inFilm(now)}"><i style="${x.thumb ? `background-image:url(${x.thumb})` : ''}"></i>${noOf(x)} ${esc(x.label)}</button>`).join('')}</div>`,
  add: () => `<h3>From the film</h3>${Object.values(S.cast).some((c) => c.name === 'Tomas') ? '' : item('Tomas', 'add', 'Tomas')}${Object.values(S.cast).filter((c) => c.gone && !c.never).map((c) => `<p class="note">${esc(c.name)} is taken out. Put them back in the list.</p>`).join('')}${step === 'plan' ? fakeItem('Another person or thing…', 'this opens the cast and things of the film.') : ''}<h3>Only for this shot</h3>${item('A person', 'add', 'person')}${item('A thing', 'add', 'thing')}${step === 'plan' ? '' : item('A light', 'add', 'light')}`,
  place: () => `<input type="search" id="findplace" placeholder="Find a place" aria-label="Find a place">${SCENE_PLACES.map((p) => item(`${p}<small>${p === 'Lift car' ? '3D set' : 'No 3D set yet'}</small>`, 'place', p, `data-name="${p.toLowerCase()}" aria-pressed="${S.plan.where === p}"`)).join('')}<hr>${fakeItem('New place…', 'this adds a place to the film.')}`,
  view: () => `${item('Names', 'names', '', `aria-pressed="${names}"`)}${item('Thirds', 'thirds', '', `aria-pressed="${thirds}"`)}`,
  problems: () => problems().map((p) => `<div class="problem ${p.level}"><p>${esc(p.text)}</p><div class="chips">${p.buttons.map(([w, d, v = '']) => btn(esc(w), d, v)).join('')}</div></div>`).join('') || '<p class="note">Nothing to look at.</p>',
  cams: () => S.cams.map((c, i) => item(`Camera ${i + 1}${S.ok?.i === i ? '<small>Approved</small>' : ''}`, 'show', 'cam:' + i, `aria-pressed="${i === S.i}"`)).join(''),
  more: () => ({
    plan: () => `${S.sketches.length ? `${item('Start a camera from this sketch', 'fromsketch')}${fakeItem('How it was made', 'this shows model, words and time.')}<hr>` : ''}${item(S.stage === 'nocam' ? 'Set a camera up after all' : 'This shot needs no camera', S.stage === 'nocam' ? 'aftercam' : 'nocam')}`,
    camera: () => S.stage !== 'ready' ? item('This shot needs no camera', 'nocam') : `${item('Start again from the plan', 'again')}${item('Start from the sketch', 'fromsketch', '', S.sketches.length ? '' : 'disabled')}<hr>${fakeItem('Open the 3D set', 'this opens the 3D set itself, to change walls and things for every shot.')}${item('Add something to the set…', 'pop', 'extend')}${S.ok ? `<hr>${fakeItem('Take its pictures again', 'this draws the approved pictures again.')}${item('Take back the approval', 'unapprove')}` : ''}<hr>${item('This shot needs no camera', 'nocam')}`,
    frame: () => `${fakeItem('Import a frame', 'this imports a picture as a frame.')}${frameNow() ? `${fakeItem('Download', 'this downloads the frame.')}${item('What the model got', 'pop', 'sent')}${fakeItem('How it was made', 'this shows model, words, time and cost.')}${fakeItem('Report for support', 'this copies a report.')}${S.frameOk ? `<hr>${item('Take back the approval', 'unokframe')}` : ''}` : ''}`,
    take: () => `${fakeItem('Import a take', 'this imports a clip.')}${item('Animate with code…', 'pop', 'code')}${takeNow() ? `<hr>${fakeItem('Put it in the cut', 'this puts the take into Edit.')}${fakeItem('Download', 'this downloads the clip.')}${item(takeNow().archived ? 'Restore' : 'Archive', 'archive', takeNow().id)}${item('What the model got', 'pop', 'sent')}${fakeItem('How it was made', 'this shows model, words, time and cost.')}${fakeItem('Report for support', 'this copies a report.')}` : ''}`,
  })[step](),
  sent: () => { const words = [S.plan.text, S.wish.again, `${S.plan.size}, ${Math.round(S.cam.mm)} mm, background ${S.cam.blur}. ${S.stage === 'ready' ? inWords() : ''}`, S.mood.source, ...(step === 'take' ? S.lines.filter((l) => l.on).map((l) => `At ${l.at} s, ${l.who}: “${l.text}”`) : []), step === 'take' ? '' : S.wish.without && `Leave out: ${S.wish.without}`].filter(Boolean); return `<div class="row"><h3>What the model gets</h3>${btn('Copy all', 'copy')}</div><div class="words">${words.map((w) => `<p>${esc(w)}</p>`).join('')}</div>`; },
  extend: () => `<h3>Add to the lift car</h3><p class="note">What was there stays as it is. Every shot here gets the new thing.</p><textarea rows="2" aria-label="What is missing" placeholder="A cut phone cord below the hook"></textarea>${inApp('Add it', 'a model adds it to the set and checks the cameras.', 'main')}`,
  code: () => `<h3>Animate with code</h3><p class="note">For titles, screens and graphics, without a video model.</p><textarea rows="2" aria-label="What should move" placeholder="The floor indicator climbs from 7 to 9"></textarea><div class="fields">${field('Speed', '<input type="range" aria-label="Speed">')}${field('Colour', '<input type="color" value="#ffb347" aria-label="Colour">')}</div><div class="chips">${inApp('Preview', 'this plays the animation.')}${inApp('Render as a take', 'this renders the animation as a take.', 'main')}${btn('Make a take with a model instead', 'close', '', 'link')}</div>`,
  ai: () => `<h3>Ask AI about this shot</h3><textarea rows="3" id="askai" aria-label="Ask AI" placeholder="Make this feel more trapped"></textarea><div class="chips">${['More tension', 'Simpler', 'Other angle'].map((x) => inApp(x, 'this fills in the question.')).join('')}</div>${inApp('Ask', 'the answer comes as a proposal you can take or leave.', 'main')}`,
  scene: () => { const sc = SCENES[now.scene], f = (k, name, rows) => `<label class="group"><span class="note">${name}</span><textarea rows="${rows}" data-scene="${k}" aria-label="${name}">${esc(sc[k])}</textarea></label>`; return `<div class="row"><h2>${now.scene + 1}. ${esc(sc.title)}</h2></div><p class="note">${esc(data.scenes[now.scene].title)}. Counts for every shot of this scene.</p><div class="chips">${inApp('Edit in the script', 'this opens the scene in Script.')}${inApp('Open the place', 'this opens the place.')}</div>${f('starts', 'Starts with', 2)}${now.scene ? item('Use the end of the scene before', 'sceneprev', '', '', 'link') : ''}${f('ends', 'Ends with', 2)}<div class="fields">${field('Weather', `<input type="text" data-scene="weather" value="${esc(sc.weather)}" placeholder="Not set" aria-label="Weather">`)}${field('Length', `<input type="number" data-scene="length" value="${sc.length}" aria-label="Seconds the scene should take">`, '<output>seconds</output>')}</div><div class="group"><span class="note">Lamps</span><div class="chips wrap">${sc.lamps.map((l) => `<span class="chip">${esc(l)}<button data-do="scenelamp" data-v="${esc(l)}" aria-label="Remove ${esc(l)}">${icon('minus')}</button></span>`).join('')}${btn('Add a lamp', 'scenelamp', '')}</div><p class="note">The same lamps are in the list of every shot here.</p></div>${f('look', 'Changes to the look, only here', 2)}${f('notes', 'Notes', 2)}<details class="sub"><summary class="item">Versions of the scene</summary>${item('Version 1', 'close', '', 'aria-pressed="true"')}${fakeItem('New version', 'this makes a second version of the scene.')}</details>`; },
  states: () => `<h3>Put this shot into a state</h3>${Object.entries(STATES).map(([k, v]) => item(v, 'state', k)).join('')}`,
};
Object.assign(act, { sceneprev: () => { SCENES[now.scene].starts = SCENES[now.scene - 1].ends || 'As the scene before ends'; dirty = true; }, scenelamp: (b) => { const l = SCENES[now.scene].lamps; if (b.dataset.v) SCENES[now.scene].lamps = l.filter((x) => x !== b.dataset.v); else l.push(`Lamp ${l.length + 1}`); dirty = true; }, renameshot: () => { pop = null; ui(); $('shotname').focus(); $('shotname').select(); }, renametake: (b) => { const k = S.takes.find((x) => x.id === b.dataset.v), n = prompt('Name of this take', k.name); if (n) change(() => { k.name = n; }); }, model: (b) => { const [k, i] = b.dataset.v.split(':'); chosen[k] = Number(i); pop = null; dirty = true; } });
function popup() {
  const el = $('pop'); if (!pop) { el.hidden = true; el.was = ''; return; }
  const [name, arg] = pop.name.split(':'), html = name === 'model' ? `<h3>Model</h3>${MODELS[arg].map(([m, c, w], i) => item(`${m}<small>${c}, about ${w}</small>`, 'model', `${arg}:${i}`, `aria-pressed="${chosen[arg] === i}"`)).join('')}<p class="note">Costs and times are examples in this prototype.</p>` : POPS[name](arg), fresh = el.hidden || el.name !== pop.name;
  if (el.was !== html) { const y = el.scrollTop; el.innerHTML = el.was = html; el.scrollTop = fresh ? 0 : y; } el.hidden = false; el.name = pop.name; el.classList.toggle('wide', ['scene', 'from', 'sent',  'code', 'problems', 'takes', 'extend', 'ai', 'top', 'tryother', 'toplan', 'told'].includes(name));
  if (innerWidth < 700) { el.style.cssText = ''; } else { const r = el.getBoundingClientRect(), a = pop.at; el.style.left = clamp(a.left + r.width > innerWidth - 12 ? a.right - r.width : a.left, 12, innerWidth - r.width - 12) + 'px'; if (['top', 'toplan', 'told'].includes(name) && innerWidth > 820) el.style.left = Math.max(12, $('panel').getBoundingClientRect().left - r.width - 12) + 'px'; const below = a.bottom + 6 + r.height < innerHeight - 8; el.style.top = (below ? a.bottom + 6 : Math.max(Math.min(88, innerHeight - r.height - 8), Math.min(a.top - r.height - 6, innerHeight - r.height - 8))) + 'px'; }
  if (fresh) el.querySelector('input[type=search],#askai')?.focus();
}

// ---- Timeline ------------------------------------------------------------------------------------------------
let spanHeld = 0; const span = () => spanHeld || Math.max(SEC(), S.plan.sec, ...S.moments.map((m) => m.at), ...S.lines.filter((l) => l.on).map((l) => l.at + lineLong(l))) * 1.08;
const X = (s) => s / span() * 100;
function timeline() {
  const sec = SEC(), sp = span(), ticks = [], every = sp > 12 ? 2 : sp > 6 ? 1 : 0.5; for (let s = 0; s <= sp - every * 0.3; s += every) ticks.push(s);
  const take = step === 'take', lane = (id, html) => `<div class="lane" data-lane="${id}">${html}<span class="after" style="left:${X(sec)}%"></span><span class="head"></span></div>`;
  let html = `<span class="plays">${ib(playing ? 'pause' : 'play', playing ? 'Pause' : 'Play', 'Space', 'data-do="play"')}${take ? `${ib('back1', 'One frame back', '', 'data-do="nudge" data-v="-1"')}${ib('on1', 'One frame on', '', 'data-do="nudge" data-v="1"')}${ib(S.mute ? 'mute' : 'sound', S.mute ? 'Sound on' : 'Sound off', '', 'data-do="mute"')}` : ''}</span><div class="lane ruler" data-lane="">${ticks.map((s) => `<i class="tick" style="left:${clamp(X(s), 0.8, 99)}%">${s}</i>`).join('')}${sec !== S.plan.sec ? `<button class="planend" data-do="plansec" style="left:${X(S.plan.sec)}%" aria-label="The plan says ${S.plan.sec} s. Use it"></button>` : ''}<span class="after" style="left:${X(sec)}%"></span>${take ? '' : `<button class="endmark" data-end="1" style="left:${X(sec)}%" aria-label="End, at ${sec} s. Drag to make the shot longer or shorter"></button>`}<span class="head"></span></div><span id="clock"></span>`;
  if (!take) html += ['cam', ...there().map(([id]) => id)].map((id) => { const marks = marksOf(id), on = marks.some((m) => Math.abs(m.at - t) < 0.02), mine = id === 'cam' && !whole; return `<button class="name" data-do="select" data-id="${id}" aria-pressed="${sel === id || (id === 'cam' && ofCamera())}">${esc(nameOf(id))}</button>${lane(id, `${marks.map((m, i) => `<button class="mark ${Math.abs(m.at - t) < 0.02 ? `on${mine ? ' sel' : ''}` : ''}" data-mark="${i}" style="left:${X(m.at * sec)}%" aria-label="${esc(nameOf(id))}, mark at ${(m.at * sec).toFixed(1)} s"></button>`).join('')}`)}<span class="ends2"><button class="add" data-do="mark" data-id="${id}" ${on && marks.length < 2 ? 'disabled' : ''}>${on ? 'Remove' : 'Add'}<span class="long"> mark</span></button>${id === 'cam' ? `<button class="recb" data-do="rec" aria-label="Record a move">${'<i></i>'}<span class="tip">Record a move</span></button>` : ''}</span>`; }).join('');
  if (take) html += `<button class="name" data-do="select" data-id="${S.moments[0]?.id ?? 'cam'}" aria-pressed="${S.moments.some((m) => m.id === sel)}">Moments</button>${lane('moments', S.moments.map((m) => `<button class="moment ${m.at > sec ? 'bad' : ''} ${m.id === sel ? 'on' : ''}" data-mo="${m.id}" style="left:${X(m.at)}%;max-width:${100 - X(m.at)}%">${esc(m.name)}</button>`).join(''))}<span class="ends2">${S.moments.some((m) => m.at > sec) ? btn('Move to the end', 'toend', '', 'add bad') : btn('Add<span class="long"> moment</span>', 'moment', '', 'add')}</span>`;
  if (S.lines.length) html += `<span class="name">${take ? 'In this take' : 'Lines'}</span>${lane('lines', S.lines.map((l) => `<button class="speech ${l.on ? '' : 'no'} ${l.id === sel ? 'on' : ''} ${l.on && l.at + lineLong(l) > sec + 0.05 ? 'bad' : ''}" data-line="${l.id}" style="left:${X(l.at)}%;width:${X(lineLong(l))}%" title="${esc(l.text)}">${esc(l.text)}</button>`).join(''))}<span class="ends2">${take ? btn(S.lines[0].on ? 'Leave out' : 'Put in', 'line', '', 'add', `data-id="${S.lines.find((l) => l.id === sel)?.id ?? S.lines[0].id}"`) : ''}</span>`;
  if (!take && !S.lines.length && step !== 'camera') html += `<button class="name addrow" data-do="pop" data-v="add">Add…</button>`;
  if (step === 'camera') html = camTime(ticks, sec, lane);
  $('time').innerHTML = html; clock();
}
const clock = () => { document.querySelectorAll('#time .head').forEach((h) => { h.style.left = X(t * SEC()) + '%'; }); if ($('clock')) $('clock').textContent = `${(t * SEC()).toFixed(1)} of ${SEC()} s`; };
// ---- Drawing the controls ------------------------------------------------------------------------------------
let sliding = false;
function padView() {
  const pv = photo === 'pad' ? `<canvas id="padc" width="960" height="540"></canvas><div class="chips"><span class="seg">${[[3, 'Thin'], [9, 'Thick']].map(([w, l]) => btn(l, 'padw', w, '', `aria-pressed="${padOf.thin === w}"`)).join('')}</span>${btn('Undo', 'padundo')}${btn('Clear', 'padclear')}${btn(S.sketches.length ? 'Trace the old sketch' : 'Trace the camera', 'padtrace', '', '', `aria-pressed="${Boolean(padOf.trace)}"`)}${btn('Cancel', 'close')}${btn('Save', 'padsave', '', 'main')}</div>` : ''; if ($('pad').was !== pv) { putHtml('pad', pv); pad.draw(); } $('pad').hidden = photo !== 'pad';
}
const putHtml = (id, html) => { const e = $(id); if (e.was !== html) e.innerHTML = e.was = html; };
function ui() {
  if (!whole && (!['cam', 'look'].includes(sel) || !S.cam.keys.some((k) => Math.abs(k.at - t) < 0.02))) whole = true;
  if (sliding) return; if (cmp && !pictures().length) cmp = null; if (pop?.name === 'problems' && !problems().length) pop = null; document.body.dataset.step = step; document.body.classList.toggle('ready', S.stage === 'ready'); document.body.classList.toggle('recording', Boolean(rec));
  document.querySelectorAll('#steps [data-step]').forEach((b) => { const k = b.dataset.step, st = stepState[k](), why = whyNot[k]?.(); b.setAttribute('aria-pressed', k === step); b.className = st + (why ? ' later' : ''); b.title = why || { done: 'Done', check: 'Needs a look', todo: '' }[st]; b.innerHTML = `${k[0].toUpperCase() + k.slice(1)}${st === 'done' ? icon('tick') : st === 'check' ? '<i></i>' : ''}`; });
  $('scenename').textContent = `${now.scene + 1}. ${SCENES[now.scene].title}`; $('shotno').textContent = noOf(now); if (document.activeElement !== $('shotname')) $('shotname').value = now.label; $('undo').disabled = !now.past.length; $('redo').disabled = !now.future.length;
  putHtml('fail', S.failed === 'save' ? `<span>Your last change is not saved. Somebody else changed this shot meanwhile.</span>${btn('Try again', 'retrysave')}${btn('Keep mine', 'retrysave')}${btn('Use the saved version', 'retrysave')}` : ''); $('fail').hidden = S.failed !== 'save';
  planUi(); camUi(); frameUi(); takeUi(); if (step !== 'camera') { $('panel').innerHTML = ''; $('panel').was = ''; putHtml('bar', ''); for (const id of ['cover', 'pic', 'time', 'lines', 'alert', 'caption']) $(id).hidden = true; const cv = cmp ? compareView() : ''; putHtml('compare', cv); $('compare').hidden = !cmp; padView(); popup(); return; }
  const heldBtn = $('panel').contains(document.activeElement) && document.activeElement.dataset?.do ? `[data-do="${document.activeElement.dataset.do}"][data-v="${CSS.escape(document.activeElement.dataset.v ?? '')}"]` : '', held = document.activeElement?.id, caret = document.activeElement?.selectionStart, y = $('panel').querySelector('.scroll')?.scrollTop ?? 0, scenic = $('panel').was === step + now.id;
  const main2 = step === 'plan' ? planPanel() : S.stage === 'ready' ? camPanel() : `<div class="group"><h3>The plan</h3><p>${esc(S.plan.text)}</p><p class="note">${esc(S.plan.size)}, ${S.plan.mm} mm, ${esc(S.plan.move.toLowerCase())}, ${S.plan.sec} s</p>${btn('Change the plan', 'step', 'plan')}</div>`, f = step === 'camera' ? '' : foot();
  $('panel').innerHTML = `<div class="scroll">${main2}</div>${f ? `<div class="stick">${f}</div>` : ''}`; $('panel').was = step + now.id; $('panel').querySelector('.scroll').scrollTop = scenic ? y : 0;
  if (held && $('panel').querySelector('#' + CSS.escape(held))) { $(held).focus({ preventScroll: true }); try { $(held).setSelectionRange(caret, caret); } catch { /* not a text field */ } }
  if (heldBtn) $('panel').querySelector(heldBtn)?.focus({ preventScroll: true });
  putHtml('bar', step === 'camera' ? '' : bar()); const still = stillNow(), c = cover(); $('pic').hidden = !still || Boolean(cmp) || photo === 'pad'; if (still && $('pic').src !== still) $('pic').src = still; putHtml('cover', c); $('cover').hidden = !c || Boolean(cmp) || photo === 'pad';
  $('caption').textContent = cmp || photo ? '' : step === 'frame' && frameNow()?.example ? 'Example. The 3D picture stands in for the frame.' : step === 'take' && takeNow() ? 'Example. The 3D picture stands in for the take.' : step === 'frame' && !still && S.stage === 'ready' ? 'The camera’s picture. The frame is made from it.' : step === 'plan' && !still && S.stage === 'ready' ? 'What the camera shows now' : ''; $('caption').hidden = !$('caption').textContent;
  const cv = cmp ? compareView() : ''; putHtml('compare', cv); $('compare').hidden = !cmp;
  padView();
  $('time').hidden = !(step === 'camera' && S.stage === 'ready') && !(step === 'take' && takeNow()) ; if (!$('time').hidden) timeline();
  putHtml('lines', step === 'plan' && S.lines.length ? `<span>From the script</span>${S.lines.map((l) => `<p><b>${esc(l.who)}</b> “${esc(l.text)}”</p>`).join('')}` : ''); $('lines').hidden = !$('lines').was; popup();
  if (ui.laid !== `${step}${S.stage}${$('time').hidden}${$('time').childElementCount}${$('lines').hidden}`) { ui.laid = `${step}${S.stage}${$('time').hidden}${$('time').childElementCount}${$('lines').hidden}`; arrange(); }
}
const live = {
  face: (v) => { nearMark(S.cast[sel].marks).face = v; }, power: (v) => { S.lights[sel].power = v; }, warm: (v) => { S.lights[sel].warm = v; }, size: (v) => setTall(fromScale(v)),
  lensr: (v) => lensSet(mmOf(v)), pturns: (v) => { changePart(sel).turn = v - set.find((o) => o.id === sel).turn; },
  mwarm: (v) => { S.mood.warm = v; }, mpower: (v) => { S.mood.power = v; }, sunaz: (v) => { S.sun.az = v; }, sunup: (v) => { S.sun.up = v; },
};
document.addEventListener('input', (e) => {
  const { id, value } = e.target; if (['findrow', 'findshot', 'findplace'].includes(id)) { const box = id === 'findrow' ? document.querySelectorAll('.objects [data-name]') : document.querySelectorAll('#pop [data-name]'); box.forEach((x) => { x.hidden = !x.dataset.name.includes(value.toLowerCase()); }); return; }
  if (!live[id]) return; if (!sliding) { if (!['size', 'lensr'].includes(id)) reaching(); remember(); sliding = true; } const v = Number(value); live[id](v); share(); pose(); const s = sizeNow(), out = id === 'size' ? document.querySelector('.scale b') : e.target.parentElement.querySelector('output');
  if (id === 'lensr') { const x = document.querySelector('.cone'); if (x) x.outerHTML = viewCone(); const n = $('lens'); if (n) n.value = mmOf(v); }
  dirty = true; if (out) out.textContent = id === 'lensr' ? `${mmOf(v)} mm` : id === 'size' ? (s.exact ? s.name : `Custom, near ${s.name.toLowerCase()}`) : id === 'mpower' ? (v < 40 ? 'Soft' : v > 65 ? 'Strong' : 'Medium') : /warm/.test(id) ? warmth(v) : v + (id === 'power' ? '%' : '°');
});
document.addEventListener('change', (e) => {
  const { id, value } = e.target, { set: bind, scene: field2 } = e.target.dataset; if (live[id]) { sliding = false; touched(); return; }
  if (field2) { SCENES[now.scene][field2] = e.target.type === 'number' ? Number(value) : value; dirty = true; return; }
  if (bind) return change(() => { const ks = bind.split('.'), last = ks.pop(), o = ks.reduce((x, k) => x[k], S); if (bind === 'plan.sec' || bind === 'cam.sec') { o.sec = clamp(Number(value) || o.sec, 0.5, 15); return; } o[last] = bind === 'plan.mm' ? Number(value) : value; });
  if (id === 'drawat') { drawAt = value; return; } if (id === 'shotname') { now.label = value.trim() || now.label; dirty = true; return; } if (id === 'cmp-a' || id === 'cmp-b') { cmp[id.at(-1)] = value; dirty = true; return; }
  const c = S.cast[sel], mark = () => nearMark(c.marks), lens = (mm) => { if (whole || S.cam.keys.length < 2) { S.cam.mm = mm; for (const k of S.cam.keys) delete k.mm; } else { const a = camAt(); place(V(a.pos), V(a.look)); S.cam.keys.find((k) => Math.abs(k.at - t) < 0.03).mm = mm; } };
  const does = {
    height: () => swing(polar().az, HEIGHTS.find(([n]) => n === value)[1]), side: () => setSide(value), lens: () => { if (value === 'other') { const n = Number(prompt('Lens in millimetres', Math.round(mmAt()))); if (n >= 8 && n <= 300) lens(n); } else lensSet(Number(value)); }, move: () => setMove(value), shake: () => { S.cam.shake = e.target.checked; }, keepin: () => { S.cam.keep = value; const a = camAt(), d = V(castAt(value).pos).sub(V(a.look)); place(V(a.pos), headOf({ ...castAt(value), id: value }).add(new THREE.Vector3(0, d.length() * 0, 0))); },
    blurto: () => { S.cam.blur = value; }, ...Object.fromEntries(['pw', 'ph', 'pd'].map((n, i) => [n, () => { const k = c ? (c.k ??= [1, 1, 1]) : changePart(sel).k; k[i] = clamp(Number(value) / (c ? thingSize(sel) : set.find((o) => o.id === sel).s)[i], 0.05, 20); }])),
    turnto: () => setAngles(Number(value), angles().tilt), tilt: () => setAngles(angles().turn, clamp(Number(value), -85, 85)), lean: () => { S.cam.lean = clamp(Number(value), -45, 45); },
    stance: () => { mark().stance = value; }, on: () => { (S.lights[sel] ?? S.sun).on = e.target.checked; }, faces: () => { const m = mark(), p = value === 'cam' ? camAt().pos : value === 'doors' ? [-0.2, 0, -2] : castAt(value).pos; m.face = deg(Math.atan2(p[0] - m.pos[0], p[2] - m.pos[2])); }, is: () => { c.is = value; if (value) c.name = value; }, bodytype: () => { c.body = value; if (value !== 'Person') toast('In the app, this stands on four legs. Here the figure stays.'); },
    rename: () => { const n = value.trim(); if (!n) return; const o = c ?? S.lights[sel] ?? S.moments.find((m) => m.id === sel); o.name = n; }, moat: () => { S.moments.find((m) => m.id === sel).at = clamp(Number(value), 0, 20); },
    moodname: () => { S.mood.name = value; const sunAt = MOODS[value][1]; S.sun.on = Boolean(sunAt); if (sunAt) [S.sun.az, S.sun.up] = sunAt; S.mood.warm = { 'Golden hour': 80, Night: 20 }[value] ?? 50; S.mood.power = 50; }, lampsall: () => { S.mood.lamps = value; },
  };
  if (id === 'mark') { t = c.marks[Number(value)].at; dirty = true; return; }
  if (/^n\d$/.test(id)) does[id] = () => { const i = Number(id[1]), v = Number(value); if (sel === 'cam' || sel === 'look') { const p = camAt().pos.slice(); p[i] = v; place(V(p), V(camAt().look)); } else if (S.lights[sel]) S.lights[sel].pos[i] = v; else if (isPart(sel)) changePart(sel).d[i] = v - set.find((o) => o.id === sel).c[i]; else mark().pos[i] = v; };
  if (does[id]) { if (c || isLight(sel) || isPart(sel)) reaching(); change(does[id]); }
});
document.addEventListener('click', (e) => { const b = e.target.closest('[data-size]'); if (b) change(() => setTall(SIZES.find(([n]) => n === b.dataset.size)[1])); });

function arrange() {
  const st = $('stage'), W = st.clientWidth, H = st.clientHeight; if (!W || !H) return; renderer.setSize(W, H, false);
  const at = (id, x, y, w, h, inset) => { const e = $(id); e.hidden = w <= 0; e.classList.toggle('inset', Boolean(inset)); Object.assign(e.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' }); };
  const k = Math.min(W / 16, H / 9), iw = W < 620 ? 130 : Math.min(400, W * 0.34), ih = iw * 9 / 16, set2 = step === 'camera' && !rec; $('pic').style.cssText = `left:${(W - 16 * k) / 2}px;top:${(H - 9 * k) / 2}px;width:${16 * k}px;height:${9 * k}px`;
  if (S.stage !== 'ready') { at('vset', 0, 0, 0, 0); at('vcam', 0, 0, 0, 0); renderer.setScissorTest(false); renderer.setClearColor('#090807'); renderer.clear(); }
  else if (step === 'camera') { const o = st.getBoundingClientRect(), box = (id) => { const r = $(id).getBoundingClientRect(), h = id === 'slotpic' ? r.width * 9 / 16 : r.height; return [r.left - o.left, r.top - o.top, r.width, h]; }, fit = ([x, y, w, h]) => { const q = Math.min(w / 16, h / 9); return [x + (w - 16 * q) / 2, y + (h - 9 * q) / 2, 16 * q, 9 * q]; }, big = box('slotset'), small = box('slotpic'); if (rec || main === 'cam') { if (rec) { const under = $('recui').querySelector('.foot')?.offsetHeight ?? 92, [x, y, w, h] = fit([0, 0, W, H - under]); at('vcam', x, y, w, h); Object.assign($('recui').style, { left: 0, top: 0, width: W + 'px', height: H + 'px' }); $('recui').style.setProperty('--picw', W + 'px'); $('recui').style.setProperty('--pict', y + 'px'); $('recui').style.setProperty('--picb', y + h + 'px'); } else at('vcam', ...fit(big)); at('vset', ...(rec ? [0, 0, 0, 0] : small)); } else { at('vset', ...big); at('vcam', ...small); } $('alert').style.left = big[0] + big[2] / 2 + 'px'; $('alert').style.maxWidth = big[2] - 24 + 'px'; }
  else if (!set2 || main === 'cam') { at('vcam', (W - 16 * k) / 2, (H - 9 * k) / 2, 16 * k, 9 * k); if (!set2) at('vset', 0, 0, 0, 0); else at('vset', W - iw - 12, H - ih - 12, iw, ih, true); } else { at('vset', 0, 0, W, H); at('vcam', W - iw - 12, H - ih - 12, iw, ih, true); }
  dirty = true;
}

// ---- Working in the pictures ----------------------------------------------------------------------------------
const caster = new THREE.Raycaster();
const aimRay = (e, id) => { const r = $(id).getBoundingClientRect(); caster.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), id === 'vset' ? freeCam : shotCam); };
function hit(e, id) { aimRay(e, id); const inSet = id === 'vset'; const found = caster.intersectObjects(scene.children.filter((o) => !gizmos.some((g) => g.helper === o)), true).filter(({ object: o }) => { if (!o.userData.id) return false; const s = set.find((x) => x.mesh === o); if (s) return S.room === 'lift' && !(inSet ? s.ghost : S.out.includes(s.id)); let p = o; while (p) { if (p === setOnly) return inSet; if (!p.visible) return false; p = p.parent; } return true; }); return (found.find(({ object }) => object === aim) ?? found[0])?.object.userData.id; }
const turnLook = (pos, look, fx, fy) => { const v = look.clone().sub(pos), right = new THREE.Vector3(1, 0, 0).applyQuaternion(shotCam.quaternion), fv = rad(shotCam.fov), fh = 2 * Math.atan(Math.tan(fv / 2) * 16 / 9); return pos.clone().add(v.applyAxisAngle(UP, fx * fh).applyAxisAngle(right, fy * fv)); };
const finishDraw = () => { const raw = draw; draw = false; orbit.enabled = true; const pts = raw.flatMap((p, i) => i ? [1, 2, 3, 4, 5].map((k) => raw[i - 1].clone().lerp(p, k / 5)) : [p]); if (raw.length > 1) change(() => { const fixed = drawAt === 'ahead' ? null : headOf({ ...castAt(drawAt), id: drawAt }); S.cam.keys = simplify(pts.map((p, i) => ({ pos: p.toArray(), look: (fixed ?? p.clone().add((pts[Math.min(i + 4, pts.length - 1)].clone().sub(pts[Math.max(0, Math.min(i, pts.length - 5))])).normalize().multiplyScalar(2))).toArray() })), 5); if (S.cast[drawAt]) S.cam.keep = drawAt; S.cam.move = 'path'; S.cam.view = undefined; }); dirty = true; };
for (const id of ['vset', 'vcam']) {
  let from, last, moved, grabbed; const el = $(id), g = gizmos.find((z) => z.id === id).g;
  const ground = (e) => { aimRay(e, id); return caster.ray.intersectPlane(new THREE.Plane(UP, -camAt().pos[1]), new THREE.Vector3()); };
  el.addEventListener('pointerdown', (e) => { if (step !== 'camera' || e.target.closest('button')) return; if (pop) { pop = null; dirty = true; } from = last = [e.clientX, e.clientY]; moved = false; grabbed = Boolean(g.axis && g.object); });
  addEventListener('pointermove', (e) => {
    if (!from) return; const dx = e.clientX - last[0], dy = e.clientY - last[1]; if (!moved && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 4) return;
    if (draw && id === 'vset') { moved = true; const p = ground(e); if (p && (!draw.length || p.distanceTo(draw.at(-1)) > 0.03)) draw.push(p); return; }
    if (fingers.size > 1) { last = [e.clientX, e.clientY]; return; } const steer = id === 'vcam' && !grabbed && !el.classList.contains('inset'); if (!moved) { moved = true; if (steer && !rec) remember(); } last = [e.clientX, e.clientY]; if (!steer) return;
    if (rec && !flies()) return; const c = recCam(), pos = V(c.pos), look = V(c.look), r = el.getBoundingClientRect(), right = new THREE.Vector3(1, 0, 0).applyQuaternion(shotCam.quaternion), how = rec ? rec.aim ? 'around' : 'look' : e.shiftKey ? 'slide' : drag;
    if (how === 'around') { const m = chest(), turn = (v) => v.sub(m).applyAxisAngle(UP, -dx / r.width * 2.6).applyAxisAngle(right, clamp(-dy / r.height * 1.6, -0.1, 0.1)).add(m), next = turn(pos); if (Math.abs(next.clone().sub(m).normalize().y) < 0.985) place(next, turn(look)); }
    else if (how === 'look') place(pos, turnLook(pos, look, dx / r.width, dy / r.height));
    else { const k = pos.distanceTo(chest()) * 2 * Math.tan(rad(shotCam.fov / 2)) / r.height, d = right.multiplyScalar(-dx * k).add(new THREE.Vector3(0, dy * k, 0)); place(pos.add(d), look.add(d)); }
    if (!rec) touched();
  });
  const end = (e) => { if (!from) return; from = null; if (draw) return moved && finishDraw(); if (e.type === 'pointerup' && !moved && !grabbed && !rec) { if (el.classList.contains('inset')) return act.swap(); const found = hit(e, id); if (found) pick(found); } };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);
}
let wheelTimer; $('vcam').addEventListener('wheel', (e) => { if (step !== 'camera') return; e.preventDefault(); if (rec && !flies()) return; if (!wheelTimer && !rec) remember(); clearTimeout(wheelTimer); wheelTimer = setTimeout(() => { wheelTimer = 0; settle(); }, 400); dolly(Math.exp(clamp(e.deltaY, -60, 60) * 0.0022)); touched(); }, { passive: false });

// ---- Timeline, steps, keys ------------------------------------------------------------------------------------
{
  let d; $('time').addEventListener('pointerdown', (e) => {
    const lane = e.target.closest('.lane'); if (!lane || e.target.closest('[data-do]')) return; playing = false; const r = lane.getBoundingClientRect(), { mark, end, mo, line: ln } = (e.target.closest('[data-mark],[data-end],[data-mo],[data-line]') ?? e.target).dataset;
    d = { left: r.left, width: r.width, x: e.clientX, span: span() }; if (mark) { d.i = Number(mark); d.list = marksOf(lane.dataset.lane); t = d.list[d.i].at; pick(lane.dataset.lane); whole = !(lane.dataset.lane === 'cam' && d.list.length > 1); } else if (end) d.end = true; else if (mo || ln) { d.thing = S.moments.find((m) => m.id === mo) ?? S.lines.find((l) => l.id === ln); d.off = (e.clientX - r.left) / r.width * d.span - d.thing.at; t = clamp(d.thing.at / SEC(), 0, 1); pick(d.thing.id); } else { t = clamp((e.clientX - r.left) / r.width * d.span / SEC(), 0, 1); dirty = true; }
  });
  addEventListener('pointermove', (e) => {
    if (!d) return; const s = clamp((e.clientX - d.left) / d.width, 0, 1) * d.span, edits = d.list || d.end || d.thing; if (!edits) { t = clamp(s / SEC(), 0, 1); dirty = true; return; } if (!d.moved && Math.abs(e.clientX - d.x) < 4) return; if (!d.moved) { d.moved = true; remember(); spanHeld = d.span; }
    if (d.end) { S.cam.sec = clamp(Math.round((e.clientX - d.left) / d.width * d.span * 4) / 4, 0.5, 15); spanHeld = Math.max(d.span, S.cam.sec * 1.08); } else if (d.thing) { d.thing.at = round(clamp(s - d.off, 0, d.span), 2); t = clamp(d.thing.at / SEC(), 0, 1); } else { d.list[d.i].at = clamp(s / SEC(), (d.list[d.i - 1]?.at ?? -0.03) + 0.03, (d.list[d.i + 1]?.at ?? 1.03) - 0.03); t = d.list[d.i].at; } touched();
  });
  for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { if (d) { d = null; spanHeld = 0; dirty = true; } });
}
function show(next) { step = next; wipe = null; now.fr = 'change'; now.tk = 'take'; tk.at = 0; tk.playing = false; playing = false; cmp = null; photo = null; pop = null; if (rec) act.recstop({ dataset: { v: '' } }); if (draw) { draw = false; orbit.enabled = true; } if (step === 'plan' || step === 'frame') t = step === 'frame' && S.tab === 'end' ? 1 : 0; ui(); arrange(); }
document.querySelectorAll('#steps [data-step]').forEach((b) => b.addEventListener('click', () => show(b.dataset.step)));
$('undo').onclick = () => { go(now.past, now.future); arrange(); }; $('redo').onclick = () => { go(now.future, now.past); arrange(); }; $('reset').onclick = () => location.reload();
const held = new Set(), FLY = { w: [0, 0, 1], s: [0, 0, -1], a: [-1, 0, 0], d: [1, 0, 0], q: [0, -1, 0], e: [0, 1, 0], arrowup: [0, 0, 1], arrowdown: [0, 0, -1], arrowleft: [-1, 0, 0], arrowright: [1, 0, 0] };
const flies = () => step === 'camera' && S.stage === 'ready' && (main === 'cam' || rec) && !(rec && !['ready', 'on', 'review'].includes(rec.step));
 addEventListener('blur', () => held.clear());
addEventListener('keyup', (e) => { held.delete(e.key.toLowerCase()); if (!held.size) settle(); });
addEventListener('keydown', (e) => {
  if (e.target.matches('input:not([type=range],[type=checkbox]),textarea,select')) { if (e.key === 'Enter' && e.target.matches('#shotname,#rename')) e.target.blur(); if (e.key === 'Escape') e.target.blur(); return; } const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); if (rec) { if (!e.shiftKey) act.recundo(); return; } if (e.shiftKey) go(now.future, now.past); else go(now.past, now.future); arrange(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (k === 'escape') { if (rec) { if (rec.step === 'ready') { if (rec.tapes.length) act.recback(); else act.recstop({ dataset: { v: '' } }); } else if (rec.step !== 'review') act[rec.past.length ? 'recundo' : 'recagain'](); } else if (draw) act.drawpath(); else if (pop || cmp || photo) act.close(); else if (wipe) { wipe = null; dirty = true; } else if (document.body.classList.contains('full')) act.full(); else if (step === 'camera' && !ofCamera()) pick('cam'); else act.board(); return; }
  if (rec && k === ' ') { e.preventDefault(); if (rec.step === 'review') act.play(); else act.recgo(); return; } if (k === ' ' && !e.target.matches('button,summary') && !$('time').hidden) { e.preventDefault(); act.play(); return; } if (rec && k === '?') return act.reckeys(); if (rec?.step === 'review' && /^[1-9]$/.test(k)) return openTape(Number(k) - 1); if (rec?.step === 'review' && ['arrowleft', 'arrowright'].includes(k)) { e.preventDefault(); stepTo(t + (k === 'arrowleft' ? -0.1 : 0.1) / SEC()); return; } if (rec && !FLY[k]) return; if (k === 'home' || k === 'end') { t = k === 'home' ? 0 : 1; dirty = true; return; } if (e.target.matches('input')) return;
  if (FLY[k] && flies()) { e.preventDefault(); if (!held.size && !rec) remember(); held.add(k); return; } if (step === 'frame' && /^[1-9]$/.test(k) && S.frames[S.tab][k - 1]) { act.frpick({ dataset: { v: `${S.tab}:${k - 1}` } }); return; } if (k === 'arrowleft' || k === 'arrowright') { act.near({ dataset: { v: k === 'arrowleft' ? -1 : 1 } }); return; }
  if (step !== 'camera' || S.stage !== 'ready') return; if (k === 'w' || k === 'e') { tool = k === 'w' ? 'move' : 'turn'; dirty = true; } else if (k === 'f') act.find(); else if (k === 'c') act.swap(); else if ('123'.includes(k)) lookFrom(['around', 'above', 'side'][k - 1]);
});
new ResizeObserver(() => arrange()).observe($('stage'));
document.querySelectorAll('.view .swap').forEach((b) => { b.onclick = () => act.swap(); });

const tags = []; function nameTags() {
  const on = names && step === 'camera' && S.stage === 'ready', id = main === 'cam' ? 'vcam' : 'vset', box = $(id), r = on && { width: box.clientWidth, height: box.clientHeight }; const list = on ? there() : [];
  while (tags.length < list.length) { const e = document.createElement('i'); e.className = 'nametag'; tags.push(e); } tags.forEach((e, i) => { const it = list[i]; e.hidden = !it; if (!it) return; if (e.parentElement !== box) box.append(e); const q = headOf({ ...castAt(it[0]), id: it[0] }).add(new THREE.Vector3(0, 0.22, 0)).project(id === 'vcam' ? shotCam : freeCam); e.textContent = it[1].name; e.hidden = q.z > 1; e.style.left = (q.x + 1) / 2 * r.width + 'px'; e.style.top = (1 - q.y) / 2 * r.height + 'px'; }); $('vcam').classList.toggle('thirds', thirds && step === 'camera');
}
// ==== PLAN ===========================================================================================
// A "Storyboard": the film as a row of pictures. B "Lined script": the script with a line for what each shot covers.
// Both hold the same five things: script lines, what we see, who is in it, how it is filmed, and a picture.
const PORTRAIT = { mara: 'mara.jpg', tomas: 'tomas.jpg' }, PLACE_PIC = { 'Lift car': 'lift.jpg', 'Machine room': 'machine.jpg', 'Floor 9 corridor': 'corridor.jpg' };
const BEATS = script.scenes.flatMap((list, scene) => list.map((b) => ({ ...b, scene })));
const panelPic = (x) => { const s = x.state, k = s.sketches[s.sk]; return k ? { src: k.src, name: s.sketches.length > 1 ? `Sketch ${s.sk + 1} of ${s.sketches.length}` : 'Sketch' } : s.frames.start[s.f.start] ? { src: s.frames.start[s.f.start].src, name: 'Frame' } : x.thumb ? { src: x.thumb, name: 'Camera' } : null; };
const face = (id, c) => `<i class="face" style="${PORTRAIT[id] ? `background-image:url(${PORTRAIT[id]})` : ''}">${PORTRAIT[id] ? '' : icon(c.kind === 'person' ? 'person' : 'thing')}</i>`;
const word = (name, value, menu, more = '') => `<div class="fact"><span>${name}</span><button class="word" data-do="pop" data-v="${menu}" aria-haspopup="true" aria-expanded="${pop?.name === menu}">${value}</button>${more}</div>`;
const whose = () => { const c = Object.values(S.cast).find((x) => x.kind === 'person' && !x.gone && !x.never); return c ? `${c.name}’s` : 'their'; };
const planFacts = () => { const p = S.plan, cast = Object.entries(S.cast).filter(([, c]) => !c.never && !c.gone), said = S.lines.reduce((n, l) => n + lineLong(l), 0);
  return `<div class="facts">${word('In it', `<span class="faces">${cast.map(([id, c]) => face(id, c)).join('')}</span>${esc(cast.map(([, c]) => c.name).join(', ') || 'Nobody')}`, 'pwho')}${word('Size', esc(p.size + (p.view === 'Straight on' ? '' : `, ${p.view === 'Over the shoulder' ? `over ${whose()} shoulder` : `through ${whose()} eyes`}`)), 'psize')}${word('Camera', esc(p.move), 'pmove')}${word('Length', `${p.sec} s`, 'plen', said > p.sec ? `<small class="amber">The lines need ${round(said, 1)} s</small>` : '')}${word('Place', esc(p.where), 'place')}</div>`; };
const planTexts = () => { const one = (k, name, hint, more = '') => `<div class="one"><div><label for="t-plan-${k}">${name}</label>${more}</div><textarea class="written" id="t-plan-${k}" data-set="plan.${k}" placeholder="${hint}">${esc(S.plan[k])}</textarea></div>`; return `<div class="texts">${one('text', 'What happens', 'Who is here, and what do they do?')}${one('notes', 'How it should look', 'Optional. Light, mood, what has to match the other shots')}</div>`; };
const planNews = () => { const p = !S.cover.length ? { text: 'This shot has no lines yet. Click a line in the script.', buttons: [] } : S.recover ? { text: 'This shot covers other lines now.', buttons: [['Write it again from the script', 'rewrite'], ['Keep the words', 'keepwords']] } : problems()[0]; return p ? `<div class="news"><p>${esc(p.text)}</p>${p.buttons.map(([w, d, v = '']) => btn(esc(w), d, v, 'link')).join('')}</div>` : ''; };
const planGo = () => S.stage === 'nocam' ? btn('Go to the frame', 'step', 'frame', 'main') : btn(S.stage === 'ready' ? 'Go to the camera' : 'Set up the camera', 'step', 'camera', 'main');
const picTools = () => { const j = jobLine('sketch'); if (j) return `<div class="picjob">${j}</div>`; const pic = panelPic(now), n = S.sketches.length; return pic ? `<div class="pictools"><span>${pic.name}</span>${n > 1 ? ib('prev', 'The one before', '', `data-do="version" data-v="sketch:-1" ${S.sk ? '' : 'disabled'}`) + ib('next', 'The next one', '', `data-do="version" data-v="sketch:1" ${S.sk < n - 1 ? '' : 'disabled'}`) : ''}${btn('New picture', 'pop', 'newpic')}</div>` : `<div class="nopic"><i style="background-image:url(${PLACE_PIC[S.plan.where] ?? ''})"></i><p>${S.plan.text ? 'No picture yet' : 'Write what we see first'}</p><div>${btn('Make a sketch', 'make', 'sketch')}${btn('Draw', 'pad')}${inApp('Import', 'this imports a picture.')}</div></div>`; };

const beatText = (b) => b.kind === 'dialogue' ? `<b>${esc(b.who)}</b>${b.how ? `<em>(${esc(b.how)})</em>` : ''}<span>${esc(b.text)}</span>` : b.kind === 'silence' ? `<span>(${esc(b.text)})</span>` : `<span>${esc(b.text)}</span>`;
function linedScript() {
  return script.scenes.map((list, s) => s !== now.scene ? '' : `<section><h3>${esc(data.scenes[s].title)}</h3>${list.map((b) => { const by = film().filter((x) => x.state.cover.includes(b.id)), mine = S.cover.includes(b.id); return `<div class="beat ${b.kind} ${mine ? 'mine' : ''} ${by.length ? '' : 'free'}" data-beat="${b.id}">${beatText(b)}${by.length ? '' : '<small>No shot covers this</small>'}${!S.cover.length && data.scenes[s] === data.scenes[now.scene] ? `<button class="take" data-do="takeline" data-v="${b.id}" aria-label="This shot shows this line"></button>` : ''}</div>`; }).join('')}</section>`).join('');
}
/** The lines in the margin, as a script supervisor draws them: one per shot, beside the words it covers. */
function drawLines() {
  const box = $('script'); if (!box) return; const top = box.getBoundingClientRect().top - box.scrollTop, cur = inFilm(now), at = (id) => { const r = box.querySelector(`[data-beat="${id}"]`).getBoundingClientRect(); return [r.top - top, r.bottom - top]; };
  const html = film().filter((x) => x.scene === now.scene).map((x) => { const c = x.state.cover; if (!c.length) return ''; const a = at(c[0])[0], b = at(c.at(-1))[1], col = film().filter((y) => y.scene === x.scene).indexOf(x) % 4, on = x === cur; return `<div class="lined ${on ? 'on' : ''}" style="left:${col * 21}px;top:${a}px;height:${b - a}px"><button data-do="shot" data-id="${x.id}" aria-label="Shot ${noOf(x)}, ${esc(x.label)}" ${on ? 'aria-current="true"' : ''}>${noOf(x)}</button><i></i>${on ? `<button class="end a" data-cover="a" aria-label="First line of this shot. Arrow keys move it"></button><button class="end b" data-cover="b" aria-label="Last line of this shot. Arrow keys move it"></button>` : ''}</div>`; }).join('');
  const m = $('margin'); if (m.was !== html) { const f = document.activeElement?.dataset.cover; m.innerHTML = m.was = html; if (f) m.querySelector(`[data-cover="${f}"]`)?.focus({ preventScroll: true }); }
}
function coverTo(end, id) { const list = BEATS.filter((b) => b.scene === now.scene), i = list.findIndex((b) => b.id === id), a = list.findIndex((b) => b.id === S.cover[0]), z = list.findIndex((b) => b.id === S.cover.at(-1)); if (i < 0) return; const from = end === 'a' ? Math.min(i, z) : a, to = end === 'b' ? Math.max(i, a) : z; if (from === a && to === z) return; S.cover = list.slice(from, to + 1).map((b) => b.id); S.recover = true; const said = list.slice(from, to + 1).filter((b) => b.kind === 'dialogue'); S.lines = said.map((b) => ({ id: b.id, who: b.who === 'MARA' ? 'Mara' : b.who, text: b.text, at: 0.4, on: true })); dirty = true; }

let planAt = '';
function planUi() {
  const el = $('plan'), on = step === 'plan'; el.hidden = !on; putHtml('next', on ? btn(`${icon('ai')}Other ways to film it`, 'pop', 'ways', 'quiet') + planGo() : ''); if (!on) { planAt = ''; return; }
  putHtml('plan', '<div id="script" tabindex="-1"><div id="margin"></div><div id="pages"></div></div><div id="sheet"></div>');
  const box = document.activeElement?.closest?.('#sheet textarea'), held = box ? [box.id, box.selectionStart] : null, moved = planAt !== now.id, jump = !planAt, pic = panelPic(now), top = $('sheet').scrollTop; planAt = now.id;
  putHtml('pages', linedScript()); drawLines();
  putHtml('sheet', `<div class="shot" ${pic ? `style="background-image:url(${pic.src})"` : ''}>${picTools()}</div><div class="side">${planFacts()}${planNews()}</div>${planTexts()}`);
  $('sheet').scrollTop = moved ? 0 : top;
  if (moved) { const b = $('script').querySelector('.mine'); if (b) $('script').scrollTo({ top: [...$('script').querySelectorAll('.mine')].at(-1).getBoundingClientRect().bottom - $('script').getBoundingClientRect().top + $('script').scrollTop < $('script').clientHeight - 50 ? 0 : b.offsetTop - 60, behavior: jump || document.hidden || matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth' }); }
  if (held) { const f = $(held[0]); f.focus({ preventScroll: true }); f.setSelectionRange(held[1], held[1]); }
}
const WAYS = { 'Vun4RW-pnl-2': [['Stay on the handset', 'The red handset fills the picture, ringing. Her hand comes in, lifts it off the hook, and we stay on the empty hook while she says “Hello?”', 'Detail', 'Still', 3, 'Only the red of the handset is bright. Her face stays out of the picture.'], ['From the landing', 'We look in through the open doors. Mara is small at the far end of the car, her back to us, as she lifts the handset.', 'Wide', 'Still', 3.5, 'The landing is dark, the car is the only light. The doors frame her on both sides.'], ['Walk in with her', 'We follow close behind her shoulder into the car and stop when she stops. Her hand rises to the handset.', 'Medium', 'Follow', 3.25, 'Close walls, flickering tube. The cut cord has to be seen when she lifts the handset.']] };
const waysOf = () => WAYS[now.id] ?? [['Closer', `Only a face, and what it gives away. ${S.plan.text}`, 'Close-up', 'Push in', S.plan.sec], ['From further away', `The whole place, and somebody small in it. ${S.plan.text}`, 'Very wide', 'Still', S.plan.sec], ['Let it run', `One unbroken look, longer than is comfortable. ${S.plan.text}`, 'Medium', 'Still', S.plan.sec + 2]];
const CROP = { 'Very close': ['520%', '2.9%'], 'Close-up': ['330%', '1%'], 'Chest up': ['215%', '.5%'], Medium: ['140%', '0%'], Wide: ['43%', '50%'], 'Very wide': ['20%', '70%'] };
const SAYS = { Still: 'Does not move', 'Push in': 'Comes slowly closer', 'Pull back': 'Goes slowly back', 'Turn left': 'Turns on the spot', 'Turn right': 'Turns on the spot', 'Look up': 'Tilts up on the spot', 'Look down': 'Tilts down on the spot', Rise: 'Goes up', Sink: 'Goes down', 'Go around': 'Circles them', Follow: 'Moves with them', Handheld: 'Carried, a little unsteady' };
Object.assign(POPS, {
  psize: () => { const tile = (k, n, cls, css = '') => `<button data-do="set" data-v="${k}:${n}" aria-pressed="${S.plan[k] === n}"><i class="${cls}" style="${css}"></i>${n}</button>`; return `<div class="crops">${tile('size', 'Detail', 'detail')}${Object.entries(CROP).map(([n, [z, y]]) => tile('size', n, 'who', `--z:${z};--y:${y}`)).join('')}</div><h3>Seen from</h3><div class="crops three">${tile('view', 'Straight on', 'who', `--z:${CROP['Chest up'][0]};--y:${CROP['Chest up'][1]}`)}${tile('view', 'Over the shoulder', 'over')}${tile('view', 'Through their eyes', 'eyes')}</div>`; },
  pmove: () => Object.entries(SAYS).map(([n, w]) => item(`${n}<small>${w}</small>`, 'set', 'move:' + n, `aria-pressed="${S.plan.move === n}"`)).join(''),
  plen: () => `<div class="stepper">${ib('minus', 'Shorter', '', `data-do="set" data-v="sec:${Math.max(0.5, S.plan.sec - 0.25)}"`)}<label><input type="number" id="psec2" data-set="plan.sec" step="0.25" min="0.5" max="15" value="${S.plan.sec}" aria-label="Seconds"> s</label>${ib('plus', 'Longer', '', `data-do="set" data-v="sec:${Math.min(15, S.plan.sec + 0.25)}"`)}</div><p class="note">${S.lines.length ? `The lines take about ${round(S.lines.reduce((n, l) => n + lineLong(l), 0), 1)} s.` : 'Nobody speaks in this shot.'} The film is ${round(film().reduce((n, x) => n + x.state.plan.sec, 0), 1)} s long.</p>`,
  pwho: () => { const all = [['mara', 'Mara', 'person'], ['tomas', 'Tomas', 'person'], ['phone', 'Handset', 'thing'], ...Object.entries(S.cast).filter(([id]) => !['mara', 'tomas', 'phone'].includes(id)).map(([id, c]) => [id, c.name, c.kind])]; return `${all.map(([id, n, kind]) => { const c = S.cast[id], on = c && !c.gone && !c.never; return `<button class="item who" data-do="who" data-v="${id}" aria-pressed="${Boolean(on)}">${face(id, { kind })}<span>${esc(n)}</span></button>`; }).join('')}<hr>${fakeItem('Somebody or something new…', 'this adds a person or thing to the film.')}`; },
  place: () => `${Object.entries(PLACE_PIC).map(([n, src]) => `<button class="item pic" data-do="place" data-v="${n}" aria-pressed="${S.plan.where === n}"><i style="background-image:url(${src})"></i><span>${n}<small>${n === SCENES[now.scene].title ? 'The place of this scene' : ''}</small></span></button>`).join('')}<hr>${fakeItem('New place…', 'this adds a place to the film.')}`,
  newpic: () => `${item(`Make ${S.sketches.length ? 'another' : 'a'} sketch<small>$0.04</small>`, 'style', 'Sketch')}${item('Draw it myself', 'pad')}${fakeItem('Import…', 'this imports a picture.')}<hr>${S.sketches.length ? item('Compare', 'compare') : ''}${item('Choose the model', 'pop', 'model:picture')}`,
  ways: () => `<div class="row"><h3>Other ways to film it</h3></div>${waysOf().map(([n, w, size, mv, sec], i) => `<button class="way" data-do="way" data-v="${i}"><b>${n}</b><span>${esc(w)}</span><small>${size}, ${mv.toLowerCase()}, ${sec} s</small></button>`).join('')}<label class="ask"><textarea rows="2" placeholder="Or say what you want, for example: make it lonelier" aria-label="Say what you want"></textarea></label><div class="row">${btn('Codex, your subscription', 'pop', 'model:set', 'link')}${inApp('Suggest again', 'a model writes three new ways. Nothing changes until you pick one.')}</div>`,
});
Object.assign(act, {
  set: (b) => { const [k, v] = b.dataset.v.split(':'); if (!['sec', 'size', 'view'].includes(k)) pop = null; change(() => { S.plan[k] = k === 'sec' ? Number(v) : v; }); },
  way: (b) => { const [n, w, size, move, sec, notes = S.plan.notes] = waysOf()[Number(b.dataset.v)]; pop = null; change(() => Object.assign(S.plan, { text: w, size, move, sec, notes, view: 'Straight on' })); toast(`“${n}” is the plan now. Undo brings yours back.`); },
  who: (b) => { const id = b.dataset.v, c = S.cast[id]; change(() => { if (c) { const on = !c.gone && !c.never; c.gone = on; c.never = false; } else S.cast[id] = person('Tomas', [{ at: 0, pos: [-0.5, 0.84, 0.5], face: 180, stance: 'stand' }]); }); },
  style: (b) => { S.sketchStyle = b.dataset.v; pop = null; JOBS.sketch(); }, rewrite: () => { change(() => { S.recover = false; S.plan.text = S.cover.map((id) => BEATS.find((x) => x.id === id)).map((x) => x.kind === 'dialogue' ? `${x.who === 'MARA' ? 'Mara' : x.who}: “${x.text}”` : x.text).join(' '); }); toast('In the app, a model writes this. Here it is the script’s own words.'); }, keepwords: () => change(() => { S.recover = false; }),
  takeline: (b) => { remember(); S.cover = [b.dataset.v]; coverTo('b', b.dataset.v); S.recover = false; if (!S.plan.text) act.rewrite(); dirty = true; },
});
{ let d; document.addEventListener('pointerdown', (e) => { const end = e.target.dataset?.cover; if (!end) return; e.preventDefault(); e.target.focus(); d = { end }; remember(); });
  addEventListener('pointermove', (e) => { if (!d) return; const near = [...document.querySelectorAll('#pages .beat')].filter((x) => BEATS.find((b) => b.id === x.dataset.beat).scene === now.scene).map((x) => { const r = x.getBoundingClientRect(); return [Math.abs((r.top + r.bottom) / 2 - e.clientY), x.dataset.beat]; }).sort((a, b) => a[0] - b[0])[0]; if (near) coverTo(d.end, near[1]); }); addEventListener('pointerup', () => { d = null; });
  document.addEventListener('keydown', (e) => { const end = e.target.dataset?.cover; if (!end || !['ArrowUp', 'ArrowDown'].includes(e.key)) return; e.preventDefault(); e.stopPropagation(); const list = BEATS.filter((b) => b.scene === now.scene), i = list.findIndex((b) => b.id === (end === 'a' ? S.cover[0] : S.cover.at(-1))) + (e.key === 'ArrowUp' ? -1 : 1); if (list[i]) { remember(); coverTo(end, list[i].id); } }); }
addEventListener('resize', () => { planAt = ''; dirty = true; }); document.fonts?.ready.then(() => { dirty = true; });

// ==== CAMERA ========================================================================================================
// The set fills the page, the camera's picture is in the corner, and words below it open menus of pictures.
let pressed = false;
const ofCamera = () => ['cam', 'look'].includes(sel);
const lensTo = (mm) => { if (whole || S.cam.keys.length < 2) { S.cam.mm = mm; for (const k of S.cam.keys) delete k.mm; } else { const a = camAt(); place(V(a.pos), V(a.look)); S.cam.keys.find((k) => Math.abs(k.at - t) < 0.03).mm = mm; } };
/** With a wall in the way the camera steps in front of it. For a size, the lens then makes up for the missing room. */
const stepIn = () => { const bad = trouble(); if (!bad || S.cam.view) return false; const c = chest(), pos = V(camAt().pos), h = between(c, pos); if (h) place(c.clone().add(pos.sub(c).normalize().multiplyScalar(Math.max(0.3, h.d - GAP))), V(camAt().look)); return Boolean(h); };
const sizeTo = (h) => { setTall(h); if (!stepIn()) return; const mm = Math.max(14, Math.round(mmAt() * tall() / h)); if (mm < mmAt()) { lensTo(mm); place(V(camAt().pos), headOf(subj()).add(new THREE.Vector3(0, -h * 0.17, 0))); if (!trying) toast(`No room to step back, so the lens is ${mm} mm now.`); } };
/** Close on a thing, for a shot that is a detail. */
const detail = () => { place(V(camAt().pos), headOf(subj())); setTall(0.32); stepIn(); };
const PLACES_X = { Left: -0.36, Middle: 0, Right: 0.36 };
const placeX = () => { const c = camAt(), cam = new THREE.PerspectiveCamera(fovOf(mmAt()), 16 / 9, 0.05, 100); cam.position.copy(V(c.pos)); cam.lookAt(V(c.look)); cam.updateMatrixWorld(); const q = headOf(subj()).project(cam); return Math.abs(q.x) > 1 || q.z > 1 ? '' : q.x < -0.17 ? 'Left' : q.x > 0.17 ? 'Right' : 'Middle'; };
const putX = (name) => { const c = camAt(), pos = V(c.pos), look = V(c.look), v = headOf(subj()).sub(pos), flat = Math.hypot(v.x, v.z), old = look.clone().sub(pos), slope = old.y / Math.max(0.01, Math.hypot(old.x, old.z)), half = Math.tan(rad(fovOf(mmAt()) / 2)) * 16 / 9; v.setY(0).applyAxisAngle(UP, Math.atan(PLACES_X[name] * half)).setLength(flat); v.y = flat * slope; place(pos, pos.clone().add(v)); };
/** Everybody of the shot in the picture at once: steps back, and with a wall behind it the lens gets wider. */
const showBoth = () => { const heads = there().map(([id]) => headOf({ ...castAt(id), id })), mid = heads.reduce((a, h) => a.add(h), new THREE.Vector3()).divideScalar(heads.length), pos = V(camAt().pos), dir = pos.clone().sub(mid).normalize(), wide = Math.max(...heads.map((h) => h.distanceTo(mid))) + 0.35, half = Math.tan(rad(fovOf(mmAt()) / 2)) * 16 / 9, want = Math.max(pos.distanceTo(mid), wide / half), to = mid.clone().addScaledVector(dir, want), wall = between(mid, to), d = wall ? Math.max(0.3, wall.d - GAP) : want; place(mid.clone().addScaledVector(dir, d), mid); if (wide / half > d) lensTo(Math.max(14, Math.round(mmAt() * d * half / wide))); };
const TRIES = { Closer: () => setTall(tall() * 0.6), Wider: () => sizeTo(tall() * 1.7), 'Other side': () => swing(-polar().az || 90, clamp(polar().up, -30, 40)), 'Over the shoulder': () => setView('ots', there().find(([, c]) => c.kind === 'person')[0]), 'From above': () => swing(polar().az, 55), 'From below': () => swing(polar().az, -28) };
const APPLY = {
  on: (v) => { S.cam.view = undefined; if (v === 'all') { S.cam.keep = 'all'; showBoth(); return; } const h = Math.max(tall(), 0.6); S.cam.keep = v; place(V(camAt().pos), headOf(subj())); setTall(S.cast[v].kind === 'thing' ? 0.5 : h); stepIn(); }, view: (v) => { const [kind, id] = v.split(':'); if (kind) { setView(kind, id); return; } const was = viewNow(); if (was?.kind === 'pov') setView('ots', was.id); S.cam.view = undefined; },
  size: (v) => v === 'Detail' ? detail() : sizeTo(SIZES.find(([n]) => n === v)[1]), side: (v) => { setSide(v); stepIn(); }, height: (v) => { swing(polar().az, HEIGHTS.find(([n]) => n === v)[1]); stepIn(); }, lens: (v) => { lensTo(Number(v)); if (['zoom', 'vertigo'].includes(S.cam.move)) setMove(S.cam.move); }, move: (v) => setMove(v), try: (v) => { TRIES[v](); stepIn(); },
  mood: (v) => { S.mood.name = v; const at = MOODS[v][1]; S.sun.on = Boolean(at); if (at) [S.sun.az, S.sun.up] = at; S.mood.warm = { 'Golden hour': 80, Night: 20 }[v] ?? 50; S.mood.power = 50; },
  stance: (v) => { nearMark(S.cast[sel].marks).stance = v; }, faces: (v) => { const m = nearMark(S.cast[sel].marks), p = v === 'cam' ? camAt().pos : v === 'doors' ? [-0.2, 0, -2] : castAt(v).pos; m.face = deg(Math.atan2(p[0] - m.pos[0], p[2] - m.pos[2])); },
};
/** A small picture of this shot with one thing changed. Kept until something changes; not taken while somebody drags. */
const photos = new Map();
function tryOut(kind, v, at = t) {
  const id = `${sel}/${kind}/${v}`, old = photos.get(id), key = JSON.stringify([now.id, S.cam, S.mood, S.sun, S.cast, S.lights, S.out, S.parts, at, whole]); if (old && (old.key === key || pressed || playing)) return old.src;
  const was = [S, t]; S = { ...S, cam: copy(S.cam), mood: copy(S.mood), sun: copy(S.sun), cast: copy(S.cast) }; trying = true; let src = '';
  try { pose(); APPLY[kind](v); const big = snap({ ...now, state: S }, at), c = document.createElement('canvas'); c.width = 256; c.height = 144; c.getContext('2d').drawImage(big, 0, 0, 256, 144); src = c.toDataURL('image/jpeg', 0.82); } finally { [S, t] = was; trying = false; pose(); }
  photos.set(id, { key, src }); dirty = true; return src;
}
const shotTile = (kind, v, name, on, { plan, at, off } = {}) => `<button class="opt" data-do="cset" data-v="${kind}:${esc(v)}" aria-pressed="${Boolean(on)}" ${off ? `disabled title="${esc(off)}"` : ''}><i style="background-image:url(${off ? '' : tryOut(kind, v, at)})"></i><span>${esc(name)}${plan ? '<em>Plan</em>' : ''}</span></button>`;
const row = (html) => `<div class="opts">${html}</div>`, besides = (...x) => `<div class="extras">${x.filter(Boolean).join('')}</div>`;
const camNews = () => {
  const lost = Object.entries(S.cast).find(([, c]) => c.lost), list = problems(), first = list[0], links = (b) => b.map(([w, d, v = '']) => btn(esc(w), d, v, 'link')).join('');
  if (reach) return `<div class="news"><p>This changes ${reach.n} approved ${reach.n > 1 ? 'cameras' : 'camera'} of other shots.</p>${links([['Every shot', 'reach', 'every'], ['Only this shot', 'reach', 'only'], ['Discard', 'reach', '']])}</div>`;
  if (S.failed === 'approve') return `<div class="news"><p>The approval could not be saved.</p>${links([['Try again', 'retrysave']])}</div>`;
  if (lost) return `<div class="news"><p>${esc(lost[1].name)} has no place in this set yet.</p>${btn('Put them here', 'puthere', '', 'link', `data-id="${lost[0]}"`)}${btn('Leave them out', 'takeout', '', 'link', `data-id="${lost[0]}"`)}</div>`;
  return first ? `<div class="news"><p>${esc(first.text)}</p>${links(first.buttons)}${list.length > 1 ? btn(`${list.length - 1} more`, 'pop', 'problems', 'link') : ''}</div>` : '';
};
/** A mark of the camera that was picked in the timeline: only then does a change count for that moment alone. */
const markOnly = () => !whole && ofCamera();
/** Where the camera and the plan say different things: name, what the plan says, what the camera does. */
function planDiffs() {
  const z = sizeNow(), detail = leadCast().kind === 'thing' && tall() < 0.5, size = detail ? 'Detail' : z.name, mm = Math.round(mmAt()), mv = S.cam.shake && S.cam.move === 'still' ? 'Handheld' : MOVES[S.cam.move], p = S.plan, same = p.move === 'Handheld' ? S.cam.shake : mv === p.move || MOVES[S.cam.move] === p.move || p.move === 'Custom path';
  return [size !== p.size && ['Size', p.size, size, 'size'], mm !== p.mm && ['Lens', `${p.mm} mm`, `${mm} mm`, 'mm', mm], !same && ['Movement', p.move, mv, 'move'], SEC() !== p.sec && ['Length', `${p.sec} s`, `${SEC()} s`, 'sec', SEC()]].filter(Boolean);
}
const SIZE_WORDS = { Detail: 'detail', 'Very close': 'extreme close-up', 'Close-up': 'close-up', 'Chest up': 'medium close-up', Medium: 'medium shot', Wide: 'wide shot', 'Very wide': 'very wide shot' };
/** The plan's text with its words for the size changed. Nothing else in it is touched. */
function planText() {
  const d = planDiffs().find(([, , , k]) => k === 'size'), now2 = S.plan.text, m = d && now2.match(/\b(extreme close-?up|medium close-?up|close-?up|medium shot|medium wide shot|very wide shot|extreme wide shot|wide shot|full shot|insert|detail)\b/i);
  if (!m) return { text: now2 }; const to = SIZE_WORDS[d[2]], word2 = /^[A-Z]/.test(m[0]) ? to[0].toUpperCase() + to.slice(1) : to; return { text: now2.slice(0, m.index) + word2 + now2.slice(m.index + m[0].length), from: m[0], to: word2 };
}
/** Lens: a ruler from 14 to 135 mm, each step as wide as it looks. */
const LENSES = [18, 24, 35, 50, 85, 135], mmOf = (v) => Math.round(14 * (135 / 14) ** (v / 100)), toMm = (mm) => clamp(Math.log(mm / 14) / Math.log(135 / 14) * 100, 0, 100); let keepSize = false;
const lensSet = (mm) => { const h = tall(); lensTo(mm); if (['zoom', 'vertigo'].includes(S.cam.move)) setMove(S.cam.move); if (keepSize) setTall(h); };
const lensKind = (mm) => mm < 28 ? 'wide' : mm <= 60 ? 'natural' : 'long';
/** Seen from above: how much the lens takes in, and where the one it keeps in view stands. */
const viewCone = () => { const a = Math.atan(Math.tan(rad(fovOf(mmAt()) / 2)) * 16 / 9), y = Math.tan(a) * 230, d = clamp(V(camAt().pos).distanceTo(headOf(subj())) * 62, 26, 225); return `<svg class="cone" viewBox="0 0 250 84" role="img" aria-label="What the lens takes in, from above"><defs><clipPath id="cc"><rect width="250" height="84" rx="6"/></clipPath></defs><g clip-path="url(#cc)"><path class="in" d="M14 42L244 ${42 - y}V${42 + y}z"/><path class="rim" d="M244 ${42 - y}L14 42l230 ${y}"/><rect x="4" y="36" width="12" height="12" rx="2"/><circle cx="${14 + d}" cy="42" r="5"/></g></svg>`; };
const lensBox = (drawn) => { const mm = Math.round(mmAt()); return `<div class="lensbox">${drawn ? viewCone() : ''}<div class="ruler2"><input type="range" id="lensr" min="0" max="100" step="0.5" value="${toMm(mm)}" aria-label="Lens"><div>${LENSES.map((x) => `<button data-do="cset" data-v="lens:${x}" style="left:${toMm(x)}%" aria-label="${x} mm" aria-pressed="${x === mm}">${x}</button>`).join('')}</div></div></div>`; };
const lensMore = () => field('When it changes', seg('keepsize', [['', 'Zoom'], ['1', `Keep ${esc(who())}’s size`]], keepSize ? '1' : '')) + (mmAt() <= 24 ? '' : field('Background', seg('blur', [['f/2.8', 'Soft'], ['f/4', 'A little soft'], ['f/8', 'Sharp']], S.cam.blur)));
/** Movement: signs in three groups. Pointing at one plays it in the camera's picture. */
const MOVE_GROUPS = [['Camera moves', ['in', 'out', 'rise', 'sink', 'around', 'follow']], ['Camera turns', ['left', 'right', 'up', 'down', 'whip']], ['Lens', ['zoom', 'vertigo']]]; let tryMove = null;
const moveTile = (id, words) => { const off = id === 'follow' && leadCast().marks.length < 2; return `<button class="mv" data-do="setmove" data-v="${id}" data-move="${off ? '' : id}" aria-pressed="${S.cam.move === id}" aria-label="${MOVES[id]}" ${off ? `disabled title="${esc(who())} stays in place"` : ''}>${icon('mv_' + id)}${words ? `<span>${MOVES[id]}</span>` : `<span class="tip">${MOVES[id]}</span>`}</button>`; };
const moveBox = (words) => `<div class="movebox ${words ? 'named' : ''}"><div><b>Simple</b><p>${moveTile('still', words)}${S.cam.move === 'path' ? moveTile('path', words) : ''}</p></div>${MOVE_GROUPS.map(([n, ids]) => `<div><b>${n}</b><p>${ids.map((id) => moveTile(id, words)).join('')}</p></div>`).join('')}</div>`;
const moveMore = () => (HAS_FAR.includes(S.cam.move) ? field('How far', seg('far', [['little', 'A little'], ['some', 'Some'], ['lot', 'A lot']], S.cam.far)) : '');
/** Easing: the curve is drawn from the sum that moves the camera. Pointing at one plays it. */
const curve = (fn) => `<svg class="curve" viewBox="0 0 48 36" aria-hidden="true"><path class="ax" d="M6 4V31H44"/><path d="M${Array.from({ length: 25 }, (_, i) => `${(6 + i / 24 * 36).toFixed(1)} ${(31 - fn(i / 24) * 22).toFixed(1)}`).join('L')}"/></svg>`;
const steps2 = (k) => k < 0.5 ? soft(k * 2) / 2 : 0.5 + soft(k * 2 - 1) / 2; const easeNow = () => markOnly() ? S.cam.keys.find((k) => Math.abs(k.at - t) < 0.02)?.ease ?? '' : S.cam.ease, setEase = (v) => { if (!markOnly()) { S.cam.ease = v; for (const k of S.cam.keys) delete k.ease; return; } const k = S.cam.keys.find((x) => Math.abs(x.at - t) < 0.02); if (v) k.ease = v; else delete k.ease; };
const easeBox = () => { const one = markOnly(), is = easeNow(); return `<p class="note">${one ? 'From this mark to the next one.' : 'For the whole move.'}</p><div class="eases">${[...(one ? [['', 'As the move', easeOf(S.cam.ease)[1], easeOf(S.cam.ease)[3]]] : []), ...EASES.filter(([v]) => v !== 'stops' || (!one && S.cam.keys.length > 2))].map(([v, n, w, fn]) => `<button data-do="ease" data-v="${v}" data-easing="${v || 'whole'}" aria-pressed="${is === v}" title="${w}">${curve(v === 'stops' ? steps2 : fn)}<b>${n}</b></button>`).join('')}</div>`; };
document.addEventListener('pointerover', (e) => { const b = e.pointerType === 'touch' ? null : e.target.closest?.('[data-easing]'), id = b ? 'ease ' + b.dataset.easing : ''; if (!id) { if (tryMove?.id.startsWith('ease ')) tryMove = null; return; } if (tryMove?.id === id) return; const was = S; S = { ...S, cam: copy(S.cam) }; try { setEase(b.dataset.v); const ks = S.cam.keys, i = ks.findIndex((k) => Math.abs(k.at - t) < 0.02); tryMove = { id, cam: S.cam, from: performance.now(), span: markOnly() ? [ks[i].at, ks[i + 1].at] : [0, 1] }; } finally { S = was; } });
document.addEventListener('pointerover', (e) => { if (e.target.closest?.('[data-easing]')) return; const id = e.pointerType === 'touch' ? '' : e.target.closest?.('[data-move]')?.dataset.move ?? ''; if ((tryMove?.id ?? '') === id) return; tryMove = null; if (!id || id === 'path') return; const was = S; S = { ...S, cam: copy(S.cam) }; trying = true; try { setMove(id); tryMove = { id, cam: S.cam, from: performance.now() }; } finally { S = was; trying = false; } });

const sizes3 = new Map(); /** How big a thing is before anybody changes it, in metres. */
const thingSize = (id) => { if (!sizes3.has(id)) { const { g } = bodyFor(id, S.cast[id]), turn = g.rotation.clone(), k = g.scale.clone(); g.rotation.set(0, 0, 0); g.scale.set(1, 1, 1); g.updateMatrixWorld(true); sizes3.set(id, new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()).toArray()); g.rotation.copy(turn); g.scale.copy(k); g.updateMatrixWorld(true); } return sizes3.get(id); };
const metres = (list) => list.map((v) => round(v, 2)).join(', ') + ' m', deg180 = (v) => Math.round(((v + 540) % 360) - 180);
const rowOf = () => sel === 'cam' || sel === 'look' ? 'cam' : S.cast[sel] ? sel : '';
/** Which settings differ from mark to mark. Only those carry the diamond. */
function moving() {
  const id = rowOf(), marks = id ? marksOf(id) : []; if (marks.length < 2) return {}; const was = t, differ = (list, by) => list.some((v) => [v].flat().some((x, i) => Math.abs(x - [list[0]].flat()[i]) > by));
  const at = marks.map((m) => { t = m.at; if (id !== 'cam') return { place: m.pos, turn: m.face, stance: ['stand', 'sit', 'crouch', 'kneel', 'lie'].indexOf(m.stance) }; const p = polar(), a = angles(); return { size: Math.log(tall()), side: p.az, height: p.up, place: camAt().pos, turn: [a.turn, a.tilt], lens: mmAt(), move: 0 }; }); t = was;
  const by = { size: 0.08, side: 4, height: 4, place: 0.02, turn: 2, lens: 0.5, stance: 0.5 }, out = Object.fromEntries(Object.keys(at[0]).map((k) => [k, k === 'move' || differ(at.map((x) => x[k]), by[k])])); return out;
}
const diamond = (name) => { const marks = marksOf(rowOf()), on = marks.some((m) => Math.abs(m.at - t) < 0.02); return `<button class="dia ${on ? 'on' : ''}" data-do="tomark" data-v="1" aria-label="${name} changes during the shot, ${marks.length} marks. Go to the next">${icon('diamond')}<span class="tip">Changes during the shot. Go to the next mark</span></button>`; };
/** One list of settings for every kind of element, always in this order: place, turn, size, what is its own, what it counts for. `pics` is for the design with menus, `ctl` for the one with everything in sight. */
function fieldsOf() {
  const f = (id, name, value, ctl, o = {}) => ({ id, name, value, ctl, ...o }), c = S.cast[sel], l = S.lights[sel], light2 = ['mood', 'sun'].includes(sel);
  const range = (id, a, b, v, name, more = '') => `<input type="range" id="${id}" min="${a}" max="${b}" value="${v}" aria-label="${name}" ${more}>`;
  const counts2 = (scope) => f('counts', 'Counts for', scope === 'all' ? 'All shots here' : 'This shot', seg('counts', [['shot', 'This shot'], ['all', 'All shots here']], scope), { group: 1 });
  const whd = (base, k) => nums([['pw', 'W', round(base[0] * k[0]), 'Width, in metres'], ['ph', 'H', round(base[1] * k[1]), 'Height, in metres'], ['pd', 'D', round(base[2] * k[2]), 'Depth, in metres']]);
  const glow = (id, name, v, a = 0, words = `${v}%`) => f(id, name, words, `<div class="two out">${range(id, a, 100, v, name)}<output>${words}</output></div>`);
  if (c) {
    const m = nearMark(c.marks), man = c.kind === 'person', face2 = deg180(m.face), turned = [['cam', 'The camera'], ...there().filter(([id]) => id !== sel).map(([id, x]) => [id, x.name]), ...(S.room === 'lift' ? [['doors', 'The doors']] : [])];
    const aims = (v) => { const p = v === 'cam' ? camAt().pos : v === 'doors' ? [-0.2, 0, -2] : castAt(v).pos; return Math.abs(deg180(deg(Math.atan2(p[0] - m.pos[0], p[2] - m.pos[2])) - m.face)) < 4; }, at = turned.find(([v]) => aims(v)), POSES = [['stand', 'Standing'], ['sit', 'Sitting'], ['crouch', 'Crouching'], ['kneel', 'Kneeling'], ['lie', 'Lying']], big = man ? null : thingSize(sel), k = c.k ?? [1, 1, 1];
    return [
      f('place', 'Place', metres(man ? [m.pos[0], m.pos[2]] : m.pos), exact(m.pos, man ? 'xz' : 'xyz')),
      f('turn', 'Turn', at ? `To ${at[1].replace(/^The/, 'the')}` : `${face2}°`, '', { pics: () => row(turned.map(([v, n]) => shotTile('faces', v, n, at?.[0] === v)).join('')) + besides(slide('face', 'Or turn', face2, -180, 180, face2 + '°')) }),
      big && f('size', 'Size', metres(big.map((v, i) => v * k[i])), whd(big, k)),
      man && f('stance', 'Posture', Object.fromEntries(POSES)[m.stance], '', { group: 1, pics: () => row(POSES.map(([v, n]) => shotTile('stance', v, n, m.stance === v)).join('')) }),
      c.added && f('is', 'Represents', c.is || 'Nobody', `<select id="is" aria-label="Represents">${opts([['', 'Nobody from the film'], 'Mara', 'Tomas', 'Handset'], c.is)}</select>`, { group: man ? 0 : 1 }), counts2(c.scope),
    ].filter(Boolean);
  }
  if (sel === 'mood') return [
    f('mood', 'Mood', S.mood.name, '', { pics: () => row(Object.keys(MOODS).map((n) => shotTile('mood', n, n, S.mood.name === n)).join('')) }), glow('mwarm', 'Warmth', S.mood.warm, 0, warmth(S.mood.warm)), glow('mpower', 'Shadows', S.mood.power, 10, S.mood.power < 40 ? 'Soft' : S.mood.power > 65 ? 'Strong' : 'Medium'),
    f('from', 'Comes from', S.mood.source || 'Not said', `<input type="text" id="lightfrom" data-set="mood.source" value="${esc(S.mood.source)}" placeholder="The ceiling tube" aria-label="What gives the light">`), counts2(S.mood.scope)];
  if (sel === 'sun') return S.sun.on ? [f('turn', 'Turn', `${S.sun.az}°`, `<div class="two out">${range('sunaz', -180, 180, S.sun.az, 'Turn')}<output>${S.sun.az}°</output></div>`), f('height', 'Height', `${S.sun.up}°`, `<div class="two out">${range('sunup', 2, 88, S.sun.up, 'Height')}<output>${S.sun.up}°</output></div>`), f('edge', 'Shadows', S.sun.edge === 'Soft' ? 'Soft edges' : 'Hard edges', seg('edge', [['Soft', 'Soft'], ['Hard', 'Hard']], S.sun.edge), { group: 1 }), counts2(S.mood.scope)] : [];
  if (l) return [f('place', 'Place', metres(l.pos), exact(l.pos)), { ...glow('power', 'Brightness', l.power), group: 1 }, glow('warm', 'Warmth', l.warm, 0, warmth(l.warm)), counts2(l.scope)];
  if (isPart(sel)) { const o = set.find((x) => x.id === sel), x = partOf(sel), turn2 = deg180(o.turn + x.turn); return [f('place', 'Place', metres(partAt(sel)), exact(partAt(sel))), f('turn', 'Turn', `${turn2}°`, `<div class="two out">${range('pturns', -180, 180, turn2, 'Turn')}<output>${turn2}°</output></div>`), f('size', 'Size', metres(o.s.map((v, i) => v * x.k[i])), whd(o.s, x.k)), counts2(x.scope)]; }
  if (!ofCamera()) return [];
  const thing2 = leadCast().kind === 'thing', isDetail = thing2 && tall() < 0.5, z = sizeNow(), p = polar(), mm = Math.round(mmAt()), cam = S.cam, all = lead() === 'all', people = there().filter(([, y]) => y.kind === 'person'), side = nearest(SIDES, p.az, 12, true), high = nearest(HEIGHTS, p.up, 9), a = angles(), mv = MOVES[cam.move], view = viewNow();
  const planMove = S.plan.move === 'Handheld' ? cam.shake : mv === S.plan.move || S.plan.move === 'Custom path', sizePlanned = SIZES.some(([n]) => n === S.plan.size), sizeList = [...(thing2 ? ['Detail'] : []), ...SIZES.map(([n]) => n)], sizeIs = isDetail ? 'Detail' : z.exact ? z.name : '', shakeIs = cam.shake === true ? 'little' : cam.shake || '';
  const own = (words) => `<p class="custom"><b>Custom</b>${words}</p>`, from = (words) => `<p class="note">${words}</p>`, whose = (n) => `${n}’s`, eyes = headOf(subj()).y, viewWords = (kind, id) => kind === 'ots' ? `Over ${whose(nameOf(id))} shoulder` : `Through ${whose(nameOf(id))} eyes`;
  return [
    there().length > 1 && f('on', 'Framed on', all ? 'Everyone' : who(), '', { pics: () => from('Shot size, side and height are measured from this.') + row([...there().map(([id, x]) => [id, x.name]), ['all', 'Everyone']].map(([id, n]) => shotTile('on', id, n, lead() === id)).join('')) }),
    people.length > 0 && f('view', 'Viewpoint', view ? viewWords(view.kind, view.id) : 'Free camera', '', { pics: () => row([shotTile('view', '', 'Free camera', !view), ...people.flatMap(([id]) => ['ots', 'pov'].map((k) => shotTile('view', `${k}:${id}`, viewWords(k, id), view?.kind === k && view.id === id)))].join('')) + from('It looks at the one it is framed on, or at the nearest other.') }),
    f('size', 'Shot size', sizeIs || `Custom, near ${z.name.toLowerCase()}`, '', { pics: () => (sizeIs ? '' : own(`Near ${z.name.toLowerCase()}. Set by moving the camera.`)) + row(sizeList.map((n) => shotTile('size', n, n, sizeIs === n, { plan: S.plan.size === n })).join('')), differs: sizePlanned && !(z.exact && z.name === S.plan.size) && planned(S.plan.size.toLowerCase(), 'plansize') }),
    !view && f('side', 'Side', side === 'Custom' ? `Custom, ${Math.round(p.az)}°` : side, '', { pics: () => (side === 'Custom' ? own(`${Math.round(p.az)}° from the front. Set by moving the camera.`) : '') + row(SIDES.map(([n]) => shotTile('side', n, n, side === n)).join('')) + from(all ? 'In front and behind are the two sides of the line between them.' : `Seen from ${esc(who())}: in front is where ${thing2 ? 'its front is' : 'they face'}.`) }),
    !view && f('height', 'Height', high === 'Custom' ? `Custom, ${Math.abs(Math.round(p.up))}° ${p.up < 0 ? 'from below' : 'from above'}` : high, '', { pics: () => (high === 'Custom' ? own(`${Math.abs(Math.round(p.up))}° ${p.up < 0 ? 'from below' : 'from above'}. Set by moving the camera.`) : '') + row(HEIGHTS.map(([n]) => shotTile('height', n, n, high === n)).join('')) + from(all ? `Eye level is the middle of everyone’s eyes, ${eyes.toFixed(2)} m up. To match one person, frame on them.` : thing2 ? `Eye level is level with ${esc(who())}, ${eyes.toFixed(2)} m up.` : `Eye level is level with ${esc(whose(who()))} eyes, ${eyes.toFixed(2)} m up.`) }),
    f('place', 'Place', metres(camAt().pos), exact(camAt().pos), { group: 1 }), f('turn', 'Turn', `${a.turn}°, tilt ${a.tilt}°${cam.lean ? `, lean ${cam.lean}°` : ''}`, nums([['turnto', 'Turn', a.turn, 'Turn, in degrees', '', 1], ['tilt', 'Tilt', a.tilt, 'Tilt, in degrees', '', 1], ['lean', 'Lean', cam.lean, 'Lean, in degrees', '', 1]])),
    f('lens', 'Lens', `${mm} mm, ${lensKind(mm)}`, '', { group: 1, pics: () => `<div class="lenshead"><label><input type="number" id="lens" min="8" max="300" value="${mm}" aria-label="Lens in millimetres"> mm</label><span>${lensKind(mm)}</span></div>${lensBox(true)}${besides(lensMore())}`, differs: mm !== S.plan.mm && planned(S.plan.mm + ' mm', 'planlens') }),
    f('move', 'Movement', mv, '', { icon: 'mv_' + cam.move, pics: () => moveBox(true) + (moveMore() ? besides(moveMore()) : ''), differs: !planMove && planned(S.plan.move.toLowerCase(), 'planmove') }),
    cam.keys.length > 1 && !(markOnly() && t > cam.keys.at(-1).at - 0.02) && f('ease', 'Easing', easeNow() ? easeOf(easeNow())[1] : `As the move`, '', { art: curve((easeNow() || cam.ease) === 'stops' ? steps2 : easeOf(easeNow() || cam.ease)[3]), pics: easeBox }),
    f('shake', 'Shake', { '': 'None', little: 'A little, handheld', lot: 'A lot, handheld' }[shakeIs], seg('shakeby', [['', 'None'], ['little', 'A little'], ['lot', 'A lot']], shakeIs)),
    f('length', 'Length', `${SEC()} s`, `<div class="stepper">${ib('minus', 'Shorter', '', `data-do="camsec" data-v="${Math.max(0.5, SEC() - 0.25)}"`)}<label><input type="number" id="csec" data-set="cam.sec" step="0.25" min="0.5" max="15" value="${SEC()}" aria-label="Seconds"> s</label>${ib('plus', 'Longer', '', `data-do="camsec" data-v="${Math.min(15, SEC() + 0.25)}"`)}</div>`, { differs: SEC() !== S.plan.sec && planned(`${S.plan.sec} s`, 'plansec') }),
  ].filter(Boolean);
}
let unfolded = '';
const menuOf = (x) => `<div class="toppop ${x.pics ? '' : 'small'}">${x.pics ? x.pics() : `<div class="extras">${x.ctl}</div>`}</div>`;
/** Whether the selected element is no longer as the scene or the set has it. */
const freshOf = () => start(now.src ?? blank(), now.scene);
function changedFrom() {
  const c = S.cast[sel], x = S.parts[sel], j = JSON.stringify; if (ofCamera()) return false; if (c) return j(c.marks) !== j(c.first) || Boolean(c.k && c.k.some((v) => Math.abs(v - 1) > 0.001)); if (isPart(sel)) return Boolean(x) && j([x.d, x.turn, x.k]) !== '[[0,0,0],0,[1,1,1]]';
  const f = freshOf(), bare = ({ scope: _, ...o } = {}) => j(o); return sel === 'mood' ? bare(f.mood) !== bare(S.mood) : sel === 'sun' ? bare(f.sun) !== bare(S.sun) : Boolean(f.lights?.[sel] && bare(f.lights[sel]) !== bare(S.lights[sel]));
}
/** The timeline of the camera step: what one can do stands in a bar above it, the rows are only names and marks. */
function camTime(ticks, sec, lane) {
  const id = rowOf(), marks = id ? marksOf(id) : [], on = marks.some((m) => Math.abs(m.at - t) < 0.02), cam = id === 'cam', lab = (i, words, does, v = '', more = '') => `<button class="act" data-do="${does}" data-v="${v}" ${more}>${icon(i)}<span>${words}</span></button>`;
  const bar = `<div class="timebar" role="toolbar" aria-label="Actions of the timeline"><span>${ib('tostart', 'To the start', 'Home', 'data-do="go" data-v="0"')}${ib('premark', 'Mark before', '', `data-do="tomark" data-v="-1" ${marks.length ? '' : 'disabled'}`)}${ib(playing ? 'pause' : 'play', playing ? 'Pause' : 'Play', 'Space', 'data-do="play"')}${ib('nextmark', 'Next mark', '', `data-do="tomark" data-v="1" ${marks.length ? '' : 'disabled'}`)}<b id="clock"></b></span><span>${lab('diamond', on ? 'Remove mark' : 'Add mark', 'mark', '', `data-id="${id}" ${!id || (on && marks.length < 2) ? `disabled title="${id ? 'The first mark stays' : `${esc(nameOf(sel))} does not change during the shot`}"` : ''}`)}</span>${cam ? `<span>${lab('path', 'Draw', 'drawpath', '', 'title="Draw a move in the set"')}<button class="act" data-do="rec" title="Record a move by hand"><i class="dot"></i><span>Record</span></button></span>` : ''}</div>`;
  const ruler = `<span></span><div class="lane ruler" data-lane="">${ticks.map((s) => `<i class="tick" style="left:${clamp(X(s), 0.8, 99)}%">${s}</i>`).join('')}${sec !== S.plan.sec ? `<button class="planend" data-do="plansec" style="left:${X(S.plan.sec)}%" aria-label="The plan says ${S.plan.sec} s. Use it"></button>` : ''}<span class="after" style="left:${X(sec)}%"></span><button class="endmark" data-end="1" style="left:${X(sec)}%" aria-label="End, at ${sec} s. Drag to make the shot longer or shorter"></button><span class="head"></span></div>`;
  const rows = ['cam', ...there().map(([x]) => x)].map((x) => `<div class="trow ${x === id ? 'mine' : ''}"><button class="name" data-do="select" data-id="${x}" aria-pressed="${x === id}">${esc(nameOf(x))}</button>${lane(x, marksOf(x).map((m, i) => `<button class="mark ${Math.abs(m.at - t) < 0.02 ? 'on' : ''} ${x === 'cam' && cam && marks.length > 1 && (whole || Math.abs(m.at - t) < 0.02) ? 'sel' : ''}" data-mark="${i}" style="left:${X(m.at * sec)}%" aria-label="${esc(nameOf(x))}, mark at ${(m.at * sec).toFixed(1)} s"></button>`).join(''))}</div>`).join('');
  return bar + ruler + rows + (S.lines.length ? `<div class="trow"><span class="name">Lines</span>${lane('lines', S.lines.map((l) => `<button class="speech ${l.on ? '' : 'no'} ${l.id === sel ? 'on' : ''} ${l.on && l.at + lineLong(l) > sec + 0.05 ? 'bad' : ''}" data-line="${l.id}" style="left:${X(l.at)}%;width:${X(lineLong(l))}%" title="${esc(l.text)}">${esc(l.text)}</button>`).join(''))}</div>` : '');
}
function camPanel() {
  const cam = ofCamera(), c = S.cast[sel], one = markOnly(), own = S.lines.some((x) => x.id === sel) || S.moments.some((x) => x.id === sel), moves = moving(), ic = cam ? 'camera' : { mood: 'mood', sun: 'sun' }[sel] ?? (S.lights[sel] ? 'light' : 'wall');
  const list = c?.gone || c?.lost || S.out.includes(sel) || own ? [] : fieldsOf().filter((x) => !one || ['size', 'side', 'height', 'place', 'turn', 'lens', 'ease'].includes(x.id)), off = c?.gone || S.out.includes(sel) ? 'Hidden in this shot. Its eye in the list shows it again.' : sel === 'sun' && !S.sun.on ? 'Off. Its eye in the list switches it on.' : '';
  const head = `<div class="whohead">${c ? face(sel, c) : icon(ic)}<h2>${esc(sel === 'mood' ? 'Mood of the light' : cam ? `Camera ${S.i + 1}` : nameOf(sel))}</h2>${!own && changedFrom() ? btn('Reset', 'resetel', '', 'link') : ''}</div>`;
  const news = cam || reach || S.failed === 'approve' || c?.lost ? camNews() : '', diffs = cam && !one ? planDiffs() : [];
  const line = (x) => {
    const dia = moves[x.id] ? diamond(x.name) : '<i></i>', plan = x.differs ? `<small>${x.differs}</small>` : '', open = unfolded === x.id;
    return `<div class="unf ${x.group ? 'gap' : ''} ${open ? 'open' : ''}"><div class="unfhead"><button data-do="unfold" data-v="${x.id}" aria-expanded="${open}"><span>${x.name}</span><b>${x.art ?? ''}${esc(x.value)}</b>${icon('down')}</button>${dia}</div>${plan}${open ? `<div class="unfbody">${menuOf(x)}</div>` : ''}</div>`; };
  const ks = S.cam.keys, which = one ? `<div class="which"><p><b>Mark ${ks.findIndex((k) => Math.abs(k.at - t) < 0.02) + 1} of ${ks.length}</b>Only this moment changes.</p>${btn('Whole move', 'scope', 'whole', 'link')}</div>` : '';
  return `${head}${which}${own ? inspector() : ''}${off ? `<p class="note">${off}</p>` : ''}${list.length ? `<div class="unfs">${list.map(line).join('')}</div>` : ''}${diffs.length ? `<div class="offplan"><p>Not as planned: ${diffs.map(([n]) => n.toLowerCase()).join(', ')}.</p>${btn('Update the plan…', 'pop', 'toplan', 'link')}</div>` : ''}${cam && !one ? btn('What the models are told', 'pop', 'told', 'link told') : ''}${news}`;
}
/** Under the picture, so the picture itself stays clean. */
const camUnder = () => { const n = S.cams.length, ok = S.ok?.i === S.i ? (camState() === 'done' ? ', approved' : ', approve it again') : ''; return rec ? '' : `<div class="modes">${ib('turn', `Drag goes around ${who()}`, '', 'data-do="drag" data-v="around"', drag === 'around')}${ib('look', 'Drag looks around', '', 'data-do="drag" data-v="look"', drag === 'look')}${ib('slide', 'Drag slides', '', 'data-do="drag" data-v="slide"', drag === 'slide')}</div><div class="under"><span>Camera ${S.i + 1}${n > 1 ? ` of ${n}` : ''}${ok}</span>${n > 1 ? ib('prev', 'The one before', '', `data-do="version" data-v="cam:-1" ${S.i ? '' : 'disabled'}`) + ib('next', 'The next one', '', `data-do="version" data-v="cam:1" ${S.i < n - 1 ? '' : 'disabled'}`) : ''}${ib('swap', main === 'cam' ? 'Back to the set' : 'Enlarge the picture', 'C', 'data-do="swap"', main === 'cam')}${ib('dots', 'More for this camera', '', 'data-do="pop" data-v="more"')}</div>`; };
/** Everything in the scene, in groups. Click selects, double click goes there, the button at the end takes out or switches. */
let listOpen = innerWidth > 900, over = ''; const shut = new Set(['car', 'landing']);
const LAMP_PARTS = ['light.tube', 'landing.light'];
function sceneList() {
  const mine = (id) => sel === id || (id === 'cam' && sel === 'look'), line = (id, ic, end = '', cls = '') => `<li class="${cls}" data-over="${id}" data-name="${esc(nameOf(id).toLowerCase())}"><button data-do="select" data-id="${id}" aria-pressed="${mine(id)}">${icon(ic)}<span>${id === 'mood' ? 'Mood' : esc(nameOf(id))}</span></button>${end}</li>`;
  const eye = (id, on, does, off, back) => `<button class="eye ${on ? 'quiet' : ''}" data-do="${does}" data-id="${id}" aria-label="${esc(nameOf(id))}: ${on ? off : back}" title="${on ? off : back}">${icon(on ? 'look' : 'off')}</button>`;
  const group = (id, name, rows, more = '') => rows.length ? `<section><div class="grouphead"><button data-do="fold" data-v="${id}" aria-expanded="${!shut.has(id)}">${icon('down')}<b>${esc(name)}</b><small>${more || rows.length}</small></button></div>${shut.has(id) ? '' : `<ul>${rows.join('')}</ul>`}</section>` : '';
  const cast = (kind) => Object.entries(S.cast).filter(([, c]) => c.kind === kind && !c.never).map(([id, c]) => line(id, kind, eye(id, !c.gone, 'takeout', 'Hide in this shot', 'Show'), c.gone ? 'dim' : ''));
  const parts = (landing) => S.room === 'lift' ? set.filter((o) => !LAMP_PARTS.includes(o.id) && o.id.startsWith('landing') === landing).map((o) => line(o.id, /wall|roof|ceiling|floor\./.test(o.id) ? 'wall' : 'thing', eye(o.id, !S.out.includes(o.id), S.out.includes(o.id) ? 'back' : 'out', 'Hide in this shot', 'Show'), S.out.includes(o.id) ? 'dim' : '')) : [];
  const lights = [line('mood', 'mood', `<span class="is">${esc(S.mood.name)}</span>`), line('sun', 'sun', eye('sun', S.sun.on, 'power', 'Switch off', 'Switch on'), S.sun.on ? '' : 'dim'), ...Object.keys(S.lights).map((id) => line(id, 'light', eye(id, S.lights[id].on, 'power', 'Switch off', 'Switch on'), S.lights[id].on ? '' : 'dim'))];
  const taken = (landing) => { const n = S.out.filter((id) => id.startsWith('landing') === landing).length; return n ? `${n} hidden` : ''; };
  return `<div class="listhead"><h2>In the scene</h2>${ib('plus', 'Add a person or a thing', '', 'data-do="pop" data-v="add"')}${innerWidth > 820 ? ib('fold', 'Hide this list', '', 'data-do="listing"') : ''}</div><input type="search" id="findpart" placeholder="Find" aria-label="Find in the scene"><div class="listbody"><ul>${line('cam', 'camera')}</ul>${group('people', 'People', cast('person'))}${group('things', 'Things', cast('thing'))}${group('light', 'Light', lights)}${group('car', 'Lift car', parts(false), taken(false))}${group('landing', 'Landing', parts(true), taken(true))}</div>`;
}
/** What is typed in Find shows its matches from folded groups too. */
const filterList = (box) => { const q = box.querySelector('#findpart')?.value.trim().toLowerCase() ?? ''; if (q && shut.size) { shut.clear(); dirty = true; } box.querySelectorAll('[data-name]').forEach((x) => { x.hidden = Boolean(q) && !x.dataset.name.includes(q); }); box.querySelectorAll('section').forEach((x) => { x.hidden = Boolean(q) && !x.querySelector('li:not([hidden])'); }); };
function drawList(ready) {
  const el = $('slotlist'), on = ready && !rec && !cmp && listOpen && innerWidth > 820; if (document.body.classList.contains('listed') !== on) { document.body.classList.toggle('listed', on); arrange(); }
  const html = on ? sceneList() : ''; if (el.was === html) return; const q = el.querySelector('#findpart')?.value ?? '', typing = el.contains(document.activeElement) && document.activeElement.id === 'findpart', y = el.querySelector('.listbody')?.scrollTop ?? 0;
  const at = el.contains(document.activeElement) ? document.activeElement.dataset : {}, back = at.do ? `[data-do="${at.do}"]${at.id ? `[data-id="${CSS.escape(at.id)}"]` : ''}${at.v ? `[data-v="${CSS.escape(at.v)}"]` : ''}` : '';
  el.innerHTML = el.was = html; if (!on) return; el.querySelector('#findpart').value = q; el.querySelector('.listbody').scrollTop = y; if (typing) el.querySelector('#findpart').focus(); else if (back) el.querySelector(back)?.focus({ preventScroll: true }); if (q) filterList(el);
}
document.addEventListener('input', (e) => { if (e.target.id === 'findpart') filterList(e.target.closest('#slotlist,#pop')); });
document.addEventListener('pointerover', (e) => { const id = e.target.closest?.('[data-over]')?.dataset.over ?? ''; if (id !== over) { over = id; dirty = true; } });
$('slotlist').addEventListener('dblclick', (e) => { if (e.target.closest('[data-do=select]')) act.find(); });
function setTools() {
  if (rec || cmp) return ''; const mv = canMove(sel), tr = canTurn(sel);
  const g = main === 'cam' ? [[ib('plus', 'Closer', '', 'data-do="closer" data-v="0.88"'), ib('minus', 'Further away', '', 'data-do="closer" data-v="1.14"')], [ib('swap', 'Back to the set', 'C', 'data-do="swap"')]]
    : [[ib('move', `Move ${nameOf(sel)}`, 'W', `data-do="tool" data-v="move" ${mv ? '' : 'disabled'}`, tool === 'move' && mv), ib('turn', `Turn ${nameOf(sel)}`, 'E', `data-do="tool" data-v="turn" ${tr ? '' : 'disabled'}`, tool === 'turn' && tr)], [ib('around', 'From the corner', '1', 'data-do="view" data-v="around"'), ib('above', 'From above', '2', 'data-do="view" data-v="above"'), ib('side', 'From the side', '3', 'data-do="view" data-v="side"'), ib('find', `Go to ${nameOf(sel)}`, 'F', 'data-do="find"')], [ib('fromeye', 'Put the camera where I look from', '', 'data-do="fromview"')], [ib('tag', 'Names', '', 'data-do="names"', names), ib('grid', 'Thirds in the picture', '', 'data-do="thirds"', thirds)], [ib('openset', 'Open the 3D set', '', 'data-do="fake" data-v="In the app, this opens the 3D set itself, to change walls and things for every shot."')]];
  const tab = listOpen && innerWidth > 820 ? '' : `<button class="listtab" ${innerWidth > 820 ? 'data-do="listing"' : 'data-do="pop" data-v="parts"'} aria-label="Show what is in the scene">${icon('list')}<span class="tip">What is in the scene</span></button>`;
  return `${tab}<div id="tools" role="toolbar" aria-label="Tools of the set">${g.map((x) => `<span>${x.join('')}</span>`).join('')}</div>`;
}
const camNext = () => S.stage !== 'ready' || rec ? '' : btn(`${icon('plus')}Try another`, 'pop', 'tryother', 'quiet') + (S.ok?.i === S.i && camState() === 'done' ? btn('Go to the frame', 'step', 'frame', 'main') : btn('Approve, go to the frame', 'approve', '', 'main'));
function camUi() {
  const on = step === 'camera'; $('protoname').textContent = `Prototype: ${step[0].toUpperCase() + step.slice(1)}`; document.querySelectorAll('[data-try]').forEach((e) => { e.hidden = e.dataset.try !== (['camera', 'frame'].includes(step) ? step : 'plan'); });
  const ready = on && S.stage === 'ready';
  
  putHtml('slotset', ready ? setTools() : ''); drawList(ready); putHtml('slotpic', ready ? camUnder() : ''); if (on) putHtml('next', camNext());
}
Object.assign(POPS, {
  told: () => `<div class="toppop told2"><h2>What the models are told</h2><p><b>Picture model</b>Gets the camera’s picture and has to match it. It needs no words for where the camera stands.</p><p><b>Video model</b>Gets the finished picture and these words:</p><blockquote>${esc(toldWords())}</blockquote><p class="note">The words are measured from the camera as it stands now. Move it by hand and they change with it.</p></div>`,
  tryother: () => `<h3>Add a camera</h3>${row(Object.keys(TRIES).filter((n) => n !== 'Over the shoulder' || there().some(([, c]) => c.kind === 'person')).map((n) => `<button class="opt" data-do="addcam" data-v="${n}"><i style="background-image:url(${tryOut('try', n)})"></i><span>${n}</span></button>`).join(''))}<div class="chips">${btn('A copy of this one', 'addcam', '')}${S.sketches.length ? btn('From the sketch', 'fromsketch') : ''}</div><p class="note">Camera ${S.i + 1} stays as it is.</p>`,
  toplan: () => { const d = planDiffs(), x = planText(); return d.length ? `<div class="toppop toplan"><h2>Update the plan</h2><table><tbody>${d.map(([n, from, to]) => `<tr><th scope="row">${n}</th><td>${esc(from)}</td><td>${esc(to)}</td></tr>`).join('')}</tbody></table><label for="newplan">What happens</label><textarea id="newplan" rows="5">${esc(x.text)}</textarea><p class="note">${x.from ? `“${esc(x.from)}” became “${esc(x.to)}”. Check the rest: the picture and video models read this text.` : 'The picture and video models read this text. Check that it fits the camera.'}${S.cams.length > 1 ? ' Your other cameras stay as they are.' : ''}</p><div class="chips">${btn('Update the plan', 'toplan', '', 'main')}${btn('Cancel', 'close')}</div></div>` : ''; },
  parts: () => `<div class="sheetlist">${sceneList()}</div>`,
});
{ const add = POPS.add, more = POPS.more; POPS.add = () => step !== 'camera' ? add() : `<h3>From the film</h3>${Object.values(S.cast).some((c) => c.name === 'Tomas') ? '' : item('Tomas', 'add', 'Tomas')}${Object.entries(S.cast).filter(([, c]) => c.gone && !c.never).map(([id, c]) => item(`Put back: ${esc(c.name)}`, 'takeout', '', `data-id="${id}"`)).join('')}<h3>Only for this shot</h3>${item('A person', 'add', 'person')}${item('A thing', 'add', 'thing')}<h3>For every shot here</h3>${item('Add something to the set…', 'pop', 'extend')}`;
  POPS.more = () => `${step === 'camera' && S.stage === 'ready' ? `${item('Compare', 'compare', '', pictures().length > 1 ? '' : 'disabled')}${item('Full screen', 'full')}${S.cams.length > 1 ? item('Delete this camera', 'delcam') : ''}<hr>` : ''}${more()}`; }
Object.assign(act, {
  blur: (b) => change(() => { S.cam.blur = b.dataset.v; }), keep: (b) => change(() => { S.cam.keep = b.dataset.v; const a = camAt(); place(V(a.pos), headOf({ ...castAt(b.dataset.v), id: b.dataset.v })); }),
  putx: (b) => change(() => putX(b.dataset.v)), both: () => change(showBoth), camsec: (b) => change(() => { S.cam.sec = Number(b.dataset.v); }), lamps: (b) => { sel = 'mood'; reaching(); change(() => { S.mood.lamps = b.dataset.v; }); },
  toplan: () => { const text = $('newplan').value.trim(), d = planDiffs(); pop = null; change(() => { for (const [, , to, k, v] of d) S.plan[k] = v ?? to; if (text) S.plan.text = text; S.cam.planKey = planKey(S.plan); }); toast('The plan now says what this camera does. Undo brings the old one back.'); },
  setmove: (b) => { tryMove = null; change(() => setMove(b.dataset.v)); if (S.cam.keys.length > 1) { t = 0; playing = true; } }, keepsize: (b) => { keepSize = Boolean(b.dataset.v); dirty = true; }, unfold: (b) => { unfolded = unfolded === b.dataset.v ? '' : b.dataset.v; dirty = true; },
  tomark: (b) => { const d = Number(b.dataset.v), id = rowOf(); if (!id) return; const at = marksOf(id).map((m) => m.at), list = d > 0 ? at.filter((x) => x > t + 0.01) : at.filter((x) => x < t - 0.01).reverse(); playing = false; t = list[0] ?? (d > 0 ? at[0] : at.at(-1)); whole = !(id === 'cam' && at.length > 1); dirty = true; },
  resetel: () => { const id = sel, x = S.parts[id]; reaching(); change(() => { if (S.cast[id]) { S.cast[id].marks = copy(S.cast[id].first); delete S.cast[id].k; } else if (isPart(id)) { if (x?.scope === 'all') S.parts[id] = { ...copy(partOf()), scope: 'all' }; else delete S.parts[id]; } else { const f = freshOf(); if (id === 'sun') S.sun = f.sun; else if (id === 'mood') S.mood = { ...f.mood, scope: S.mood.scope }; else S.lights[id] = { ...f.lights[id], scope: S.lights[id].scope }; } }); toast(`${nameOf(id)} is reset.`); },
  listing: () => { listOpen = !listOpen; dirty = true; }, fold: (b) => { const { v } = b.dataset; if (!shut.delete(v)) shut.add(v); dirty = true; },
  shakeby: (b) => change(() => { S.cam.shake = b.dataset.v; }),
  delcam: () => { pop = null; const n = S.i + 1; change(() => { const ok = S.ok?.i; S.cams.splice(S.i, 1); if (ok === S.i) S.ok = null; else if (ok > S.i) S.ok.i -= 1; S.i = Math.min(S.i, S.cams.length - 1); S.cam = copy(S.cams[S.i]); }); toast(`Camera ${n} is deleted. Undo brings it back.`); },
  cset: (b) => { const [k, ...rest] = b.dataset.v.split(':'), v = rest.join(':'); if (k === 'mood') { sel = 'mood'; reaching(); } if (['stance', 'faces'].includes(k)) reaching(); change(() => APPLY[k](v)); },
  addcam: (b) => { const v = b.dataset.v; pop = null; change(() => newVersion(v ? () => { pose(); APPLY.try(v); } : undefined)); toast(`Camera ${S.i + 1} is new. Camera ${S.i} stays as it is.`); },
});
{ const openPop = act.pop; act.pop = (b) => { const v = b.dataset.v; openPop(b); if (step === 'camera' && ofCamera() && v.startsWith('top:')) sel = 'cam'; if (v === 'light') dirty = true; }; const full = act.full; act.full = () => { pop = null; if (step === 'camera') main = document.body.classList.contains('full') ? 'set' : 'cam'; full(); }; const draws = act.drawpath, records = act.rec; act.drawpath = (b) => { pop = null; draws(b); }; act.rec = (b) => { pop = null; records(b); }; }
addEventListener('pointerdown', () => { pressed = true; }, true); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { pressed = false; if (step === 'camera') dirty = true; }, true);
for (const id of ['slotset', 'slotpic']) new ResizeObserver(() => arrange()).observe($(id));

// ---- Recording a move by hand: get ready, count down, record, look at it ------------------------------------------
let recPace = 0.5;
/** The camera glides after the hand instead of copying it, and keeps its subject in view if asked to. */
function recStep(dt) {
  const g = rec.goal; if (rec.aim) g.look = chest().toArray(); g.pos[1] = Math.max(0.15, g.pos[1]); const k = 1 - Math.exp(-dt * 5), to = (a, b) => a.map((v, i) => v + (b[i] - v) * k); rec.now = { pos: to(rec.now.pos, g.pos), look: to(rec.now.look, g.look) };
  if (rec.step === 'count') { const was = Math.ceil(rec.left); rec.left -= dt; if (rec.left <= 0) { rec.step = 'on'; t = rec.from; } if (Math.ceil(rec.left) !== was) dirty = true; return; }
  if (rec.step !== 'on') return; rec.path.push({ at: t, ...copy(rec.now) }); t = Math.min(1, t + dt / SEC() * rec.pace); clock(); if (t >= 1) { rec.path.push({ at: 1, ...copy(rec.now) }); recDone(); }
}
function recDone() {
  held.clear(); if (t - rec.from < 0.03) return act[rec.past.length ? 'recundo' : 'recagain']();
  if (rec.old && t < 0.97) { const end = rec.path.at(-1), was = rec.old.reduce((a, b) => Math.abs(b.at - t) < Math.abs(a.at - t) ? b : a), d = (f) => end[f].map((v, x) => v - was[f][x]), dp = d('pos'), dl = d('look'); for (const p of rec.old.filter((q) => q.at > t + 0.01)) { const w = bell((p.at - t) * 1.2); rec.path.push({ at: p.at, pos: p.pos.map((v, x) => v + dp[x] * w), look: p.look.map((v, x) => v + dl[x] * w) }); } }
  rec.old = null; if (rec.cur === undefined) rec.cur = rec.tapes.length; rebuild(); rec.step = 'review'; stash(); rec.cut = undefined; rec.filmDue = 0; rec.rest = 0; t = 0; playing = true; dirty = true; }
/** Fewer marks, each the average of what was filmed around it: the hand's shaking goes, the way stays. */
function steadied(path, how) {
  const end = path.at(-1).at, n = { raw: 13, steady: 5, very: 3 }[how], wide = { raw: 0.01, steady: 0.09, very: 0.16 }[how] * end;
  return Array.from({ length: n }, (_, i) => { const at = i / (n - 1) * end, edge = Math.min(at, end - at), near = path.filter((p) => Math.abs(p.at - at) <= Math.min(wide, edge)), list = near.length ? near : [path.reduce((a, b) => Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a)], mean = (f) => list[0][f].map((_, x) => round(list.reduce((a, p) => a + p[f][x], 0) / list.length, 3)); return { at: round(at, 3), pos: mean('pos'), look: mean('look') }; });
}
/** Three ways to film a move, each over the whole window: only the button; the camera moved on a map; a strip of pictures that can be filmed again from any point. */
const FILM = 12;
function filmed(at, c) { const i = Math.min(FILM - 1, Math.floor(at * FILM + 0.001)); if (rec.filmAt === i) return; rec.filmAt = i; const big = snap(now, at, { ...S.cam, move: 'still', keys: [{ at: 0, ...copy({ pos: c.pos, look: c.look }) }] }), s = document.createElement('canvas'); s.width = 240; s.height = 135; s.getContext('2d').drawImage(big, 0, 0, 240, 135); rec.film[i] = s.toDataURL('image/jpeg', 0.75); dirty = true; }
const stepTo = (at) => { settle(); playing = false; t = clamp(at, 0, 1); rec.cut = t; dirty = true; };
function recUi() {
  const el = $('recui'); el.hidden = !rec; if (!rec) { el.was = ''; return; }
  const st = rec.step, on = st === 'on', ready = st === 'ready', review = st === 'review', whom = lead() === 'all' ? 'everyone' : esc(who()), touch = innerWidth <= 820;
  const set = (k, list, v) => `<span class="seg" role="group">${list.map(([x, l]) => `<button data-do="recset" data-v="${k}:${x}" aria-pressed="${String(x) === String(v)}">${l}</button>`).join('')}</span>`;
  const sec = (v) => (v * SEC()).toFixed(1), paused = review && rec.cut !== undefined, big = `<button class="recbig ${on ? 'on' : ''}" data-do="recgo" aria-label="${on ? 'Stop' : paused ? `Record again from ${sec(t)} seconds` : review ? 'Record again' : 'Record'}"><i></i></button>`;
  const grp = (l, x) => `<div class="ogrp"><span>${l}</span>${x}</div>`, looks = grp('Camera looks', set('aim', [[1, `At ${whom}`], [0, 'Freely']], rec.aim ? 1 : 0)), plays = grp('Scene plays', set('pace', [[1, 'Normal'], [0.5, 'Half'], [0.25, 'Quarter']], rec.pace)), keysBtn = `<button class="quiet2" data-do="reckeys" aria-pressed="${Boolean(rec.help)}">${touch ? 'Help' : 'Keys'}</button>`;
  const fixing = grp('Steadiness', set('steady', [['raw', 'As filmed'], ['steady', 'Steady'], ['very', 'Very steady']], rec.steady));
  const undo = `<button class="quiet2" data-do="recundo" ${rec.past.length ? '' : 'disabled'}>Undo</button>`, many = rec.tapes.length > 1, use = `<button class="usebtn" data-do="recstop" data-v="keep">${many ? `Use recording ${rec.cur + 1}` : 'Use this move'}</button>`, out = on ? '' : st === 'count' ? `<button class="quiet2" data-do="${rec.past.length ? 'recundo' : 'recagain'}">Cancel</button>` : ready && rec.tapes.length ? '<button class="quiet2" data-do="recback">Back</button>' : `<button class="quiet2" data-do="recstop" data-v="">${review ? many ? 'Discard all' : 'Discard' : 'Cancel'}</button>`;
  const tapes = `<div class="ogrp tapes"><span>Recordings</span><div><div class="reels">${rec.tapes.map((x, i) => `<button class="tape" data-do="rectape" data-v="${i}" aria-pressed="${i === rec.cur}" aria-label="Recording ${i + 1}">${(i === rec.cur ? rec : x).film[6] ? `<img src="${(i === rec.cur ? rec : x).film[6]}" alt="">` : ''}<b>${i + 1}</b></button>`).join('')}</div><button class="newtape" data-do="recnew">${icon('plus')}Record another</button></div></div>`;
  const count = st === 'count' ? `<b class="count">${Math.ceil(rec.left)}</b>` : '', row = (k, l) => `<dt>${k.map((x) => `<kbd>${x}</kbd>`).join('')}</dt><dd>${l}</dd>`, turn = rec.aim ? `Go around ${whom}` : 'Look around';
  const help = rec.help && (ready || review) ? `<div class="keys"><dl>${touch ? row(['Drag'], turn) + row(['Pinch'], 'Closer, further') : (review ? row(['Space'], 'Play, pause') + row(['←', '→'], 'Step through the move') : '') + row(['W', 'A', 'S', 'D'], 'Move') + row(['Q', 'E'], 'Lower, higher') + row(['Drag'], turn) + row(['Scroll'], 'Closer, further') + (review && many ? row(['1', '2'], 'Switch recording') : '') + (review ? row(['⌘', 'Z'], 'Undo') : row(['Space'], 'Record, stop'))}</dl></div>` : '';
  const strip = `<div class="cells" data-do="recstrip" role="slider" tabindex="0" aria-label="Moment of the move" aria-valuemin="0" aria-valuemax="${SEC()}" aria-valuenow="${sec(rec.cut ?? 0)}">${Array.from({ length: FILM }, (_, i) => `<span>${rec.film[i] ? `<img src="${rec.film[i]}" alt="" draggable="false">` : ''}</span>`).join('')}${rec.fixes.map((f) => `<i class="fixed" style="left:${f.at * 100}%"></i>`).join('')}<i class="ph"></i></div>`;
  const say = on ? `<span id="rectime"></span>${rec.old ? ' Stop when it is right again. The rest stays.' : ''}` : paused ? `<b>${sec(t)} s</b> Drag the picture to correct it here, or press red to record again from here.` : `Something wrong? Drag the picture right there. It pauses and the move follows.`;

  const foot = review ? `<div class="foot f2"><div class="ftop">${tapes}${fixing}<div class="ends3">${keysBtn + undo + out + use}</div></div><div class="ffilm">${big}<button class="playbig" data-do="play" aria-label="${playing ? 'Pause' : 'Play'}">${icon(playing ? 'pause' : 'play')}</button><div class="reelbox">${strip}<p>${say}</p></div></div></div>` : `<div class="foot f1"><div class="fsets">${ready ? looks + plays : ''}</div>${big}<div class="ends3">${on ? `<p class="say">${say}</p>` : (ready ? keysBtn : '') + out}</div></div>`;
  const html = count + help + foot;
  el.dataset.step = st; el.classList.toggle('filming', on || st === 'count');
  if (el.was !== html) { const f = el.contains(document.activeElement) ? document.activeElement.dataset : null, d = f?.do, v = f?.v; const along = el.querySelector('.reels')?.scrollLeft ?? 0; el.innerHTML = el.was = html; const reels = el.querySelector('.reels'), chosen = reels?.querySelector('[aria-pressed=true]'); if (chosen) { const x = chosen.offsetLeft - reels.offsetLeft; reels.scrollLeft = clamp(along, x + chosen.offsetWidth + 4 - reels.clientWidth, x - 2); } if (d) (el.querySelector(`[data-do="${d}"][data-v="${v}"]`) ?? el.querySelector(`[data-do="${d}"]`))?.focus({ preventScroll: true }); }
  if (on && $('rectime')) $('rectime').textContent = `${(t * SEC()).toFixed(1)} of ${SEC()} s`; el.style.setProperty('--p', on || review ? t : st === 'count' ? rec.from : 0); const tall2 = el.querySelector('.foot').offsetHeight; if (el.footed !== tall2) { el.footed = tall2; arrange(); }
}
let onStrip = null; const stripAt = (e) => { const b = document.querySelector('#recui .cells').getBoundingClientRect(); stepTo((e.clientX - b.left) / b.width); };
addEventListener('pointermove', (e) => { if (onStrip === e.pointerId && rec?.step === 'review') stripAt(e); }); $('vcam').addEventListener('pointerdown', hold); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { onStrip = null; settle(); });

document.addEventListener('pointerdown', (e) => { if (rec?.step === 'review' && e.target.closest?.('#recui .cells')) { e.preventDefault(); onStrip = e.pointerId; stripAt(e); return; } });


/** Two fingers on the picture go closer or further away. */
const fingers = new Map(); let apart = 0;
$('vcam').addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') fingers.set(e.pointerId, [e.clientX, e.clientY]); apart = 0; });
addEventListener('pointermove', (e) => { if (!fingers.has(e.pointerId)) return; fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size !== 2 || (rec && !flies())) return; const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (apart) dolly(clamp(apart / d, 0.9, 1.1)); apart = d; });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, (e) => { fingers.delete(e.pointerId); apart = 0; });


// ==== FRAME ==========================================================================================
// One frame large. The panel belongs to what is selected in the lists below: a frame, or the tile for a new one.
const asksFrame = new URLSearchParams(location.search).get('frame'); let wipe = null, frWas = '', frSeen = '';
const PIC_LIMIT = [4, 4, 1], PIC_OF = { Mara: 'mara.jpg', Tomas: 'tomas.jpg', ...PLACE_PIC, 'Film look': 'corridor.jpg' };
const GRADES = ['none', 'brightness(.8) contrast(1.2) saturate(.55)', 'sepia(.4) brightness(1.12) saturate(1.25)', 'brightness(1.25) contrast(.9) hue-rotate(-14deg)', 'contrast(1.35) saturate(.25)'];
const loadPic = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; });
const camPics = new Map(), camPic = (end = S.tab) => { if (S.stage !== 'ready') return ''; const k = now.id + end + camKey(S.cam) + JSON.stringify(S.out); if (!camPics.has(k)) { if (camPics.size > 30) camPics.clear(); camPics.set(k, snap(now, end === 'end' ? 1 : 0).toDataURL('image/jpeg', 0.88)); } return camPics.get(k); };
/** Stands in for the picture model: the film's real frame (or the camera's picture), graded, and touched where a note is. */
function actedOut(img, { grade = 0, zoom = 1, marks = [] } = {}) {
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 1120; c.height = 630; const w = img.width / zoom, h = w * 9 / 16; x.filter = GRADES[grade % GRADES.length]; x.drawImage(img, (img.width - w) * 0.25, (img.height - h) * 0.25, w, h, 0, 0, 1120, 630); x.filter = 'none';
  for (const m of marks) { const [mx, my] = [m.x * 1120, m.y * 630], g = x.createRadialGradient(mx, my, 0, mx, my, 110); g.addColorStop(0, '#ffd9a0cc'); g.addColorStop(1, '#ffd9a000'); x.globalCompositeOperation = 'soft-light'; x.fillStyle = g; x.fillRect(0, 0, 1120, 630); x.fillRect(0, 0, 1120, 630); x.globalCompositeOperation = 'source-over'; } return c.toDataURL('image/jpeg', 0.9);
}
const isNew = () => now.fr === 'new' || !S.frames[S.tab].length, shown = () => isNew() ? undefined : frameNow();
const isFilmed = () => now.id === 'Vun4RW-pnl-2';
function addFrames(tab, list) { S.frames[tab].push(...list); S.f[tab] = S.frames[tab].length - 1; S.frameOk = false; }
function makeFrames() {
  const tab = S.tab, n = S.many, words = S.wish.again, had = S.frames[tab].length, end = tab === 'end'; let img; loadPic(isFilmed() ? 'frame.jpg' : camPic(tab) || PLACE_PIC[S.plan.where] || 'frame.jpg').then((i) => { img = i; });
  startJob('frame', n > 1 ? `Making ${n} frames…` : 'Making a frame…', () => { if (!img) return toast('The picture did not load. Try again.'); addFrames(tab, Array.from({ length: n }, (_, i) => ({ src: actedOut(img, { grade: had + i + (end ? 0 : 1), zoom: end && isFilmed() ? 1.35 : 1 }), words: words || 'From the camera', key: okKey(), from: [...S.picked], without: S.wish.without, model: MODELS.picture[chosen.picture][0], example: true, marks: [] }))); S.wish.again = ''; if (n > 1) S.f[tab] = had; now.fr = 'change'; });
  job.count = n; job.tab = tab;
}
function changeFrame(i = S.f[S.tab]) {
  const tab = S.tab, was = S.frames[tab][i], marks = (was.marks ?? []).filter((m) => m.text.trim()), words = [...marks.map((m) => m.text.trim()), S.wish.change.trim()].filter(Boolean); if (!words.length) return toast('First say what should change.'); let img; loadPic(was.src).then((x) => { img = x; });
  startJob('frame', `Changing frame ${i + 1}…`, () => { if (!img) return toast('The picture did not load. Try again.'); was.marks = []; addFrames(tab, [{ ...was, src: actedOut(img, { marks, grade: marks.length ? 0 : 3 }), words: words.join('. '), of: i + 1, example: true, marks: [] }]); S.wish.change = '';  now.fr = 'change'; });
  job.count = 1; job.tab = tab;
}
const frCost = (n) => { const [m, cost, time] = MODELS.picture[chosen.picture], each = Number(cost.replace('$', '')); return `${m}, ${each ? `$${(each * n).toFixed(2)}` : cost}, about ${time}`; };
const frMake = (words, does, n = 1, off = false, cls = '') => `<div class="make fr-make ${cls}"><button data-do="make" data-v="${does}" ${job || off ? 'disabled' : ''}>${words}<small>${frCost(n)}</small></button><button data-do="pop" data-v="model:picture" aria-label="Choose the model" ${job ? 'disabled' : ''}>${icon('down')}</button></div>`;
const frArea = (bind, label, hint, rows = 2) => `<label class="fr-text"><span>${label}</span><textarea id="fr-${bind.replaceAll('.', '-')}" data-set="${bind}" rows="${rows}" placeholder="${esc(hint)}">${esc(bind.split('.').reduce((o, k) => o[k], S))}</textarea></label>`;
const sentList = () => { const order = (S.tab === 'end' && S.frames.start.length ? ['The camera', 'How it starts', ...S.picked.slice(1)] : S.picked).filter((p) => p !== 'The camera' || S.stage === 'ready'), limit = PIC_LIMIT[chosen.picture]; return { sent: order.slice(0, limit), noRoom: order.slice(limit), limit }; };
const srcOf = (p) => p === 'The camera' ? camPic() : p === 'How it starts' ? S.frames.start[S.f.start]?.src : p === 'Shot before' ? beforePic() : PIC_OF[p] ?? '';
const beforePic = () => { const f = film(), b = f[f.indexOf(inFilm(now)) - 1]; return b ? b.state.frames.start[b.state.f.start]?.src ?? b.thumb : ''; };
const fromWord = () => `<button class="word" data-do="pop" data-v="from" aria-haspopup="true" aria-expanded="${pop?.name === 'from'}">${esc(sentList().sent.map((p) => p === 'The camera' ? `camera ${S.i + 1}` : p === 'Film look' ? 'film look' : p).join(', ') || 'the plan’s words')}</button>`;
const frNews = () => {
  const list = problems(), p = list[0], links = (b) => b.map(([w, d, v = '']) => btn(esc(w), d, v, 'link')).join('');
  if (job?.failed && job.what === 'frame' && job.shot === now) return `<div class="news"><p>${esc(job.words)}</p>${links([['Try again', 'retry'], ['Close', 'canceljob']])}</div>`;
  if (!p && PIC_LIMIT[chosen.picture] === 1 && S.stage === 'ready') return '<div class="news"><p>This model only sees the camera’s picture, not Mara or the place.</p><button class="link" data-do="pop" data-v="model:picture">Choose another</button></div>';
  return p ? `<div class="news"><p>${esc(p.text)}</p>${links(p.buttons)}${list.length > 1 ? btn(`${list.length - 1} more`, 'pop', 'problems', 'link') : ''}</div>` : '';
};
/** Pictures to lay under the line: the camera first, because that is what a frame has to match. */
const behind = () => step === 'take' ? tkBehind() : [...(camPic() ? [['camera', `Camera ${S.i + 1}`, camPic]] : []), ...S.frames[S.tab].map((f, i) => [`f${i}`, `Frame ${i + 1}`, () => f.src]).filter((_, i) => i !== S.f[S.tab]), ...(S.hasEnd && S.frames[S.tab === 'end' ? 'start' : 'end'].length ? [['other', S.tab === 'end' ? 'How it starts' : 'How it ends', () => frameNow(S.tab === 'end' ? 'start' : 'end').src]] : []), ...(beforePic() ? [['before', 'The shot before', beforePic]] : []), ...(S.sketches.length ? [['sketch', 'The sketch', () => S.sketches[S.sk].src]] : [])];
function bigPic(notes) {
  const f = shown(), mine = job && job.shot === now && job.what === 'frame' && !job.failed && (job.tab ?? 'start') === S.tab, cam = camPic(), src = f?.src ?? cam, by = wipe && f && (behind().find(([k]) => k === wipe.with) ?? behind()[0]);
  const over = !f && mine ? `<div class="fr-wait">${jobLine('frame')}</div>` : !src ? `<div class="fr-wait"><p>${S.stage === 'nocam' ? 'This frame is made from the words of the plan.' : 'No picture yet'}</p></div>` : '';
  return `<div class="fr-pic ${by ? 'wiping' : notes && f ? 'notes' : ''}" id="frpic" style="--wx:${wipe?.x ?? 50}%">${src ? `<img src="${src}" alt="${f ? `Frame ${S.f[S.tab] + 1}` : 'The camera’s picture'}" draggable="false">` : ''}${by ? `<img class="fr-under" src="${by[2]()}" alt="${esc(by[1])}" draggable="false"><i class="fr-line" role="slider" tabindex="0" aria-label="Move the line" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(wipe.x)}"></i><b class="fr-side l">${esc(by[1])}</b><b class="fr-side r">Frame ${S.f[S.tab] + 1}</b>` : ''}${notes && f && !by ? (f.marks ?? []).map((m, i) => `<button class="fr-pin" data-do="frgoto" data-v="${i}" style="left:${m.x * 100}%;top:${m.y * 100}%" aria-label="Note ${i + 1}">${i + 1}</button>`).join('') : ''}${!f && !mine && src ? '<b class="fr-side l">What the camera sees</b>' : ''}${over}</div>`;
}
const wipeBar = () => { const f = shown(); if (!f) return ''; const list = behind(); return wipe ? `<span class="fr-with">Compare with <button class="word" data-do="pop" data-v="frwith">${esc((list.find(([k]) => k === wipe.with) ?? list[0])[1])}</button>${btn('Done', 'frwipe')}</span>` : list.length ? btn(`${icon('compare')}Compare`, 'frwipe') : ''; };
const aboutBar = () => { const f = shown(); return `<div class="fr-about"><p>${f ? `<b>Frame ${S.f[S.tab] + 1}</b> ${esc(f.of ? `Changed from frame ${f.of}: ${f.words}` : f.words)}` : '<b>New frame</b>'}</p>${f ? wipeBar() + inApp('Download', 'this downloads the frame.') : ''}</div>`; };
const waiting = (tab) => job && !job.failed && job.shot === now && job.what === 'frame' && (job.tab ?? 'start') === tab ? Array.from({ length: job.count ?? 1 }, (_, i) => `<div class="fr-new"><i></i><span>${i ? '' : job.words}</span>${i ? '' : btn('Cancel', 'canceljob', '', 'link')}</div>`).join('') : '';
const oldOne = (f) => okKey() && f.key !== okKey() && S.kept?.frame !== okKey();
const frThumbs = (tab) => { const mine = S.tab === tab, fresh = mine && isNew(); return S.frames[tab].map((f, i) => `<button class="fr-thumb" data-do="frpick" data-v="${tab}:${i}" aria-pressed="${mine && !fresh && S.f[tab] === i}" aria-label="Frame ${i + 1}" title="${esc(f.words)}"><img src="${f.src}" alt=""><span>${i + 1}${S.frameOk && S.f[tab] === i ? icon('tick') : ''}${oldOne(f) ? '<em>Old camera</em>' : ''}</span></button>`).join('') + waiting(tab) + `<button class="fr-thumb fr-none fr-add" data-do="fradd" data-v="${tab}" aria-pressed="${fresh}">${icon('plus')}New frame</button>`; };
/** What goes to the model in words. Opens in place, beside what it belongs to. */
const frTold = (own) => `<details class="fold fr-told" data-fold="frwords" ${opened.has('frwords') ? 'open' : ''}><summary>Words sent along</summary>${frWords(own)}${btn('Copy', 'copy', '', 'link')}</details>`;
const picTile = (p, f) => `<span class="tile"><i class="${['Mara', 'Tomas'].includes(p) ? 'headroom' : ''}" style="background-image:url(${p.startsWith('Frame ') ? S.frames[S.tab][f.of - 1]?.src : srcOf(p)})"></i>${esc(p)}</span>`;
function frPanel() {
  const f = shown(), n = S.f[S.tab] + 1, first = !S.frames[S.tab].length;
  if (!f) return `<section><h2>${first ? (S.tab === 'end' ? 'How it ends' : 'The first frame') : 'New frame'}</h2>${first ? '' : '<p class="note">The same camera, people and place. The frames you have stay.</p>'}${frArea('wish.again', first ? 'Anything special?' : 'What should be different?', first ? 'Optional. Water on the floor' : 'Optional. Her hand closer to the handset')}${frArea('wish.without', 'Leave out', 'Nothing. For example: signs, other people', 1)}<div class="facts"><div class="fact"><span>Made from</span>${fromWord()}</div><div class="fact"><span>How many</span>${seg('frmany', [[1, '1'], [2, '2'], [4, '4']], S.many)}</div></div>${frTold(S.wish.again)}${inApp('Import a picture instead', 'this imports a picture as a frame.', 'link')}</section>`;
  const marks = f.marks ?? [], path = `frames.${S.tab}.${n - 1}.marks`, any = marks.some((m) => m.text.trim()) || S.wish.change.trim();
  return `<section><h2>Change frame ${n}</h2><p class="note">Click the picture where something is wrong. What you do not mention stays.</p>${marks.length ? `<ol class="fr-notes">${marks.map((m, i) => `<li><b>${i + 1}</b><input type="text" id="fr-mark-${i}" data-set="${path}.${i}.text" value="${esc(m.text)}" placeholder="What should change here?" aria-label="Note ${i + 1}">${ib('close', 'Remove this note', '', `data-do="frunmark" data-v="${i}"`)}</li>`).join('')}</ol>` : ''}${frArea('wish.change', 'For the whole picture', 'She looks more tired')}${frMake('Change it', 'edit', 1, !any)}</section>
  <section class="fr-how"><h3>How it was made</h3><div class="tiles">${(f.of ? [`Frame ${f.of}`] : f.from ?? S.picked).map((p) => picTile(p, f)).join('')}</div><p class="note">${esc(f.model ?? 'ChatGPT, your subscription')}${f.example ? '. An example, no model was called.' : ', 77 s'}</p>${frTold(f.words)}${inApp('Report for support', 'this copies a report.', 'link')}</section>`;
}
const framePage = () => `<div class="fr-a"><div class="fr-left">${bigPic(true)}${aboutBar()}<div class="fr-strip"><div><h3>How it starts</h3><div class="fr-row">${frThumbs('start')}</div></div><div><h3>How it ends${S.hasEnd ? btn('Remove', 'noend', '', 'link') : ''}</h3><div class="fr-row">${S.hasEnd ? frThumbs('end') : `<button class="fr-thumb fr-none" data-do="end">${icon('plus')}Set how it ends</button>`}</div></div></div></div><aside class="fr-side2" aria-label="${shown() ? 'This frame' : 'New frame'}">${frNews()}${frPanel()}</aside></div>`;
function frameNext() {
  const no = whyNot.frame(), f = frameNow('start'); if (no) return btn(S.stage === 'ready' ? 'Go to the camera' : 'Set up the camera', 'step', 'camera', 'main');
  const ok = S.frameOk && frameNow() ? btn('Go to the take', 'step', 'take', 'main') : S.hasEnd && !S.frames.end.length ? (S.tab === 'end' ? '' : btn('Go to how it ends', 'tab', 'end', 'main')) : f ? btn(S.hasEnd ? 'Approve both, go to the take' : `Approve frame ${S.f.start + 1}, go to the take`, 'okframe', '', 'main') : '';
  return isNew() ? `<div class="make fr-make first"><button data-do="make" data-v="frame" ${job ? 'disabled' : ''}>${S.many > 1 ? `Make ${S.many} frames` : 'Make the frame'}<small>${frCost(S.many)}</small></button><button data-do="pop" data-v="model:picture" aria-label="Choose the model">${icon('down')}</button></div>` : ok;
}
function frameUi() {
  const el = $('framer'), on = step === 'frame'; el.hidden = !on; if (!on) { frWas = ''; return; }
  const held = document.activeElement?.closest?.('#framer') ? document.activeElement : null, was = held && { id: held.id, v: held.value, at: held.selectionStart, does: held.dataset.do, arg: held.dataset.v }, key = now.id;
  const html = whyNot.frame() ? `<div class="fr-empty"><h2>No frame yet</h2><p>${S.stage === 'ready' ? 'A frame is made with an approved camera. Approve this one first.' : 'This shot has no camera yet. The frame is made from what it sees.'}</p></div>` : framePage();
  if (el.was !== html) { el.innerHTML = el.was = html; 
    if (was && frWas === key) { const e = was.id ? $(was.id) : was.does && el.querySelector(`[data-do="${was.does}"][data-v="${CSS.escape(was.arg ?? '')}"]`); if (e) { if (was.id && e.matches('input,textarea') && document.hasFocus && frTyping) e.value = was.v; e.focus({ preventScroll: true }); try { e.setSelectionRange(was.at, was.at); } catch { /* not a text field */ } } } }
  const seen = `${key}${S.tab}${S.f[S.tab]}${S.frames[S.tab].length}${isNew()}${Boolean(waiting(S.tab))}`; if (frSeen !== seen) el.querySelector('.fr-thumb[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); frSeen = seen;
  frWas = key; putHtml('next', frameNext());
}
let frTyping = false; document.addEventListener('input', (e) => { if (e.target.closest('#framer,#taker')) { frTyping = true; const m = e.target.closest('main').querySelector('.fr-side2 .fr-make>button'); if (m && !job && e.target.value.trim() && e.target.id !== 'fr-wish-without') m.disabled = false; } }); document.addEventListener('change', () => { frTyping = false; }, true);
Object.assign(POPS, {
  from: () => (() => { const { sent, noRoom, limit } = sentList(), end = S.tab === 'end', tile = (p, i) => `<span class="tile ${i === undefined ? 'fr-noroom' : ''}"><i class="${['Mara', 'Tomas'].includes(p) ? 'headroom' : ''}" style="background-image:url(${srcOf(p)})"></i>${i === undefined ? '' : `${i + 1}. `}${esc(p)}<small>${i === undefined ? 'No room' : { 'The camera': 'The framing', 'Film look': 'Colour, light', [S.plan.where]: 'The place', 'Shot before': 'So both match', 'How it starts': 'So both match' }[p] ?? 'Face and clothes'}</small></span>`, extra = [...new Set([S.plan.where, 'Mara', ...Object.values(S.cast).filter((c) => c.kind === 'person' && !c.gone).map((c) => c.name), 'Film look', ...(beforePic() ? ['Shot before'] : [])])];
    return `<div class="toppop"><h2>Made from</h2><p class="note">${limit > 1 ? `This model takes ${limit} pictures. The first ones in the row count.` : 'This model takes one picture.'}</p><div class="tiles">${sent.map(tile).join('')}${noRoom.map((p) => tile(p)).join('')}</div><h3>Send along</h3><div class="chips wrap">${extra.map((p) => btn(esc(p), 'wish', p, '', `aria-pressed="${S.picked.includes(p)}"`)).join('')}${inApp('Another picture…', 'this shows every picture of the film’s people, places and things.')}</div>${S.room === 'lift' ? `<h3>The place</h3><p class="note">The lift car’s set is rough, so walls and details can differ from shot to shot.</p><div class="chips">${inApp('Detail the lift car', 'this shows model and time first, then builds the detailed set once for every shot here.')}</div>` : ''}</div>`; })(),
  frwith: () => behind().map(([k, n]) => item(n, 'frwith', k, `aria-pressed="${wipe?.with === k}"`)).join(''),
});
const frWords = (own = S.wish.again) => { const rows = [['What happens', S.plan.text, 'plan'], ['How it should look', S.plan.notes, 'plan'], ['Light', S.stage === 'ready' ? `As set in Camera: ${S.mood.name === 'As the set' ? 'the lamps of the set' : S.mood.name.toLowerCase()}` : '', 'camera'], ['This frame', own], ['Leave out', S.wish.without]].filter(([, x]) => x); return `<dl class="fr-words">${rows.map(([n, x, to]) => `<dt>${n}${to ? btn(to === 'plan' ? 'Plan' : 'Camera', 'step', to, 'link') : ''}</dt><dd>${esc(x)}</dd>`).join('')}</dl>`; };
Object.assign(act, {
  fradd: (b) => { S.tab = b.dataset.v; now.fr = 'new'; wipe = null; pop = null; dirty = true; ui(); $('fr-wish-again')?.focus({ preventScroll: innerWidth > 820 }); },
  frpick: (b) => { const [tab, i] = b.dataset.v.split(':'); now.fr = 'change'; dirty = true; if (S.tab === tab && S.f[tab] === Number(i)) return; change(() => { S.tab = tab; if (S.f[tab] !== Number(i)) S.frameOk = false; S.f[tab] = Number(i); }); },
  frmany: (b) => { S.many = Number(b.dataset.v); dirty = true; },
  frwipe: () => { pop = null; wipe = wipe ? null : { with: behind()[0]?.[0], x: 50 }; tk.around = false; dirty = true; }, frwith: (b) => { pop = null; wipe = { ...wipe, with: b.dataset.v }; dirty = true; },
  frgoto: (b) => { $(`fr-mark-${b.dataset.v}`)?.focus(); }, frunmark: (b) => change(() => { frameNow().marks.splice(Number(b.dataset.v), 1); }),
});
{ let on = false; const picEl = () => $(step === 'take' ? 'tkpic' : 'frpic'), line = (e) => { const r = picEl().getBoundingClientRect(); wipe.x = clamp((e.clientX - r.left) / r.width * 100, 0, 100); picEl().style.setProperty('--wx', wipe.x + '%'); };
  document.addEventListener('pointerdown', (e) => { const p = e.target.closest?.('#frpic,#tkpic'); if (!p || e.target.closest('button') || e.button) return; if (wipe) { e.preventDefault(); on = true; line(e); } });
  addEventListener('pointermove', (e) => { if (on && wipe && picEl()) line(e); }); addEventListener('pointerup', () => { on = false; });
  document.addEventListener('click', (e) => { const p = e.target.closest?.('#frpic.notes'); if (!p || e.target.closest('button')) return; const r = p.getBoundingClientRect(), f = frameNow(); change(() => { f.marks = [...(f.marks ?? []).filter((m) => m.text.trim()), { x: round((e.clientX - r.left) / r.width, 3), y: round((e.clientY - r.top) / r.height, 3), text: '' }]; }); ui(); $(`fr-mark-${f.marks.length - 1}`)?.focus(); });
  document.addEventListener('keydown', (e) => { if (e.target.matches?.('.fr-line') && ['ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); wipe.x = clamp(wipe.x + (e.key === 'ArrowLeft' ? -2 : 2), 0, 100); picEl().style.setProperty('--wx', wipe.x + '%'); } if (e.key === 'Enter' && e.target.id?.startsWith('fr-mark-')) e.target.blur(); }, true); }
loadPic('frame.jpg').then((img) => { const s = SHOTS.find((x) => x.id === 'Vun4RW-pnl-2').state, f = s.frames.start; if (f.length > 1) return; f.push(...[['Colder, harder light', 1, 1], ['Closer to her face, warmer', 2, 1.3]].map(([words, grade, zoom]) => ({ src: actedOut(img, { grade, zoom }), words, key: f[0].key, example: true, model: 'Nano Banana', marks: [] }))); dirty = true; });

// ==== TAKE ===========================================================================================
// One take large, one track under it, the takes as small pictures. The panel belongs to what is selected: a take, or a new one.
// Nobody makes a video here: a take is the shot's 3D move as a flip book, a little earlier or later, and coloured.
const asksTake = new URLSearchParams(location.search).get('take'); let tkWas = '', tkSeen = '', tkDrag = null;
const tk = { at: 0, playing: false, around: false, mute: false };
const VIDEO = [{ lengths: [4, 6, 8], clip: false, leave: true, seed: true, sound: true }, { lengths: [5, 10], clip: false, leave: true, seed: false, sound: false }, { lengths: null, clip: true, leave: true, seed: true, sound: false }];
const videoNow = () => VIDEO[chosen.video], madeLong = (sec) => { const need = sec + 1, v = videoNow(); return v.lengths ? v.lengths.find((x) => x >= need) ?? v.lengths.at(-1) : Math.ceil(need); };
const tkNew = () => now.tk === 'new' || !takesSeen().length, tkShown = () => tkNew() ? undefined : takeNow(), tkSec = () => (tkShown()?.cam ?? S.cam).sec, secs = (s) => `${s.toFixed(1)} s`;
const LOOKS = ['none', 'sepia(.3) brightness(1.1)', 'saturate(.5) contrast(1.2) brightness(.95)', 'brightness(1.2) hue-rotate(-12deg)', 'contrast(1.3) saturate(.8)'];
const reels = new Map(), FPS = 12, reelKey = (cam) => now.id + camKey(cam) + JSON.stringify(S.out);
function reelOf(cam) { const key = reelKey(cam); let r = reels.get(key); if (!r) { if (reels.size > 3) reels.delete(reels.keys().next().value); r = { cam: copy(cam), pics: [], n: Math.max(2, Math.round(cam.sec * FPS)) }; reels.set(key, r); } return r; }
/** A few more pictures of the move, so the page never stops for it. */
function fillReel(cam) { const r = reelOf(cam); for (let i = 0; i < 2 && r.pics.length < r.n; i += 1) { const c = document.createElement('canvas'); c.width = 640; c.height = 360; c.getContext('2d').drawImage(snap(now, r.pics.length / (r.n - 1), r.cam), 0, 0, 640, 360); r.pics.push(c); } return r; }
/** When things really happen in this take: the move runs faster up to the moment and slower after it, or the other way round. */
const tkBend = (k, s) => { const sec = k.cam.sec, m = S.moments[0]; if (!m || !k.shift) return s / sec; const real = clamp(m.at + k.shift, 0.2, sec - 0.1); return (s < real ? s / real * m.at : m.at + (s - real) / (sec - real) * (sec - m.at)) / sec; };
const pics = new Map(), picFor = (src) => { if (!src) return null; let i = pics.get(src); if (!i) { i = new Image(); i.src = src; pics.set(src, i); } return i.complete && i.naturalWidth ? i : null; };
function drawTake(c, k, s, x0 = 0, y0 = 0, w = c.canvas.width, h = c.canvas.height) { const r = reelOf(k.cam), p = r.pics[Math.min(r.pics.length - 1, Math.round(clamp(tkBend(k, s), 0, 1) * (r.n - 1)))]; if (!p) return; const z = k.zoom ?? 1, cw = 640 / z, ch = 360 / z; c.filter = LOOKS[k.look ?? 0]; c.drawImage(p, (640 - cw) / 2, (360 - ch) * 0.4, cw, ch, x0, y0, w, h); c.filter = 'none'; }
const drawPic = (c, src) => { const i = picFor(src); if (i) { const W = c.canvas.width, H = c.canvas.height, z = Math.max(W / i.naturalWidth, H / i.naturalHeight), w = i.naturalWidth * z, h = i.naturalHeight * z; c.drawImage(i, (W - w) / 2, (H - h) / 2, w, h); } };
const beside = (by) => { const f = film(), x = f[f.indexOf(inFilm(now)) + by]; return x && { no: noOf(x), src: x.state.frames.start[x.state.f.start]?.src ?? x.thumb }; };
const newTake = (words, more = {}) => ({ id: newId('k'), name: `Take ${Math.max(0, ...S.takes.map((k) => Number(k.name.split(' ')[1]) || 0)) + 1}`, words, key: okKey(), cam: copy(S.cam), frame: S.f.start, end: S.hasEnd ? S.f.end : undefined, model: chosen.video, made: madeLong(S.cam.sec), seed: 10000 + Math.floor(Math.random() * 89999), lines: S.lines.filter((l) => l.on).map((l) => l.id), notes: [], marks: {}, shift: 0, look: 0, zoom: 1, ...more });
/** What was asked moves the moment, so that a wish can be seen. */
const wished = (words, i) => /too early|later|longer|wait|hesita|slow/i.test(words) ? 0.6 + i * 0.15 : /too late|earlier|sooner|quick|fast/i.test(words) ? -0.5 - i * 0.1 : [0.25, -0.3, 0.45, -0.15][i % 4];
function makeTakes() {
  if (!S.frameOk) return toast('Approve the frame first.'); const from = tkShown(), n = from ? 1 : S.tmany, notes = from ? from.notes.filter((x) => x.text.trim()) : [], words = (from ? [...notes.map((x) => `At ${secs(x.at)}: ${x.text.trim()}`), S.say.change.trim()].filter(Boolean).join('. ') : S.say.next.trim());
  if (from && !words) return toast('First say what should be different.'); const without = S.say.without, asked = { seed: !from && S.say.seed && videoNow().seed ? Number(S.say.seed) : undefined };
  startJob('take', n > 1 ? `Making ${n} takes…` : 'Making a take…', () => { const had = S.takes.length; for (let i = 0; i < n; i += 1) S.takes.push(newTake(words || 'From the frame and the plan', { without, after: from?.name, shift: wished(words, i), look: (had + i) % LOOKS.length, zoom: /closer/i.test(words) ? 1.2 : 1, ...(asked.seed && !i ? asked : {}) })); S.showOld = false; S.k = takesSeen().length - n; if (from) { from.notes = from.notes.filter((x) => !notes.includes(x)); S.say.change = ''; } else if (!S.say.keep) S.say.next = ''; S.say.seed = ''; now.tk = 'take'; if (step === 'take') { tk.at = 0; tk.playing = true; } });
  job.count = n;
}
const tkCost = (n) => { const [m, cost, time] = MODELS.video[chosen.video], each = Number(cost.replace('$', '')); return `${m}, ${each ? `$${(each * n).toFixed(2)}` : cost}, about ${time}`; };
const tkMake = (words, n = 1, off = false, cls = '') => `<div class="make fr-make ${cls}"><button data-do="make" data-v="take" ${job || off ? 'disabled' : ''}>${words}<small>${tkCost(n)}</small></button><button data-do="pop" data-v="model:video" aria-label="Choose the model" ${job ? 'disabled' : ''}>${icon('down')}</button></div>`;
const moveGoes = (v = videoNow()) => v.clip ? 'As a clip' : 'In words';
const tkTiles = (k) => { const f = S.frames.start[k ? k.frame : S.f.start], e = k ? k.end !== undefined && S.frames.end[k.end] : S.hasEnd && S.frames.end[S.f.end], one = (src, name, how) => `<span class="tile"><i style="background-image:url(${src})"></i>${name}<small>${how}</small></span>`; return `<div class="tiles">${one(f?.src, `Frame ${(k ? k.frame : S.f.start) + 1}`, 'The first picture')}${e ? one(e.src, 'How it ends', 'The last picture') : ''}${S.stage === 'ready' ? one(camPic('start'), 'Camera’s move', moveGoes(k ? VIDEO[k.model] : videoNow())) : ''}</div>`; };
const tkWords = (k) => { const own = k ? k.words : S.say.next, lines = S.lines.filter((l) => k ? k.lines.includes(l.id) : l.on), rows = [['What happens', S.plan.text, 'plan'], ['How it should look', S.plan.notes, 'plan'], ['This take', own], ['Camera', S.stage === 'ready' ? inWords() : '', 'camera'], ['When', S.moments.map((m) => `At ${secs(m.at)}: ${m.name}`).join('. '), 'camera'], ['Spoken', lines.map((l) => `At ${secs(l.at)}, ${l.who}: “${l.text}”`).join(' ')], ['Leave out', k ? k.without : S.say.without]].filter(([, x]) => x); return `<details class="fold fr-told" data-fold="tkwords" ${opened.has('tkwords') ? 'open' : ''}><summary>Words sent along</summary><dl class="fr-words">${rows.map(([n, x, to]) => `<dt>${n}${to ? btn(to === 'plan' ? 'Plan' : 'Camera', 'step', to, 'link') : ''}</dt><dd>${esc(x)}</dd>`).join('')}</dl>${btn('Copy', 'copy', '', 'link')}</details>`; };
const tkNews = () => {
  const links = (b) => b.map(([w, d, v = '']) => btn(esc(w), d, v, 'link')).join(''), failed = job?.failed && job.what === 'take' && job.shot === now;
  if (failed) return `<div class="news"><p>${job.failed === 'lost' ? 'The connection broke while the take was sent. It may still be in the queue, so making it again could cost twice.' : esc(job.words)}</p>${links(job.failed === 'lost' ? [['Look again', 'tklook'], ['It is not there, make it', 'retry']] : [['Try again', 'retry'], ['Close', 'canceljob']])}</div>`;
  if (!S.frameOk) return `<div class="news"><p>Another take needs an approved frame.</p>${links([['Go to the frame', 'step', 'frame']])}</div>`;
  const list = problems(), p = list[0]; return p ? `<div class="news"><p>${esc(p.text)}</p>${links(p.buttons)}</div>` : '';
};
const tkSaid = () => !S.lines.length ? '' : `<div class="tk-said"><h3>Spoken in it</h3>${S.lines.map((l) => `<label><input type="checkbox" data-tkline="${l.id}" ${l.on ? 'checked' : ''}><span><b>${esc(l.who)}</b> “${esc(l.text)}”</span><small>${secs(l.at)}</small></label>`).join('')}<p class="note">${videoNow().sound ? `${MODELS.video[chosen.video][0]} speaks the lines itself. The film’s own voices can replace them in Edit.` : `${MODELS.video[chosen.video][0]} makes no sound. Lips move, and the voices come in Edit.`}</p></div>`;
function tkPanel() {
  const k = tkShown(), first = !S.takes.length, v = videoNow();
  if (!k) return `<section><h2>${first ? 'The first take' : 'New take'}</h2>${frArea('say.next', first ? 'Anything special?' : 'What should be different?', first ? 'Optional. The light flickers once' : 'Optional. She hesitates longer')}${S.say.next || S.say.keep ? `<label class="tk-keep"><input type="checkbox" id="tkkeep" ${S.say.keep ? 'checked' : ''}>Keep these words for later takes</label>` : ''}${v.leave ? frArea('say.without', 'Leave out', 'Nothing. For example: music, camera shake', 1) : ''}</section>
    <section><h3>Made from</h3>${tkTiles()}${btn('Choose another frame', 'step', 'frame', 'link')}</section>${tkSaid() ? `<section>${tkSaid()}</section>` : ''}
    <section><div class="facts"><div class="fact"><span>Length</span><span>${S.cam.sec} s <small>${MODELS.video[chosen.video][0]} makes ${madeLong(S.cam.sec)} s, to have room for the cut</small></span></div><div class="fact"><span>How many</span>${seg('tkmany', [[1, '1'], [2, '2'], [4, '4']], S.tmany)}</div>${S.say.seed && v.seed ? `<div class="fact"><span>Seed</span><span>${esc(S.say.seed)} ${btn('Clear', 'tkseed', '', 'link')}</span></div>` : ''}</div>${tkWords()}<div class="tk-other">${inApp('Import a take', 'this imports a clip.', 'link')}${inApp('Animate with code', 'this opens the code animation, for titles, screens and graphics.', 'link')}</div></section>`;
  const i = S.takes.indexOf(k), any = k.notes.some((n) => n.text.trim()) || S.say.change.trim();
  return `<section><div class="tk-title"><h2>${esc(k.name)}${S.used === k.id ? `<span class="tk-in">${icon('tick')}In the film</span>` : ''}</h2>${ib('save', 'Download', '', 'data-do="fake" data-v="In the app, this downloads the clip."')}${k.archived ? '' : ib('box', 'Archive', '', 'data-do="tkarchive"')}</div><p class="note">${esc(k.after ? `After ${k.after.toLowerCase()}. ${k.words}` : k.words)}</p></section>
    ${k.archived ? `<section><p class="note">This take is archived.</p><div class="chips">${btn('Restore', 'tkarchive')}${btn('Delete for good', 'deltake', k.id)}</div></section>` : `<section><h3>What should be different?</h3>${k.notes.length ? `<ol class="fr-notes tk-notes">${k.notes.map((n, j) => `<li><button data-do="tkgo" data-v="${n.at}" title="Go there">${secs(n.at)}</button><input type="text" id="tk-note-${j}" data-set="takes.${i}.notes.${j}.text" value="${esc(n.text)}" placeholder="What is wrong here?" aria-label="Note at ${secs(n.at)}">${ib('close', 'Remove this note', '', `data-do="tkunnote" data-v="${j}"`)}</li>`).join('')}</ol>` : ''}<button class="tk-add" data-do="tknote">${icon('plus')}<span>Note at <b class="tk-clock2">${secs(clamp(tk.at, 0, tkSec()))}</b></span><kbd>N</kbd></button>${frArea('say.change', 'For the whole take', 'She hesitates longer')}<p class="note">A take cannot be changed. This makes a new one from the frame, so other things will differ too.</p>${tkMake('Make another take', 1, !any || !S.frameOk)}</section>`}
    <section class="fr-how"><h3>How it was made</h3>${tkTiles(k)}<p class="note">${MODELS.video[k.model][0]}, made ${k.made} s long. An example, no model was called.</p>${VIDEO[k.model].seed ? `<p class="note">Seed ${k.seed} ${btn('Use it again', 'tkseed', k.seed, 'link')}</p>` : ''}${tkWords(k)}${inApp('Report for support', 'this copies a report.', 'link')}</section>`;
}
/** What a take can be held against, under the line. */
const tkBehind = () => [...takesSeen().filter((k) => k !== takeNow()).map((k) => [k.id, k.name, (c) => drawTake(c, k, clamp(tk.at, 0, k.cam.sec))]), ...(S.stage === 'ready' ? [['camera', 'The camera', (c) => { const r = reelOf(takeNow().cam), p = r.pics[Math.min(r.pics.length - 1, Math.round(clamp(tk.at / tkSec(), 0, 1) * (r.n - 1)))]; if (p) c.drawImage(p, 0, 0, c.canvas.width, c.canvas.height); }]] : []), ['frame', 'The frame', (c) => drawPic(c, S.frames.start[takeNow().frame]?.src)]];
const tkOther = () => wipe && tkShown() ? tkBehind().find(([id]) => id === wipe.with) ?? tkBehind()[0] : null;
function tkPic() {
  const k = tkShown(), by = tkOther(), mine = job && !job.failed && job.what === 'take' && job.shot === now, name = k?.name ?? 'Starts from the frame', cv = (id, cls = '') => `<canvas id="${id}" class="${cls}" width="1280" height="720"></canvas>`;
  const wait = !k && mine ? `<div class="fr-wait"><div class="job"><p>${job.words}</p><i></i>${btn('Cancel', 'canceljob')}</div></div>` : '';
  return `<div class="fr-pic ${by ? 'wiping' : ''}" id="tkpic" style="--wx:${wipe?.x ?? 50}%">${cv('tkmain')}${by ? `${cv('tkunder', 'fr-under')}<i class="fr-line" role="slider" tabindex="0" aria-label="Move the line" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(wipe.x)}"></i><b class="fr-side l">${esc(by[1])}</b><b class="fr-side r">${esc(name)}</b>` : ''}<b class="fr-side l tk-where" ${by ? 'hidden' : ''}></b>${wait}</div>`;
}
const tkBar = () => { const k = tkShown(), by = tkOther(); return `<div class="tk-bar"><span class="plays">${ib(tk.playing ? 'pause' : 'play', tk.playing ? 'Pause' : 'Play', 'Space', 'data-do="tkplay"')}${ib('back1', 'One frame back', ',', 'data-do="tkstep" data-v="-1"')}${ib('on1', 'One frame on', '.', 'data-do="tkstep" data-v="1"')}<span class="tk-clock"></span>${k ? ib(tk.mute ? 'mute' : 'sound', tk.mute ? 'Sound on' : 'Sound off', '', 'data-do="tkmute"') : ''}${ib('full', 'Full screen', '', 'data-do="tkfull"')}</span><span class="tk-acts">${k ? `${by ? `<span class="fr-with">Compare with <button class="word" data-do="pop" data-v="frwith">${esc(by[1])}</button>${btn('Done', 'frwipe')}</span>` : btn(`${icon('compare')}Compare`, 'frwipe')}<button data-do="tkaround" aria-pressed="${tk.around}" title="Plays the end of the shot before, this take, and the start of the next shot">Play with ${[beside(-1), beside(1)].filter(Boolean).map((x) => x.no).join(' and ')}</button>` : ''}</span></div>`; };
const tkX = (s) => clamp(s / tkSec() * 100, 0, 100);
const flags = (k) => S.moments.map((m) => { const at = k ? k.marks[m.id] ?? m.at : m.at; return `<button class="tk-flag ${tkX(at) > 60 ? 'flip' : ''}" ${k ? `data-flag="${m.id}"` : 'disabled'} style="left:${tkX(at)}%" aria-label="${esc(m.name)}, at ${secs(at)}" title="${k ? 'Drag it to where it happens in this take. Edit lines the take up by it.' : 'Set in Camera, and sent along.'}"><i></i><span>${esc(m.name)}</span></button>`; }).join('');
const pins = (k) => (k?.notes ?? []).map((n, j) => `<button class="tk-pin" data-do="tkgo" data-v="${n.at}" data-note="${j}" style="left:${tkX(n.at)}%" aria-label="Note at ${secs(n.at)}"></button>`).join('');
const spoken = (k) => S.lines.filter((l) => k ? k.lines.includes(l.id) : l.on).map((l) => `<span class="tk-line" style="left:${tkX(l.at)}%;width:${Math.min(100 - tkX(l.at), tkX(lineLong(l)))}%" title="${esc(l.who)}: ${esc(l.text)}">“${esc(l.text)}”</span>`).join('');
/** The seconds: a number at each full one, and at the halves while there is room. */
const tkAxis = () => { const sec = tkSec(), list = Array.from({ length: Math.floor(sec * 2 + 0.01) + 1 }, (_, i) => i / 2), halves = sec <= 6; return `<div class="tk-axis" aria-hidden="true">${list.map((s) => `<i class="${s % 1 ? 'half' : ''}" style="left:${tkX(s)}%">${s % 1 && !halves || sec - s < 0.2 ? '' : s ? s : '0 s'}</i>`).join('')}</div>`; };
const strip = (id, n) => `<canvas class="tk-strip" data-strip="${id}" data-n="${n}" width="${n * 128}" height="72"></canvas>`;
const tkOldLink = () => S.takes.some((x) => x.archived) ? btn(S.showOld ? 'Hide archived' : `${S.takes.filter((x) => x.archived).length} archived`, 'tkold', '', 'link') : '';
const tkWaiting = () => job && !job.failed && job.shot === now && job.what === 'take';
function takePage() {
  const k = tkShown();
  return `${tkPic()}${tkBar()}<div class="tk-track" data-track="${k?.id ?? ''}">${tkAxis()}<div class="tk-over">${flags(k)}</div><div class="tk-film">${strip(k?.id ?? 'plan', 10)}${pins(k)}</div><div class="tk-lines">${spoken(k)}</div><i class="tk-head"></i></div>
    <div class="fr-strip"><div><h3>Takes${tkOldLink()}</h3><div class="fr-row">${takesSeen().map((x, i) => `<button class="fr-thumb" data-do="tkpick" data-v="${i}" aria-pressed="${x === k}" aria-label="${esc(x.name)}" title="${esc(x.words)}">${strip(x.id, 1)}<span>${esc(x.name.replace('Take ', ''))}${S.used === x.id ? `${icon('tick')}In the film` : ''}${x.archived ? '<em>Archived</em>' : x.key !== okKey() && S.kept?.take !== okKey() ? '<em>Old camera</em>' : ''}</span></button>`).join('')}${tkWaiting() ? Array.from({ length: job.count }, (_, i) => `<div class="fr-new"><i></i><span>${i ? '' : job.words}</span>${i ? '' : btn('Cancel', 'canceljob', '', 'link')}</div>`).join('') : ''}<button class="fr-thumb fr-none fr-add" data-do="tknew" aria-pressed="${!k}">${icon('plus')}New take</button></div></div></div>`;
}
function takeNext() {
  const k = tkShown(), next = beside(1), go = next ? `go to shot ${next.no}` : 'go to Edit'; if (whyNot.take()) return btn('Go to the frame', 'step', 'frame', 'main');
  if (!k) return S.frameOk ? tkMake(S.tmany > 1 ? `Make ${S.tmany} takes` : 'Make the take', S.tmany, false, 'first') : btn('Go to the frame', 'step', 'frame', 'main');
  return k.archived ? '' : S.used === k.id ? btn(go[0].toUpperCase() + go.slice(1), 'tkuse', k.id, 'main') : btn(`Use ${esc(k.name.toLowerCase())}, ${go}`, 'tkuse', k.id, 'main');
}
function takeUi() {
  const el = $('taker'), on = step === 'take'; el.hidden = !on; if (!on) { tkWas = ''; tk.playing = false; return; }
  const held = el.contains(document.activeElement) ? document.activeElement : null, was = held && { id: held.id, v: held.value, at: held.selectionStart, does: held.dataset.do, arg: held.dataset.v }, side = el.querySelector('.fr-side2')?.scrollTop ?? 0, key = `${now.id}${tkNew()}${tkShown()?.id}`;
  const html = whyNot.take() ? '<div class="fr-empty"><h2>No take yet</h2><p>A take starts from the frame. Make one and approve it first.</p></div>' : `<div class="fr-a"><div class="fr-left">${takePage()}</div><aside class="fr-side2" aria-label="${tkShown() ? 'This take' : 'New take'}">${tkNews()}${tkPanel()}</aside></div>`;
  if (el.was !== html) { el.innerHTML = el.was = html; tkSeen = ''; const s = el.querySelector('.fr-side2'); if (s && tkWas === key) s.scrollTop = side; if (was && tkWas.startsWith(now.id)) { const e = was.id ? $(was.id) : was.does && el.querySelector(`[data-do="${was.does}"][data-v="${CSS.escape(was.arg ?? '')}"]`); if (e) { if (was.id && e.matches('input,textarea') && frTyping && e.type !== 'checkbox') e.value = was.v; e.focus({ preventScroll: true }); try { e.setSelectionRange(was.at, was.at); } catch { /* not a text field */ } } } if (tkWas !== key) el.querySelector('.fr-thumb[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  tkWas = key; putHtml('next', takeNext());
}
/** Runs on every drawn picture: the clock, the large picture and the strips. */
function takeTick(dt) {
  const el = $('taker'); if (whyNot.take()) return; const k = tkShown(), sec = tkSec(), cam = k?.cam ?? S.cam, lead = tk.around && k && beside(-1) ? 1.5 : 0, out = tk.around && k && beside(1) ? 1.5 : 0;
  if (tk.playing) { tk.at += dt; if (tk.at >= sec + out) { tk.at = -lead; } } tk.at = clamp(tk.at, -lead, sec + out);
  const r = S.stage === 'ready' ? fillReel(cam) : { pics: [], n: 0 }; if (S.stage === 'ready' && r.pics.length >= r.n) for (const x of takesSeen()) { const o = reelOf(x.cam); if (o.pics.length < o.n) { fillReel(x.cam); break; } }
  const inside = clamp(tk.at, 0, sec), c = $('tkmain')?.getContext('2d'), where = el.querySelector('.tk-where');
  if (c) { const aside = tk.at < 0 ? beside(-1) : tk.at > sec ? beside(1) : null; c.fillStyle = '#0c0a09'; if (aside) { c.fillRect(0, 0, 1280, 720); drawPic(c, aside.src); } else if (k) drawTake(c, k, inside); else if (!tk.playing && inside < 0.01 || !r.pics.length) drawPic(c, S.frames.start[S.f.start]?.src); else { const p = r.pics[Math.min(r.pics.length - 1, Math.round(inside / sec * (r.n - 1)))]; c.drawImage(p, 0, 0, 1280, 720); }
    if (where) { const w = aside ? `Shot ${aside.no}` : k ? 'Stand-in for the take' : !tk.playing && inside < 0.01 ? 'The take starts here' : 'What the camera does'; if (where.textContent !== w) where.textContent = w; } }
  const u = $('tkunder')?.getContext('2d'), by = tkOther(); if (u && by) { u.fillStyle = '#0c0a09'; by[2](u); }
  el.style.setProperty('--at', inside / sec); const words = `${secs(inside)} of ${secs(sec)}`; for (const [s, v] of [['.tk-clock', words], ['.tk-clock2', secs(inside)]]) { const e = el.querySelector(s); if (e && e.textContent !== v) e.textContent = v; }
  const seen = [...takesSeen().map((x) => reelOf(x.cam).pics.length), r.pics.length].join(); if (seen !== tkSeen) { tkSeen = seen; for (const e of el.querySelectorAll('[data-strip]')) { const n = Number(e.dataset.n), x = e.getContext('2d'), it = S.takes.find((q) => q.id === e.dataset.strip) ?? { cam: S.cam }; for (let i = 0; i < n; i += 1) { const s = n === 1 ? it.cam.sec * 0.6 : (i + 0.5) / n * it.cam.sec; drawTake(x, it, s, i * 128, 0, 128, 72); } } }
}
const tkSelect = (i) => { now.tk = 'take'; if (S.k !== i) { S.k = i; if (wipe?.with === takeNow()?.id) wipe.with = undefined; } dirty = true; };
Object.assign(act, {
  tkpick: (b) => { tkSelect(Number(b.dataset.v)); }, tknew: () => { now.tk = 'new'; wipe = null; tk.at = 0; tk.playing = false; tk.around = false; dirty = true; ui(); $('fr-say-next')?.focus({ preventScroll: innerWidth > 820 }); },
  tkplay: () => { tk.playing = !tk.playing; dirty = true; }, tkstep: (b) => { tk.playing = false; tk.at = clamp(Math.round(tk.at * 24 + Number(b.dataset.v)) / 24, 0, tkSec()); dirty = true; }, tkmute: () => { tk.mute = !tk.mute; dirty = true; }, tkfull: () => { const e = $('tkpic'); if (document.fullscreenElement) document.exitFullscreen(); else e?.requestFullscreen?.(); },
  tkaround: () => { tk.around = !tk.around; wipe = null; if (tk.around) { tk.at = -1.5; tk.playing = true; } dirty = true; }, tkgo: (b) => { tk.playing = false; tk.at = Number(b.dataset.v); dirty = true; if (b.dataset.note) $(`tk-note-${b.dataset.note}`)?.focus(); },
  tknote: () => { const k = tkShown(); if (!k || k.archived) return; tk.playing = false; const n = { at: round(clamp(tk.at, 0, tkSec()), 1), text: '' }; change(() => { k.notes = [...k.notes.filter((x) => x.text.trim()), n].sort((a, c) => a.at - c.at); }); ui(); $(`tk-note-${k.notes.indexOf(n)}`)?.focus(); },
  tkunnote: (b) => change(() => { takeNow().notes.splice(Number(b.dataset.v), 1); }), tkmany: (b) => { S.tmany = Number(b.dataset.v); dirty = true; }, tkold: () => { S.showOld = !S.showOld; S.k = 0; now.tk = 'take'; dirty = true; },
  tkarchive: () => { const k = takeNow(), to = !k.archived; change(() => { k.archived = to; if (to && S.used === k.id) S.used = null; S.k = clamp(S.k, 0, Math.max(0, takesSeen().length - 1)); }); toast(to ? `${k.name} is archived. Undo brings it back.` : `${k.name} is back.`); },
  tkseed: (b) => { S.say.seed = b.dataset.v; if (b.dataset.v) { now.tk = 'new'; tk.at = 0; wipe = null; if (!videoNow().seed) toast(`${MODELS.video[chosen.video][0]} takes no seed.`); } dirty = true; }, tklook: () => { toast('The queue holds no take for this shot.'); },
  tkuse: (b) => { const k = S.takes.find((x) => x.id === b.dataset.v), f = film(), n = f[f.indexOf(inFilm(now)) + 1]; if (S.used !== k.id) { change(() => { S.used = k.id; }); toast(`${k.name} is in the film.`); } if (n) openShot(n); else toast(`${k.name} is in the film. In the app, this opens Edit.`); },
});
document.addEventListener('change', (e) => { if (e.target.dataset.tkline) change(() => { S.lines.find((l) => l.id === e.target.dataset.tkline).on = e.target.checked; }); if (e.target.id === 'tkkeep') { S.say.keep = e.target.checked; dirty = true; } });
{ const secAt = (e) => clamp((e.clientX - tkDrag.r.left) / tkDrag.r.width, 0, 1) * tkSec();
  document.addEventListener('pointerdown', (e) => { const tr = e.target.closest?.('#taker [data-track]'); if (!tr || e.button || e.target.closest('.tk-pin')) return; e.preventDefault(); document.activeElement?.blur?.(); const i = takesSeen().findIndex((x) => x.id === tr.dataset.track), flag = e.target.closest('[data-flag]')?.dataset.flag; if (i >= 0) tkSelect(i); tk.playing = false; tkDrag = { r: tr.getBoundingClientRect(), flag, k: takeNow(), x: e.clientX }; if (!flag) tk.at = secAt(e); dirty = true; });
  addEventListener('pointermove', (e) => { if (!tkDrag) return; if (tkDrag.flag) { if (!tkDrag.moved && Math.abs(e.clientX - tkDrag.x) < 3) return; if (!tkDrag.moved) { tkDrag.moved = true; remember(); } tkDrag.k.marks[tkDrag.flag] = round(secAt(e), 2); } tk.at = secAt(e); dirty = true; });
  addEventListener('pointerup', () => { if (tkDrag?.moved) toast(`“${S.moments.find((m) => m.id === tkDrag.flag).name}” is at ${secs(tkDrag.k.marks[tkDrag.flag])} in ${tkDrag.k.name.toLowerCase()}. Edit lines it up by this.`); tkDrag = null; }); addEventListener('pointercancel', () => { tkDrag = null; });
  document.addEventListener('keydown', (e) => { if (step !== 'take') return; if (e.key === 'Enter' && e.target.id?.startsWith('tk-note-')) return e.target.blur(); if (e.target.matches?.('input:not([type=checkbox]),textarea') || e.metaKey || e.ctrlKey || e.altKey) return; const k = e.key.toLowerCase(), does = { ' ': e.target.matches('button,summary,input') ? null : act.tkplay, ',': () => act.tkstep({ dataset: { v: -1 } }), '.': () => act.tkstep({ dataset: { v: 1 } }), n: act.tknote }[k] ?? (/^[1-9]$/.test(k) && takesSeen()[k - 1] ? () => tkSelect(k - 1) : null); if (does) { e.preventDefault(); e.stopPropagation(); does(); } }, true); }
if (asksTake) { const x = SHOTS.find((s) => s.id === 'Vun4RW-pnl-2'), was = [now, S]; now = x; S = x.state; S.frameOk = true; S.takes = []; for (const [words, more] of [['From the frame and the plan', { shift: -0.5, marks: { m1: 0.95 } }], ['She hesitates longer', { shift: 0.55, look: 1, after: 'Take 1', marks: { m1: 2 } }], ['Colder light, a little closer', { shift: 0.1, look: 2, zoom: 1.18, model: 1, made: 5 }]]) S.takes.push(newTake(words, more)); [now, S] = was; }

let before = performance.now();
function frame(time) {
  requestAnimationFrame(frame); const dt = Math.min(0.5, (time - before) / 1000); before = time;
  if (playing) { t += dt / SEC(); if (t >= 1) { t = 1; playing = false; dirty = true; } clock(); }
  if (held.size && flies()) { const d = [...held].reduce((v, k) => v.add(V(FLY[k])), new THREE.Vector3()).multiplyScalar(dt * 1.1 * (rec?.step === 'on' ? rec.pace : 1)), c = recCam(), f = V(c.look).sub(V(c.pos)).setY(0).normalize(), m = f.clone().multiplyScalar(d.z).add(new THREE.Vector3().crossVectors(f, UP).multiplyScalar(d.x)).add(new THREE.Vector3(0, d.y, 0)); place(V(c.pos).add(m), V(c.look).add(m)); if (!rec) touched(); }
  if (rec && rec.step !== 'review') recStep(dt); if (rec?.step === 'review' && !rec.open && rec.filmDue < FILM) { const at = rec.filmDue / FILM; rec.filmAt = undefined; filmed(at, spotAt(at)); rec.filmDue += 1; }
  if (rec?.step === 'review' && !playing && t >= 1 && rec.cut === undefined && (rec.rest = (rec.rest ?? 0) + dt) > 0.8) { rec.rest = 0; t = 0; playing = true; }
  if (thumbDue && time > thumbDue && !playing && !rec && S.stage === 'ready') { thumbDue = 0; photograph(now); dirty = true; }
  if (dirty) { dirty = false; pose(); ui(); }
  if (step === 'take') { takeTick(dt); return; } if (step !== 'camera') return; if (S.stage !== 'ready') { warnings(); aimGizmos(); return; }
  const k = step === 'take' && takeNow(), mine = S.cam, wasT = t; if (k) S.cam = k.cam; else if (tryMove && !rec && !playing && !pressed) { S.cam = tryMove.cam; const [a, b] = tryMove.span ?? [0, 1]; t = a + (b - a) * Math.min(1, ((time - tryMove.from) / (Math.min(SEC(), 2.5) * 1000)) % 1.3); } renderer.setScissorTest(false); renderer.setClearColor('#090807'); renderer.clear(); pose(); warnings(); aimGizmos(); nameTags(); const inset = $('vset').classList.contains('inset') ? 'vset' : 'vcam'; paint(inset === 'vset' ? 'vcam' : 'vset'); paint(inset); if (tryMove) { S.cam = mine; t = wasT; } S.cam = mine;
}
arrange(); for (const shot of SHOTS) photograph(shot);
if (new URLSearchParams(location.search).get('camera')) setTimeout(() => show('camera')); if (asksFrame) setTimeout(() => show('frame')); if (asksTake) setTimeout(() => show('take'));
const asked = SHOTS.find((x) => location.hash === '#' + noOf(x)); if (asked) { now = asked; S = now.state; }
show('plan'); $('loading').remove(); requestAnimationFrame(frame);
window.proto = { get S() { return S; }, get sel() { return sel; }, get now() { return now; }, get rec() { return rec; }, get SHOTS() { return SHOTS; }, sizeNow, camAt, trouble, act, problems, forceState, show, set t(v) { t = v; dirty = true; }, get t() { return t; } };
