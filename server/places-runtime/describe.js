// Safe, data-only scene interpreter for previs-places JSON worlds.
// No eval, no expressions, no dynamic code.

const COMMON_KEYS = new Set([
  'id',
  'type',
  'at',
  'rot',
  'scale',
  'material',
  'repeat',
  'children',
]);

const TYPE_ALLOWED_KEYS = {
  group: new Set([]),
  box: new Set(['size', 'bevel']),
  cylinder: new Set(['r', 'r2', 'h', 'segments']),
  sphere: new Set(['r', 'segments']),
  extrude: new Set(['points', 'holes', 'depth', 'bevel']),
  lathe: new Set(['points', 'segments']),
  tube: new Set(['points', 'radius', 'segments', 'radialSegments', 'closed']),
  panel: new Set(['w', 'h']),
  use: new Set(['component', 'override']),
  light: new Set(['kind', 'color', 'intensity', 'distance', 'angle', 'size', 'target']),
  'kit.sign': new Set(['text', 'lines', 'w', 'h', 'bg', 'fg', 'font', 'border', 'lit', 'align', 'weather', 'light', 'depth']),
  'kit.letters': new Set(['text', 'height', 'depth', 'color', 'lit']),
  'kit.window': new Set(['w', 'h', 'cols', 'rows', 'frame', 'frameDepth', 'glass', 'lit', 'interior']),
  'kit.window_': new Set(['w', 'h', 'cols', 'rows', 'frame', 'frameDepth', 'glass', 'lit', 'interior']),
  'kit.door': new Set(['w', 'h', 'frame', 'glass', 'handle', 'sign']),
  'kit.shelf': new Set(['w', 'h', 'd', 'rows', 'seed', 'kinds']),
  'kit.tubeLight': new Set(['length', 'color', 'intensity', 'light']),
  'kit.pump': new Set(['color', 'trim', 'grade', 'digits', 'seed']),
  'kit.car': new Set(['style', 'color', 'seed', 'lightsOn']),
  'kit.tree': new Set(['height', 'seed']),
  'kit.pole': new Set(['height', 'crossarms', 'transformer']),
  'kit.cable': new Set(['a', 'b', 'sag', 'radius']),
  'kit.streetLamp': new Set(['height', 'color', 'lit']),
  'kit.trafficSignal': new Set(['height', 'state']),
  'kit.kerb': new Set(['length', 'h', 'w']),
  'kit.bin': new Set([]),
  'kit.tyreStack': new Set(['n']),
  'kit.oilCan': new Set(['color']),
  'kit.payPhone': new Set([]),
  'kit.awning': new Set(['w', 'depth', 'a', 'b']),
  'kit.facade': new Set(['w', 'storeys', 'style', 'color', 'trim', 'shop', 'seed']),
};

const MAX_EXPANDED_NODES = 200000;

function resolveMaterialSpec(spec, kit, matMap, path) {
  if (spec === undefined || spec === null) return null;
  if (typeof spec === 'string') {
    if (!matMap.has(spec)) {
      throw new Error(`${path}: unknown material "${spec}"`);
    }
    return matMap.get(spec);
  }
  if (typeof spec !== 'object' || Array.isArray(spec)) {
    throw new Error(`${path}: invalid material specification`);
  }
  const { type, ...args } = spec;
  if (!type || typeof kit.mat[type] !== 'function') {
    throw new Error(`${path}: unknown material type "${type}"`);
  }
  switch (type) {
    case 'paint':
      return kit.mat.paint(args.color, args);
    case 'metal':
      return kit.mat.metal(args.color, args);
    case 'glass':
      return kit.mat.glass(args);
    case 'emissive':
      return kit.mat.emissive(args.color, args.intensity);
    case 'rubber':
      return kit.mat.rubber();
    case 'plastic':
      return kit.mat.plastic(args.color);
    case 'wood':
      return kit.mat.wood(args.color);
    case 'asphalt':
      return kit.mat.asphalt(args);
    case 'concrete':
      return kit.mat.concrete(args);
    case 'brick':
      return kit.mat.brick(args);
    case 'stucco':
      return kit.mat.stucco(args.color);
    case 'fabricStripes':
      return kit.mat.fabricStripes(args.a, args.b);
    default:
      throw new Error(`${path}: unknown material type "${type}"`);
  }
}

function applyTransform(obj, node, path) {
  if (node.at !== undefined) {
    if (!Array.isArray(node.at) || node.at.length !== 3) {
      throw new Error(`${path}: "at" must be [x, y, z]`);
    }
    obj.position.set(Number(node.at[0]), Number(node.at[1]), Number(node.at[2]));
  }
  if (node.rot !== undefined) {
    if (!Array.isArray(node.rot) || node.rot.length !== 3) {
      throw new Error(`${path}: "rot" must be [rx, ry, rz] in degrees`);
    }
    const d2r = Math.PI / 180;
    obj.rotation.set(node.rot[0] * d2r, node.rot[1] * d2r, node.rot[2] * d2r);
  }
  if (node.scale !== undefined) {
    if (typeof node.scale === 'number') {
      obj.scale.setScalar(node.scale);
    } else if (Array.isArray(node.scale) && node.scale.length === 3) {
      obj.scale.set(Number(node.scale[0]), Number(node.scale[1]), Number(node.scale[2]));
    } else {
      throw new Error(`${path}: "scale" must be a number or [x, y, z]`);
    }
  }
  if (node.id !== undefined && node.id !== null && node.id !== '') {
    obj.userData.id = node.id;
    obj.name = String(node.id);
  }
}

function buildKitNode(node, kit, path) {
  const fnName = node.type.slice(4); // strip 'kit.'
  switch (fnName) {
    case 'sign':
      return kit.sign(node.lines ?? node.text ?? '', node);
    case 'letters':
      return kit.letters(node.text ?? '', node);
    case 'window':
    case 'window_':
      return kit.window_(node.w ?? 1.2, node.h ?? 1.4, node);
    case 'door':
      return kit.door(node.w ?? 1.0, node.h ?? 2.15, node);
    case 'shelf':
      return kit.shelf(node.w ?? 1.6, node.h ?? 1.8, node.d ?? 0.45, node);
    case 'tubeLight':
      return kit.tubeLight(node.length ?? 1.5, node);
    case 'pump':
      return kit.pump(node);
    case 'car':
      return kit.car(node);
    case 'tree':
      return kit.tree(node);
    case 'pole':
      return kit.pole(node);
    case 'cable':
      if (!Array.isArray(node.a) || !Array.isArray(node.b)) {
        throw new Error(`${path}: kit.cable requires "a" and "b" [x,y,z]`);
      }
      return kit.cable(node.a, node.b, node);
    case 'streetLamp':
      return kit.streetLamp(node);
    case 'trafficSignal':
      return kit.trafficSignal(node);
    case 'kerb':
      return kit.kerb(node.length ?? 2.0, node);
    case 'bin':
      return kit.bin();
    case 'tyreStack':
      return kit.tyreStack(node.n ?? 4);
    case 'oilCan':
      return kit.oilCan(node.color);
    case 'payPhone':
      return kit.payPhone();
    case 'awning':
      return kit.awning(node.w ?? 3.2, node.depth ?? 1.2, node);
    case 'facade':
      return kit.facade(node);
    default:
      throw new Error(`${path}: unknown type "${node.type}"`);
  }
}

function buildLightNode(node, THREE, path) {
  const kind = node.kind;
  const color = node.color !== undefined ? node.color : 0xffffff;
  const intensity = node.intensity !== undefined ? node.intensity : 1;
  if (kind === 'point') {
    return new THREE.PointLight(color, intensity, node.distance ?? 15, 2);
  }
  if (kind === 'spot') {
    const s = new THREE.SpotLight(
      color,
      intensity,
      node.distance ?? 20,
      node.angle !== undefined ? node.angle : Math.PI / 4,
      0.4,
      1.5
    );
    if (Array.isArray(node.target) && node.target.length === 3) {
      s.target.position.set(node.target[0], node.target[1], node.target[2]);
      const g = new THREE.Group();
      g.add(s, s.target);
      return g;
    }
    return s;
  }
  if (kind === 'rect') {
    const [w, h] = Array.isArray(node.size) ? node.size : [1, 1];
    const r = new THREE.RectAreaLight(color, intensity, w, h);
    if (Array.isArray(node.target) && node.target.length === 3) {
      r.lookAt(node.target[0], node.target[1], node.target[2]);
    }
    return r;
  }
  throw new Error(`${path}: unknown light kind "${kind}"`);
}

function expandRepeatTransforms(repeatSpec, path) {
  const specs = Array.isArray(repeatSpec) ? repeatSpec : [repeatSpec];
  let transforms = [{ pos: [0, 0, 0], rot: [0, 0, 0] }];
  for (let sIdx = 0; sIdx < specs.length; sIdx++) {
    const spec = specs[sIdx];
    if (!spec || typeof spec !== 'object' || typeof spec.count !== 'number' || spec.count < 0) {
      throw new Error(`${path}.repeat[${sIdx}]: invalid repeat specification`);
    }
    const count = Math.floor(spec.count);
    const step = Array.isArray(spec.step) && spec.step.length === 3 ? spec.step : [0, 0, 0];
    const rotStep = Array.isArray(spec.rotStep) && spec.rotStep.length === 3 ? spec.rotStep : [0, 0, 0];
    const next = [];
    for (const t of transforms) {
      for (let i = 0; i < count; i++) {
        next.push({
          pos: [t.pos[0] + step[0] * i, t.pos[1] + step[1] * i, t.pos[2] + step[2] * i],
          rot: [t.rot[0] + rotStep[0] * i, t.rot[1] + rotStep[1] * i, t.rot[2] + rotStep[2] * i],
        });
      }
    }
    transforms = next;
  }
  return transforms;
}

export function describe(doc, { THREE, kit, seed = 1 }) {
  if (!doc || typeof doc !== 'object') {
    throw new Error('describe: document must be an object');
  }

  // 1. Resolve named materials
  const matMap = new Map();
  if (doc.materials) {
    if (typeof doc.materials !== 'object' || Array.isArray(doc.materials)) {
      throw new Error('materials: must be an object');
    }
    for (const [name, spec] of Object.entries(doc.materials)) {
      matMap.set(name, resolveMaterialSpec(spec, kit, matMap, `materials.${name}`));
    }
  }

  const components = doc.components || {};
  const counter = { count: 0 };
  const defaultMat = kit.mat.paint(0xcccccc);

  function buildSingleNode(node, path, compStack, inheritedMat) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      throw new Error(`${path}: node must be an object`);
    }
    counter.count++;
    if (counter.count > MAX_EXPANDED_NODES) {
      throw new Error(`${path}: exceeded maximum ${MAX_EXPANDED_NODES} expanded nodes`);
    }

    const type = node.type;
    if (!type || !TYPE_ALLOWED_KEYS[type]) {
      throw new Error(`${path}: unknown type "${type}"`);
    }

    const allowed = TYPE_ALLOWED_KEYS[type];
    for (const k of Object.keys(node)) {
      if (!COMMON_KEYS.has(k) && !allowed.has(k)) {
        throw new Error(`${path}: unknown argument "${k}" for type "${type}"`);
      }
    }

    const nodeMat = node.material !== undefined
      ? resolveMaterialSpec(node.material, kit, matMap, `${path}.material`)
      : inheritedMat;
    const matToUse = nodeMat || defaultMat;

    let obj;
    if (type === 'group') {
      obj = new THREE.Group();
    } else if (type === 'box') {
      if (!Array.isArray(node.size) || node.size.length !== 3) {
        throw new Error(`${path}: missing or invalid "size" [w, h, d] for box`);
      }
      obj = kit.box(node.size[0], node.size[1], node.size[2], matToUse, {
        bevel: node.bevel !== undefined ? node.bevel : 0.01,
      });
    } else if (type === 'cylinder') {
      if (typeof node.r !== 'number' || typeof node.h !== 'number') {
        throw new Error(`${path}: cylinder requires numeric "r" and "h"`);
      }
      const r2 = node.r2 !== undefined ? node.r2 : node.r;
      const geo = new THREE.CylinderGeometry(node.r, r2, node.h, node.segments ?? 16);
      obj = new THREE.Mesh(geo, matToUse);
    } else if (type === 'sphere') {
      if (typeof node.r !== 'number') {
        throw new Error(`${path}: sphere requires numeric "r"`);
      }
      const segs = node.segments ?? 16;
      const geo = new THREE.SphereGeometry(node.r, segs, Math.max(8, Math.floor(segs * 0.75)));
      obj = new THREE.Mesh(geo, matToUse);
    } else if (type === 'extrude') {
      if (!Array.isArray(node.points) || typeof node.depth !== 'number') {
        throw new Error(`${path}: extrude requires "points" and numeric "depth"`);
      }
      obj = kit.extrude(node.points, node.depth, matToUse, {
        bevel: node.bevel !== undefined ? node.bevel : 0.005,
        holes: node.holes,
      });
    } else if (type === 'lathe') {
      if (!Array.isArray(node.points)) {
        throw new Error(`${path}: lathe requires "points"`);
      }
      obj = kit.lathe(node.points, matToUse, { segments: node.segments ?? 24 });
    } else if (type === 'tube') {
      if (!Array.isArray(node.points) || typeof node.radius !== 'number') {
        throw new Error(`${path}: tube requires "points" and numeric "radius"`);
      }
      obj = kit.tube(node.points, node.radius, matToUse, {
        segments: node.segments ?? 24,
        radialSegments: node.radialSegments ?? 10,
        closed: !!node.closed,
      });
    } else if (type === 'panel') {
      if (typeof node.w !== 'number' || typeof node.h !== 'number') {
        throw new Error(`${path}: panel requires numeric "w" and "h"`);
      }
      obj = kit.panel(node.w, node.h, matToUse);
    } else if (type === 'light') {
      obj = buildLightNode(node, THREE, path);
    } else if (type === 'use') {
      const compName = node.component;
      if (!compName || !components[compName]) {
        throw new Error(`${path}: unknown component "${compName}"`);
      }
      if (compStack.has(compName)) {
        throw new Error(`${path}: component cycle detected (${[...compStack, compName].join(' -> ')})`);
      }
      const nextStack = new Set(compStack);
      nextStack.add(compName);
      const overrideMat = node.override?.material !== undefined
        ? resolveMaterialSpec(node.override.material, kit, matMap, `${path}.override.material`)
        : nodeMat;
      obj = buildNode(components[compName], `${path}<${compName}>`, nextStack, overrideMat);
    } else if (type.startsWith('kit.')) {
      obj = buildKitNode(node, kit, path);
    }

    applyTransform(obj, node, path);

    if (Array.isArray(node.children)) {
      for (let i = 0; i < node.children.length; i++) {
        const child = buildNode(node.children[i], `${path}.children[${i}]`, compStack, nodeMat);
        obj.add(child);
      }
    }
    return obj;
  }

  function buildNode(node, path, compStack, inheritedMat) {
    if (!node || typeof node !== 'object') {
      throw new Error(`${path}: node must be an object`);
    }
    if (!node.repeat) {
      return buildSingleNode(node, path, compStack, inheritedMat);
    }

    const transforms = expandRepeatTransforms(node.repeat, path);
    if (counter.count + transforms.length > MAX_EXPANDED_NODES) {
      throw new Error(`${path}: exceeded maximum ${MAX_EXPANDED_NODES} expanded nodes`);
    }

    // Fast-path instancing for repeated simple primitive shapes without children or id
    const isSimplePrim =
      (node.type === 'box' || node.type === 'cylinder' || node.type === 'sphere') &&
      (!node.children || node.children.length === 0) &&
      !node.id;

    if (isSimplePrim && transforms.length > 1) {
      const proto = buildSingleNode({ ...node, repeat: undefined, at: undefined, rot: undefined }, path, compStack, inheritedMat);
      counter.count += transforms.length - 1;
      const inst = new THREE.InstancedMesh(proto.geometry, proto.material, transforms.length);
      const dummy = new THREE.Object3D();
      const basePos = Array.isArray(node.at) ? node.at : [0, 0, 0];
      const baseRot = Array.isArray(node.rot) ? node.rot : [0, 0, 0];
      const d2r = Math.PI / 180;
      for (let i = 0; i < transforms.length; i++) {
        const t = transforms[i];
        dummy.position.set(basePos[0] + t.pos[0], basePos[1] + t.pos[1], basePos[2] + t.pos[2]);
        dummy.rotation.set((baseRot[0] + t.rot[0]) * d2r, (baseRot[1] + t.rot[1]) * d2r, (baseRot[2] + t.rot[2]) * d2r);
        if (typeof node.scale === 'number') dummy.scale.setScalar(node.scale);
        else if (Array.isArray(node.scale)) dummy.scale.set(node.scale[0], node.scale[1], node.scale[2]);
        else dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      return inst;
    }

    const g = new THREE.Group();
    const d2r = Math.PI / 180;
    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i];
      const item = buildSingleNode({ ...node, repeat: undefined }, `${path}[${i}]`, compStack, inheritedMat);
      item.position.x += t.pos[0];
      item.position.y += t.pos[1];
      item.position.z += t.pos[2];
      item.rotation.x += t.rot[0] * d2r;
      item.rotation.y += t.rot[1] * d2r;
      item.rotation.z += t.rot[2] * d2r;
      g.add(item);
    }
    return g;
  }

  const root = new THREE.Group();
  root.userData.seed = seed;
  const nodes = Array.isArray(doc.nodes) ? doc.nodes : [];
  for (let i = 0; i < nodes.length; i++) {
    root.add(buildNode(nodes[i], `nodes[${i}]`, new Set(), null));
  }
  return root;
}
