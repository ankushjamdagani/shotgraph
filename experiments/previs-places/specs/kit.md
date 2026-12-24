Work ONLY inside experiments/previs-places/. Do not touch client/, server/, e2e/, or any config. Do not install packages. Read shot.js and brief.md there first (do not edit them). Another agent is writing capture.mjs and page.js in the same folder: do not create or edit those.

Write three files: kit.js, describe.js, KIT.md. Plain browser ES modules, three r187, `import * as THREE from 'three'` and 'three/addons/...' only. No Math.random, Date.now, fetch, or image files. All textures are drawn on canvas from a seeded generator. Units metres, Y up.

These are the shared parts that two model-written worlds will be built from, seen as close as 1 m at 35 mm. Shape quality matters: real thickness, bevels, seams and small parts, not plain boxes.

## kit.js exports
- rng(seed) -> function returning 0..1 (mulberry32). hash(string) -> seed.
- mat: cached material makers. paint(color,{rough,metal,wear}), metal(color,{rough}), glass({tint,opacity}) (MeshPhysicalMaterial or Standard, transparent, NOT transmission, depthWrite false, with visible reflections), emissive(color,intensity), rubber(), plastic(color), wood(color), asphalt({seed,scale}), concrete({seed}), brick({color,mortar,seed}), stucco(color), fabricStripes(a,b). The textured ones use canvas colour + roughness (and bump where useful) with world-scale repeat, anisotropy 8, SRGB colour space for colour maps only. Same arguments return the same material.
- box(w,h,d,material,{bevel=0.01}) -> Mesh, origin at centre, properly bevelled (RoundedBoxGeometry; plain BoxGeometry if bevel 0), with UVs in metres so textures do not stretch.
- extrude(points2D, depth, material,{bevel}), lathe(points2D, material), tube(points3D, radius, material,{segments}), panel(w,h,material).
- sign(text or lines[], {w,h,bg,fg,font='bold condensed sans', border, lit=0..n, align, weather}) -> Group: a thin box with the lettering canvas on its front (+Z); at least 256 px per metre, max 2048 px; mipmaps; readable. Text shrinks to fit. lit>0 makes the face emissive using the canvas as emissiveMap.
- letters(text,{height,depth,color,lit}) -> raised lettering made from canvas-textured or simple stroke geometry, readable from 25 m.
- window_(w,h,{cols,rows,frame,frameDepth,glass,lit,interior}) -> framed glazing with mullions, sill and depth. door(w,h,{frame,glass,handle:'bar'|'knob',sign}).
- shelf(w,h,d,{rows,seed,kinds}) -> shelving unit full of instanced cans, boxes and bottles in varied colours with small label bands (InstancedMesh, few draw calls).
- tubeLight(length,{color=0xdffff0,intensity,light=true}) -> housing, end caps, two glowing tubes, pointing down, plus one RectAreaLight or SpotLight when light is true.
- pump({color,trim,grade,digits,seed}) -> complete 1970s fuel pump, 0.95 x 1.75 x 0.6, base at y=0, front +Z and back -Z both detailed, side seams, rounded top, glass meter with digit wheels, grade plate, nozzle in a holster, hose as a hanging curve.
- car({style:'sedan'|'coupe'|'wagon'|'pickup',color,seed,lightsOn}) -> period car about 5 m long along +Z (front +Z), tyres on y=0: shaped lower body with wheel arches and tapered greenhouse from extruded profiles, glass, chrome bumpers, grille, head and tail lamps, wheels with hubcaps, plates, mirrors, door seams.
- tree({height,seed}) -> trunk with branches and layered instanced leaf cards or clumps, not a cone or a ball.
- pole({height,crossarms,transformer}), cable(a,b,{sag,radius}), streetLamp({height,color,lit}), trafficSignal({height,state}), kerb(length,{h,w}), bin(), tyreStack(n), oilCan(color), payPhone(), awning(w,depth,{a,b}).
- facade({w,storeys,style:'brick'|'stucco',color,trim,shop:{name,awning,lit},seed}) -> a two or three storey shopfront with recessed shop windows, door, upper windows with sills, cornice, parapet, side and back walls and a roof. Front faces +Z, ground at y=0, centred on X, depth 9.
- place(object,{x,y,z,ry,id}) -> sets the transform, userData.id and name; returns the object. repeat(factory,count,step:[x,y,z]) -> Group.
Share geometry and materials wherever the same arguments repeat. Limit real lights: only tubeLight, streetLamp, and lit signs with an explicit light:true create one.

## describe.js
export function describe(doc,{THREE,kit,seed}) -> THREE.Group. A strict, safe interpreter: data only, no expressions, no eval. Document:
{ "materials": { name: { "type": "paint"|"brick"|..., ...args } },
  "components": { name: node },
  "nodes": [ node ] }
node = { id?, type, at?:[x,y,z], rot?:[x,y,z] in degrees, scale?:number|[x,y,z], material?: name or inline material, repeat?: { count, step:[x,y,z], rotStep?:[x,y,z] } or an array of these for grids, children?:[node], ...args }
types: group; box{size,bevel}; cylinder{r,r2,h,segments}; sphere{r}; extrude{points,holes?,depth,bevel}; lathe{points}; tube{points,radius}; panel{w,h}; use{component, override?:{material}}; light{kind:'point'|'spot'|'rect',color,intensity,distance,angle,size,target}; and one type per kit function named kit.<name> with its arguments (kit.sign, kit.window, kit.car, ...). The structured form must be able to describe new shapes, not only kit parts, so extrude, lathe, tube, repeat and components must work well and nest.
Validate and throw errors that name the node path and the problem (unknown type, unknown material, unknown argument, missing size, component cycle, over 200000 expanded nodes). Merge or instance repeated simple shapes where easy.

## KIT.md
A compact reference for a model that will use the kit: each function's signature, default size, origin and which way it faces, one line each; the node format with a short example; both forms' rules. Under 250 lines.

## Prove it works
Write experiments/previs-places/worlds/kit-js/world.js (export function build({THREE,kit,seed}) returning a THREE.Group; import nothing) and experiments/previs-places/worlds/kit-json/world.json, each placing one of EVERY kit part, spread around x 1..14, z -8..4 on an asphalt ground, so they are visible from camera (13,1.6,2) looking to (3,1.4,1).
The other agent's capture.mjs renders them. When experiments/previs-places/capture.mjs exists (check with ls; if not there yet, do your other work first), run, one simple command per call, no pipes or &&:
  node experiments/previs-places/capture.mjs --world experiments/previs-places/worlds/kit-js/world.js --out experiments/previs-places/worlds/kit-js/out
  node experiments/previs-places/capture.mjs --world experiments/previs-places/worlds/kit-json/world.json --out experiments/previs-places/worlds/kit-json/out
LOOK at the images (sheet.jpg and scout-forecourt.png) and fix what looks wrong: floating parts, wrong facing, unreadable signs, black materials, cars that look like boxes. You cannot rm. Report what you built, the printed summaries, and anything unfinished.
