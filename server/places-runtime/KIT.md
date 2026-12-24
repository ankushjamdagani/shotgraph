# previs-places Kit Reference

Units: metres, +Y up, ground `y = 0`. No `Math.random`, `Date.now`, `fetch`, or external images.

## `kit.js` Exports

### PRNG & Materials (`kit.mat.*` are cached)
- `rng(seed) -> () => 0..1` — deterministic mulberry32 PRNG.
- `hash(str) -> uint32` — deterministic FNV-1a string hash.
- `mat.paint(color, { rough=0.42, metal=0.08, wear=0 })` — physical paint; `wear>0` adds seeded roughness/bump.
- `mat.metal(color, { rough=0.25 })` — metallic standard material (`metalness=0.9`).
- `mat.glass({ tint=0xd8eef5, opacity=0.35 })` — transparent reflective glass (`depthWrite:false`, no transmission).
- `mat.emissive(color, intensity=1.5)` — glowing surface material.
- `mat.rubber()` — dark charcoal tyre/hose rubber (`0x1e2022`).
- `mat.plastic(color)` — satin plastic.
- `mat.wood(color=0x7c5338)` — seeded canvas wood grain (colour + roughness + bump).
- `mat.asphalt({ seed=1, scale=1 })` — seeded aggregate asphalt (2 m tile at `scale=1`).
- `mat.concrete({ seed=1 })` — seeded concrete (2 m tile).
- `mat.brick({ color=0x8b4336, mortar=0xb5afa6, seed=1 })` — seeded running-bond brick.
- `mat.stucco(color=0xd6cfc2)` — seeded trowelled stucco.
- `mat.fabricStripes(a=0xb5332a, b=0xf2ece1)` — striped awning canvas.

### Primitives & Parts (`origin`, `default size`, `facing`)
- `box(w, h, d, material, { bevel=0.01 })` — bevelled box, metre UVs | origin: centre | faces: all.
- `extrude(points2D, depth, material, { bevel=0.005, holes=[] })` — 2D shape extruded `0..depth` along +Z | origin: `(0,0,0)` | faces: +Z.
- `lathe(points2D, material, { segments=24 })` — revolved around Y | origin: `(0,0,0)` | faces: radial.
- `tube(points3D, radius, material, { segments=24, radialSegments=10, closed=false })` — Catmull-Rom tube | origin: world points | faces: radial.
- `panel(w, h, material)` — plane with metre UVs | origin: centre | faces: +Z.
- `sign(textOrLines, { w=2, h=0.6, bg, fg, font='bold condensed sans', border, lit=0, align='center', weather=0, light=false })` — canvas-lettered sign | origin: centre | faces: +Z.
- `letters(text, { height=0.35, depth=0.05, color=0xf0e6d2, lit=0 })` — 3D raised block text | origin: X-centre, Y-centre, Z-back `0..depth` | faces: +Z.
- `window_(w, h, { cols=2, rows=2, frame, frameDepth=0.12, glass, lit=0, interior=false })` — framed window + sill | origin: centre | faces: +Z.
- `door(w=1, h=2.15, { frame, glass=true, handle='bar'|'knob', sign=null })` — framed door + threshold | origin: X-centre, `y=0` | faces: +Z.
- `shelf(w=1.6, h=1.8, d=0.45, { rows=4, seed=1, kinds=['can','box','bottle'] })` — instanced stocked shelf | origin: X/Z-centre, `y=0` | faces: +Z.
- `tubeLight(length=1.5, { color=0xdffff0, intensity=24, light=true })` — twin fluorescent + `RectAreaLight` | origin: top `y=0` | faces: -Y.
- `pump({ color=0xc82820, trim=0xf2ede4, grade='REGULAR', digits='0492', seed=1 })` — `0.95×1.75×0.6` 1970s pump + hose | origin: `y=0` | faces: +Z & -Z.
- `car({ style='sedan'|'coupe'|'wagon'|'pickup', color, seed=1, lightsOn=false })` — `~1.84×1.45×5.0` period car | origin: `y=0` | faces: +Z.
- `tree({ height=7, seed=1 })` — trunk, branches, instanced leaf clumps | origin: `y=0` | faces: radial.
- `pole({ height=8.5, crossarms=2, transformer=false })` — wood utility pole | origin: `y=0` | faces: +Z.
- `cable(a, b, { sag=0.6, radius=0.015 })` — sagging catenary cable between 3D points `a` and `b`.
- `streetLamp({ height=6.5, color=0x2f363c, lit=true })` — cobra-head sodium lamp + `SpotLight` | origin: `y=0` | arm: +Z.
- `trafficSignal({ height=5.5, state='green' })` — mast-arm 3-aspect signal | origin: `y=0` | arm & lenses: +Z.
- `kerb(length=2, { h=0.15, w=0.22 })` — bevelled concrete kerb along X | origin: X/Z-centre, `y=0`.
- `bin()` — `0.52×0.93×0.52` swing-top metal bin | origin: `y=0` | flap: +Z.
- `tyreStack(n=4)` — stacked rubber tyres (`r=0.33`) | origin: `y=0`.
- `oilCan(color=0xd49b28)` — `0.11×0.15` quart oil can | origin: `y=0`.
- `payPhone()` — `0.76×2.21×0.76` lit phone booth | origin: `y=0` | open front: +Z.
- `awning(w=3.2, depth=1.2, { a, b })` — striped sloped awning | origin: back-top `(0,0,0)` | projects: +Z.
- `facade({ w=8, storeys=2, style='brick'|'stucco', color, trim, shop:{name,awning,lit}, seed=1 })` — enclosed building (`depth=9`) | origin: X-centre, `y=0`, front `z=0` | faces: +Z.
- `place(object, { x=0, y=0, z=0, ry=0, id })` — sets position, `rotation.y` (radians), `userData.id`, `name`.
- `repeat(factory, count, step=[1,0,0])` — `Group` of `factory(i)` offset by `i * step`.

## `describe.js` JSON Format

Data-only (no expressions, no `eval`). Top-level: `{ environment?, materials?, components?, nodes }`.
Node keys: `id?, type, at?:[x,y,z], rot?:[rx,ry,rz] (degrees), scale?:n|[x,y,z], material?:name|spec, repeat?:{count,step,rotStep?}|[...], children?:[node], ...args`.
Node types: `group`, `box{size,bevel}`, `cylinder{r,r2,h,segments}`, `sphere{r,segments}`, `extrude{points,holes,depth,bevel}`, `lathe{points,segments}`, `tube{points,radius}`, `panel{w,h}`, `use{component,override:{material}}`, `light{kind:'point'|'spot'|'rect',color,intensity,distance,angle,size,target}`, and `kit.<name>` (e.g. `kit.pump`, `kit.window`).

```json
{
  "materials": { "red": { "type": "paint", "color": "#b82820" } },
  "components": { "bollard": { "type": "cylinder", "r": 0.08, "h": 0.9, "at": [0, 0.45, 0], "material": "red" } },
  "nodes": [
    { "id": "pump.1", "type": "kit.pump", "at": [6.4, 0, 5.6], "grade": "REGULAR" },
    { "type": "use", "component": "bollard", "at": [5.5, 0, 5.0], "repeat": { "count": 2, "step": [1.8, 0, 0] } }
  ]
}
```

### `environment`

Sky, sun, ambient light, fog and exposure for the whole place. Missing keys keep these defaults (dusk):

```json
{ "sky": [[0, "#26344f"], [0.3, "#56617a"], [0.5, "#b0846f"], [0.53, "#2b2d33"], [1, "#2b2d33"]],
  "skyLight": 1.0,
  "ambient": { "sky": "#9aa8cc", "ground": "#5a4c44", "intensity": 1.7 },
  "sun": { "color": "#9fb0d8", "intensity": 0.35, "from": [-27.5, 30, 17.5], "center": [7.5, 0, -2.5], "size": 90 },
  "fog": { "color": "#6d6a74", "near": 60, "far": 220 },
  "exposure": 1.35 }
```

- `sky`: colours from straight up (0) over the horizon (0.5) to straight down (1). It also lights everything by `skyLight` (0 to 3), with no shadows, also inside rooms. Same for `ambient` (0 to 5).
- `sun`: `from` points from `center` towards the sun. It casts shadows inside a square of `size` metres around `center`: keep that as small as the place allows, for sharp shadows. Intensity 0 to 12. Walls, roofs and blinds that should block it must have thickness. Glass lets it through.
- `exposure`: 0.2 to 4. Tone mapping is AgX.

## Rules
- **JS worlds** (`world.js`): `export function build({ THREE, kit, seed })` returning a `THREE.Group`. Import only `'three'`, `'three/addons/...'`, or `'kit'`.
- **JSON worlds** (`world.json`): strict JSON validated by `describe.js` (max 200,000 expanded nodes; unknown types/args/materials and component cycles throw with node path).
- **Lights**: only `tubeLight`, `streetLamp`, and `sign(..., { lit: >0, light: true })` (or explicit `light` nodes) create real Three.js lights.
