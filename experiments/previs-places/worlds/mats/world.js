export function build({ THREE, kit }) {
  const g = new THREE.Group(); const m = kit.mat;
  const list = [m.brick({}), m.stucco(), m.concrete({}), m.asphalt({})];
  list.forEach((mat, i) => {
    const b = kit.box(3, 3, 0.2, mat); b.position.set(4 - i * 0.2, 1.5, -2 + i * 3.1); b.rotation.y = Math.PI / 2; g.add(b);
    const flat = mat.clone(); flat.bumpMap = null;
    const c = kit.box(3, 3, 0.2, flat); c.position.set(4 - i * 0.2, 4.6, -2 + i * 3.1); c.rotation.y = Math.PI / 2; g.add(c);
  });
  const f = kit.facade({ w: 8, storeys: 2, style: 'brick', seed: 2, shop: { name: 'HARDWARE', lit: true } }); f.position.set(6, 0, -12); g.add(f);
  const t = kit.tubeLight(2, {}); t.position.set(7, 3.4, 1); g.add(t);
  const fl = kit.box(60, 0.1, 60, m.asphalt({})); fl.position.y = -0.05; g.add(fl);
  return g;
}
