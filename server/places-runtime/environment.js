// Shared environment defaults and validation for previs-places.

export const DEFAULT_ENVIRONMENT = {
  sky: [
    [0.0, '#26344f'],
    [0.3, '#56617a'],
    [0.5, '#b0846f'],
    [0.53, '#2b2d33'],
    [1.0, '#2b2d33'],
  ],
  skyLight: 1.0,
  ambient: {
    sky: '#9aa8cc',
    ground: '#5a4c44',
    intensity: 1.7,
  },
  sun: {
    color: '#9fb0d8',
    intensity: 0.35,
    from: [-27.5, 30, 17.5],
    center: [7.5, 0, -2.5],
    size: 90,
  },
  fog: {
    color: '#6d6a74',
    near: 60,
    far: 220,
  },
  exposure: 1.35,
};

const ENV_KEYS = new Set(['sky', 'skyLight', 'ambient', 'sun', 'fog', 'exposure']);
const AMBIENT_KEYS = new Set(['sky', 'ground', 'intensity']);
const SUN_KEYS = new Set(['color', 'intensity', 'from', 'center', 'size']);
const FOG_KEYS = new Set(['color', 'near', 'far']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function assertPlainObject(val, path) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new Error(`${path}: must be an object`);
  }
}

function checkAllowedKeys(obj, allowed, path) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new Error(`${path}.${key}: unknown key`);
    }
  }
}

// Same precision as the manifest, so a saved environment always equals its source.
const round6 = (v) => Math.round(v * 1e6) / 1e6;

function assertFiniteRange(val, min, max, path) {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new Error(`${path}: must be a finite number`);
  }
  if (val < min || val > max) {
    throw new Error(`${path}: must be between ${min} and ${max} (got ${val})`);
  }
  return round6(val);
}

function assertColor(val, path) {
  if (typeof val === 'string' && HEX_COLOR_RE.test(val)) {
    return val.toLowerCase();
  }
  if (typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 0xffffff) {
    return `#${val.toString(16).padStart(6, '0')}`;
  }
  throw new Error(`${path}: invalid color (expected #rrggbb)`);
}

function assertVec3(val, path) {
  if (!Array.isArray(val) || val.length !== 3) {
    throw new Error(`${path}: must be [x, y, z]`);
  }
  return val.map((v, i) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new Error(`${path}[${i}]: must be a finite number`);
    }
    return round6(v);
  });
}

export function validateEnvironment(env, basePath = 'environment') {
  if (env === undefined || env === null) {
    return structuredClone(DEFAULT_ENVIRONMENT);
  }
  assertPlainObject(env, basePath);
  checkAllowedKeys(env, ENV_KEYS, basePath);

  const out = structuredClone(DEFAULT_ENVIRONMENT);

  if (env.sky !== undefined) {
    if (!Array.isArray(env.sky) || env.sky.length < 2 || env.sky.length > 8) {
      throw new Error(`${basePath}.sky: must have between 2 and 8 stops`);
    }
    const stops = [];
    for (let i = 0; i < env.sky.length; i += 1) {
      const entry = env.sky[i];
      if (!Array.isArray(entry) || entry.length !== 2) {
        throw new Error(`${basePath}.sky[${i}]: must be [stop, color]`);
      }
      const pos = assertFiniteRange(entry[0], 0, 1, `${basePath}.sky[${i}][0]`);
      const col = assertColor(entry[1], `${basePath}.sky[${i}][1]`);
      if (i > 0 && pos <= stops[i - 1][0]) {
        throw new Error(`${basePath}.sky[${i}][0]: stops must be strictly rising`);
      }
      stops.push([pos, col]);
    }
    if (stops[0][0] !== 0 || stops[stops.length - 1][0] !== 1) {
      throw new Error(`${basePath}.sky: stops must start at 0 and end at 1`);
    }
    out.sky = stops;
  }

  if (env.skyLight !== undefined) {
    out.skyLight = assertFiniteRange(env.skyLight, 0, 3, `${basePath}.skyLight`);
  }

  if (env.ambient !== undefined) {
    assertPlainObject(env.ambient, `${basePath}.ambient`);
    checkAllowedKeys(env.ambient, AMBIENT_KEYS, `${basePath}.ambient`);
    if (env.ambient.sky !== undefined) {
      out.ambient.sky = assertColor(env.ambient.sky, `${basePath}.ambient.sky`);
    }
    if (env.ambient.ground !== undefined) {
      out.ambient.ground = assertColor(env.ambient.ground, `${basePath}.ambient.ground`);
    }
    if (env.ambient.intensity !== undefined) {
      out.ambient.intensity = assertFiniteRange(env.ambient.intensity, 0, 5, `${basePath}.ambient.intensity`);
    }
  }

  if (env.sun !== undefined) {
    assertPlainObject(env.sun, `${basePath}.sun`);
    checkAllowedKeys(env.sun, SUN_KEYS, `${basePath}.sun`);
    if (env.sun.color !== undefined) {
      out.sun.color = assertColor(env.sun.color, `${basePath}.sun.color`);
    }
    if (env.sun.intensity !== undefined) {
      out.sun.intensity = assertFiniteRange(env.sun.intensity, 0, 12, `${basePath}.sun.intensity`);
    }
    if (env.sun.from !== undefined) {
      const from = assertVec3(env.sun.from, `${basePath}.sun.from`);
      if (Math.hypot(from[0], from[1], from[2]) === 0) {
        throw new Error(`${basePath}.sun.from: direction vector cannot be zero`);
      }
      out.sun.from = from;
    }
    if (env.sun.center !== undefined) {
      out.sun.center = assertVec3(env.sun.center, `${basePath}.sun.center`);
    }
    if (env.sun.size !== undefined) {
      out.sun.size = assertFiniteRange(env.sun.size, 5, 200, `${basePath}.sun.size`);
    }
  }

  if (env.fog !== undefined) {
    assertPlainObject(env.fog, `${basePath}.fog`);
    checkAllowedKeys(env.fog, FOG_KEYS, `${basePath}.fog`);
    if (env.fog.color !== undefined) {
      out.fog.color = assertColor(env.fog.color, `${basePath}.fog.color`);
    }
    if (env.fog.near !== undefined) {
      out.fog.near = assertFiniteRange(env.fog.near, 0, 1e6, `${basePath}.fog.near`);
    }
    if (env.fog.far !== undefined) {
      out.fog.far = assertFiniteRange(env.fog.far, 0, 1e6, `${basePath}.fog.far`);
    }
    if (out.fog.near >= out.fog.far) {
      throw new Error(`${basePath}.fog: near (${out.fog.near}) must be less than far (${out.fog.far})`);
    }
  }

  if (env.exposure !== undefined) {
    out.exposure = assertFiniteRange(env.exposure, 0.2, 4, `${basePath}.exposure`);
  }

  return out;
}
