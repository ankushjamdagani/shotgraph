import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeZone } from './mergeZone.js';

function countMeshes(root) {
  let meshes = 0;
  let instanced = 0;
  let totalTriangles = 0;
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const geo = obj.geometry;
    const cnt = geo.index ? geo.index.count : geo.attributes.position.count;
    const mult = obj.isInstancedMesh ? obj.count : 1;
    totalTriangles += Math.round((cnt / 3) * mult);
    if (obj.isInstancedMesh) instanced += 1;
    else meshes += 1;
  });
  return { meshes, instanced, totalTriangles };
}

function makeDataTex(r, g, b, a, w = 4, h = 4) {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function computeWorldAreaAndNormalDot(root) {
  root.updateMatrixWorld(true);
  let area = 0;
  let negDotArea = 0;
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const cross = new THREE.Vector3();
  const n0 = new THREE.Vector3();
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();
  const nMean = new THREE.Vector3();
  const faceNormal = new THREE.Vector3();
  const instMat = new THREE.Matrix4();
  const worldMat = new THREE.Matrix4();
  const normalMat = new THREE.Matrix3();

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const geo = obj.geometry;
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const idx = geo.index;
    const count = idx ? idx.count : pos.count;
    const instances = obj.isInstancedMesh ? obj.count : 1;

    for (let inst = 0; inst < instances; inst += 1) {
      if (obj.isInstancedMesh) {
        obj.getMatrixAt(inst, instMat);
        worldMat.multiplyMatrices(obj.matrixWorld, instMat);
      } else {
        worldMat.copy(obj.matrixWorld);
      }
      const mirrored = worldMat.determinant() < 0;
      normalMat.getNormalMatrix(worldMat);

      for (let i = 0; i < count; i += 3) {
        const i0 = idx ? idx.getX(i) : i;
        const i1 = idx ? idx.getX(i + 1) : i + 1;
        const i2 = idx ? idx.getX(i + 2) : i + 2;
        v0.fromBufferAttribute(pos, i0).applyMatrix4(worldMat);
        v1.fromBufferAttribute(pos, i1).applyMatrix4(worldMat);
        v2.fromBufferAttribute(pos, i2).applyMatrix4(worldMat);
        e1.subVectors(v1, v0);
        e2.subVectors(v2, v0);
        cross.crossVectors(e1, e2);
        const triArea = 0.5 * cross.length();
        area += triArea;

        faceNormal.copy(cross).normalize();
        if (mirrored) faceNormal.negate();

        n0.fromBufferAttribute(norm, i0).applyMatrix3(normalMat).normalize();
        n1.fromBufferAttribute(norm, i1).applyMatrix3(normalMat).normalize();
        n2.fromBufferAttribute(norm, i2).applyMatrix3(normalMat).normalize();
        nMean.copy(n0).add(n1).add(n2).multiplyScalar(1 / 3);
        if (faceNormal.dot(nMean) < 0) negDotArea += triArea;
      }
    }
  });
  return { area, negDotArea };
}

test('mergeZone actually reduces draw calls (fails if mergeZone does nothing)', () => {
  const root = new THREE.Group();
  root.userData.id = 'z';
  const mat = new THREE.MeshStandardMaterial({ color: 0x336699 });
  for (let i = 0; i < 10; i += 1) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
    m.position.set(i * 2, 0, 0);
    root.add(m);
  }
  mergeZone(root, { THREE });
  const stats = countMeshes(root);
  assert.equal(stats.meshes, 1);
  assert.equal(stats.totalTriangles, 120);
  assert.equal(root.children[0].userData.placeMerged, true);
});

test('nested identity groups with big geometry do not double-count or self-contain', () => {
  const root = new THREE.Group();
  root.userData.id = 'z';
  const mat = new THREE.MeshStandardMaterial({ color: 0x884422 });
  // High-poly sphere (> 64 KB) inside nested identity groups
  const bigGeo = new THREE.SphereGeometry(1, 48, 32);

  for (let i = 0; i < 3; i += 1) {
    const outer = new THREE.Group();
    outer.position.set(i * 5, 0, 0);
    const inner = new THREE.Group();
    const m = new THREE.Mesh(bigGeo.clone(), mat);
    inner.add(m);
    outer.add(inner);
    root.add(outer);
  }

  mergeZone(root, { THREE });
  const stats = countMeshes(root);
  assert.equal(stats.instanced, 1);
  assert.equal(stats.meshes, 0);
  assert.equal(stats.totalTriangles, 3 * (48 * 32 * 2 - 48 * 2));
});

test('never merges a mesh that has children, but still visits its children', () => {
  const root = new THREE.Group();
  root.userData.id = 'z';
  const mat = new THREE.MeshStandardMaterial({ color: 0x44aa88 });

  const parentMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  const idChild = new THREE.Group();
  idChild.userData.id = 'child.id';
  const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), mat);
  const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), mat);
  c2.position.set(1, 0, 0);
  idChild.add(c1, c2);
  parentMesh.add(idChild);
  root.add(parentMesh);

  mergeZone(root, { THREE });
  // parentMesh must remain intact because it has children; c1 and c2 under idChild merge into 1
  assert.ok(root.children.includes(parentMesh));
  assert.equal(idChild.children.length, 1);
  assert.equal(idChild.children[0].userData.placeMerged, true);
});

test('half-transparent red and blue textures do not merge together', () => {
  const root = new THREE.Group();
  root.userData.id = 'z';
  const redMat = new THREE.MeshStandardMaterial({ map: makeDataTex(255, 0, 0, 128) });
  const blueMat = new THREE.MeshStandardMaterial({ map: makeDataTex(0, 0, 255, 128) });

  const m1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), redMat);
  const m2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), blueMat);
  m2.position.set(2, 0, 0);
  root.add(m1, m2);

  mergeZone(root, { THREE });
  const stats = countMeshes(root);
  assert.equal(stats.meshes, 2);
});

test('flatShading and Physical vs Standard materials do not merge together', () => {
  const root = new THREE.Group();
  root.userData.id = 'z';

  const std = new THREE.MeshStandardMaterial({ color: 0x999999, flatShading: false });
  const stdFlat = new THREE.MeshStandardMaterial({ color: 0x999999, flatShading: true });
  const phys = new THREE.MeshPhysicalMaterial({ color: 0x999999, flatShading: false });

  // Note: flatShading is unsupported by GLTFExporter; test std vs phys first, and assertSupportedMaterial on flatShading
  const m1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), std);
  const m2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), phys);
  m2.position.set(2, 0, 0);
  root.add(m1, m2);

  mergeZone(root, { THREE });
  assert.equal(countMeshes(root).meshes, 2);

  const root2 = new THREE.Group();
  root2.userData.id = 'z2';
  root2.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), stdFlat));
  assert.throws(() => mergeZone(root2, { THREE }), /flatShading/);
});

test('normalized vertex colors do not merge with float vertex colors', () => {
  const root = new THREE.Group();
  root.userData.id = 'z';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true });

  const g1 = new THREE.BoxGeometry(1, 1, 1);
  const count1 = g1.attributes.position.count;
  g1.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count1 * 3).fill(1), 3, false));

  const g2 = new THREE.BoxGeometry(1, 1, 1);
  g2.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(count1 * 3).fill(255), 3, true));

  const m1 = new THREE.Mesh(g1, mat);
  const m2 = new THREE.Mesh(g2, mat);
  m2.position.set(2, 0, 0);
  root.add(m1, m2);

  mergeZone(root, { THREE });
  assert.equal(countMeshes(root).meshes, 2);
});

test('mirrored and sheared pieces keep exact surface area and outward normals', () => {
  const root = new THREE.Group();
  root.userData.id = 'z';
  const mat = new THREE.MeshStandardMaterial({ color: 0xcccccc });

  const m1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  m1.scale.set(-1, 1, 1); // mirrored
  const m2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  m2.position.set(3, 0, 0);
  m2.matrixAutoUpdate = false;
  m2.matrix.set(
    1, 0.5, 0, 3,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
  );
  root.add(m1, m2);

  const before = computeWorldAreaAndNormalDot(root);
  mergeZone(root, { THREE });
  const after = computeWorldAreaAndNormalDot(root);

  assert.equal(countMeshes(root).meshes, 1);
  assert.ok(Math.abs(before.area - after.area) < 1e-5);
  assert.equal(after.negDotArea, 0);
});

test('repeated trees with sheared leaf clusters become one InstancedMesh per material', () => {
  const root = new THREE.Group();
  root.userData.id = 'surroundings';
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x553311 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x226633 });
  const leafGeo = new THREE.SphereGeometry(0.8, 32, 24); // > 64 KB across clusters

  for (let i = 0; i < 4; i += 1) {
    const tree = new THREE.Group();
    tree.position.set(i * 10, 0, 0);
    tree.rotation.y = i * 0.5;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 3, 16), trunkMat);
    tree.add(trunk);

    const crown = new THREE.Group();
    crown.scale.set(1.5, 0.7, 1.2);
    const leaf1 = new THREE.Mesh(leafGeo.clone(), leafMat);
    leaf1.rotation.set(0.3, 0.5, 0.2);
    leaf1.position.set(0, 3, 0);
    crown.add(leaf1);
    tree.add(crown);
    root.add(tree);
  }

  mergeZone(root, { THREE });
  const stats = countMeshes(root);
  assert.equal(stats.instanced, 2); // 1 for trunk, 1 for leaf
  assert.equal(stats.meshes, 0);
});

test('same input twice gives identical output', () => {
  const build = () => {
    const root = new THREE.Group();
    root.userData.id = 'z';
    const mat = new THREE.MeshStandardMaterial({ color: 0x445566 });
    for (let i = 0; i < 5; i += 1) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
      m.position.set(i * 2, 0, 0);
      root.add(m);
    }
    mergeZone(root, { THREE });
    return root;
  };

  const a = build();
  const b = build();
  assert.equal(a.children.length, b.children.length);
  const pa = a.children[0].geometry.attributes.position.array;
  const pb = b.children[0].geometry.attributes.position.array;
  assert.deepEqual(pa, pb);
});
