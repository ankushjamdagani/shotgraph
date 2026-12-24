// Fixed render constants and data-driven site camera/id helpers.
export const FPS = 24;
export const DURATION = 8;
export const FRAMES = FPS * DURATION;
export const WIDTH = 1280;
export const HEIGHT = 720;
const SENSOR_HEIGHT_MM = 36 * 9 / 16; // 16:9 crop of a 36 mm wide gate

export const fovFor = (mm) => 2 * Math.atan(SENSOR_HEIGHT_MM / 2 / mm) * 180 / Math.PI;

function assertVec3(v, path) {
  if (!Array.isArray(v) || v.length !== 3) {
    throw new Error(`${path}: must be [x, y, z]`);
  }
  for (let i = 0; i < 3; i += 1) {
    if (typeof v[i] !== 'number' || !Number.isFinite(v[i])) {
      throw new Error(`${path}[${i}]: must be a finite number`);
    }
  }
  return [v[0], v[1], v[2]];
}

function assertCamSpec(spec, path) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new Error(`${path}: must be an object`);
  }
  const position = assertVec3(spec.position, `${path}.position`);
  const target = assertVec3(spec.target, `${path}.target`);
  if (typeof spec.mm !== 'number' || !Number.isFinite(spec.mm) || spec.mm <= 0) {
    throw new Error(`${path}.mm: must be a positive finite number`);
  }
  return { position, target, mm: spec.mm };
}

export function smoothstep(p) {
  return p * p * (3 - 2 * p);
}

export function interpolateVec3Keys(keys, t) {
  if (t <= keys[0].t) return [...keys[0].position];
  const last = keys[keys.length - 1];
  if (t >= last.t) return [...last.position];
  let idx = 0;
  while (idx + 1 < keys.length && keys[idx + 1].t < t) {
    idx += 1;
  }
  const a = keys[idx];
  const b = keys[idx + 1];
  const s = smoothstep((t - a.t) / (b.t - a.t));
  return [
    a.position[0] + (b.position[0] - a.position[0]) * s,
    a.position[1] + (b.position[1] - a.position[1]) * s,
    a.position[2] + (b.position[2] - a.position[2]) * s,
  ];
}

function assertStandInPose(item, path) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error(`${path}: must be an object`);
  }
  if (typeof item.name !== 'string' || !item.name.trim()) {
    throw new Error(`${path}.name: must be a non-empty string`);
  }
  if (typeof item.height !== 'number' || !Number.isFinite(item.height) || item.height <= 0) {
    throw new Error(`${path}.height: must be a positive finite number`);
  }
  const position = assertVec3(item.position, `${path}.position`);
  return { name: item.name.trim(), height: item.height, position };
}

function validateStandIns(standIns, scoutNames) {
  if (!standIns || typeof standIns !== 'object' || Array.isArray(standIns)) {
    throw new Error('site.standIns must be an object');
  }
  if (!standIns.scouts || typeof standIns.scouts !== 'object' || Array.isArray(standIns.scouts)) {
    throw new Error('site.standIns.scouts must be an object');
  }
  const scouts = Object.create(null);
  for (const name of Object.keys(standIns.scouts)) {
    if (!scoutNames.includes(name)) {
      throw new Error(`site.standIns.scouts: unknown scout "${name}"`);
    }
    const list = standIns.scouts[name];
    if (!Array.isArray(list)) {
      throw new Error(`site.standIns.scouts.${name} must be an array`);
    }
    scouts[name] = list.map((item, i) => assertStandInPose(item, `site.standIns.scouts.${name}[${i}]`));
  }

  if (!Array.isArray(standIns.track)) {
    throw new Error('site.standIns.track must be an array');
  }
  const track = standIns.track.map((entry, i) => {
    const p = `site.standIns.track[${i}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`${p}: must be an object`);
    }
    if (typeof entry.name !== 'string' || !entry.name.trim()) {
      throw new Error(`${p}.name: must be a non-empty string`);
    }
    if (typeof entry.height !== 'number' || !Number.isFinite(entry.height) || entry.height <= 0) {
      throw new Error(`${p}.height: must be a positive finite number`);
    }
    if (!Array.isArray(entry.keys) || entry.keys.length === 0) {
      throw new Error(`${p}.keys: must be a non-empty array`);
    }
    const keys = entry.keys.map((k, j) => {
      if (!k || typeof k !== 'object' || Array.isArray(k)) {
        throw new Error(`${p}.keys[${j}]: must be an object`);
      }
      if (typeof k.t !== 'number' || !Number.isFinite(k.t)) {
        throw new Error(`${p}.keys[${j}].t: must be a finite number`);
      }
      if (j > 0 && k.t <= entry.keys[j - 1].t) {
        throw new Error(`${p}.keys[${j}].t (${k.t}) must be strictly greater than previous key (${entry.keys[j - 1].t})`);
      }
      const position = assertVec3(k.position, `${p}.keys[${j}].position`);
      return { t: k.t, position };
    });
    return { name: entry.name.trim(), height: entry.height, keys };
  });

  return { scouts, track };
}

export function makeShot(site) {
  if (!site || typeof site !== 'object' || Array.isArray(site)) {
    throw new Error('site.json must be an object');
  }

  if (!Array.isArray(site.ids)) {
    throw new Error('site.ids must be an array of strings');
  }
  const ids = site.ids.map((id, i) => {
    if (typeof id !== 'string' || !id.trim()) {
      throw new Error(`site.ids[${i}]: must be a non-empty string`);
    }
    return id.trim();
  });

  if (!site.scouts || typeof site.scouts !== 'object' || Array.isArray(site.scouts)) {
    throw new Error('site.scouts must be an object');
  }
  const scoutNames = Object.keys(site.scouts);
  if (scoutNames.length === 0) {
    throw new Error('site.scouts must define at least one scout camera');
  }
  const scouts = Object.create(null);
  for (const name of scoutNames) {
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(name)) {
      throw new Error(`site.scouts: "${name}" must be lower-case letters, digits and dashes`);
    }
    scouts[name] = assertCamSpec(site.scouts[name], `site.scouts.${name}`);
  }

  if (!Array.isArray(site.track) || site.track.length === 0) {
    throw new Error('site.track must be a non-empty array of camera keys');
  }
  const track = site.track.map((k, i) => {
    const cam = assertCamSpec(k, `site.track[${i}]`);
    if (typeof k.t !== 'number' || !Number.isFinite(k.t)) {
      throw new Error(`site.track[${i}].t: must be a finite number`);
    }
    if (i > 0 && k.t <= site.track[i - 1].t) {
      throw new Error(`site.track[${i}].t (${k.t}) must be strictly greater than previous key (${site.track[i - 1].t})`);
    }
    return { t: k.t, ...cam };
  });

  if (!Array.isArray(site.trackTimes) || site.trackTimes.length === 0) {
    throw new Error('site.trackTimes must be a non-empty array of finite numbers');
  }
  const trackTimes = site.trackTimes.map((t, i) => {
    if (typeof t !== 'number' || !Number.isFinite(t)) {
      throw new Error(`site.trackTimes[${i}]: must be a finite number`);
    }
    return t;
  });
  const stillNames = trackTimes.map((t) => t.toFixed(2));
  if (new Set(stillNames).size !== stillNames.length) {
    throw new Error('site.trackTimes: two times give the same picture name (rounded to 0.01 s)');
  }

  function trackCamera(t) {
    if (t <= track[0].t) {
      const k = track[0];
      return { position: [...k.position], target: [...k.target], mm: k.mm };
    }
    const last = track[track.length - 1];
    if (t >= last.t) {
      return { position: [...last.position], target: [...last.target], mm: last.mm };
    }
    let idx = 0;
    while (idx + 1 < track.length && track[idx + 1].t < t) {
      idx += 1;
    }
    const a = track[idx];
    const b = track[idx + 1];
    const s = smoothstep((t - a.t) / (b.t - a.t));
    return {
      position: [
        a.position[0] + (b.position[0] - a.position[0]) * s,
        a.position[1] + (b.position[1] - a.position[1]) * s,
        a.position[2] + (b.position[2] - a.position[2]) * s,
      ],
      target: [
        a.target[0] + (b.target[0] - a.target[0]) * s,
        a.target[1] + (b.target[1] - a.target[1]) * s,
        a.target[2] + (b.target[2] - a.target[2]) * s,
      ],
      mm: a.mm + (b.mm - a.mm) * s,
    };
  }

  const standIns = site.standIns !== undefined ? validateStandIns(site.standIns, scoutNames) : null;

  function trackStandIns(t) {
    if (!standIns) return [];
    return standIns.track.map((entry) => ({
      name: entry.name,
      height: entry.height,
      position: interpolateVec3Keys(entry.keys, t),
    }));
  }

  return { ids, scouts, trackTimes, trackCamera, standIns, trackStandIns };
}
