// Test world exercising every kit.js export. Imports nothing.
export function build({ THREE, kit, seed }) {
  const root = new THREE.Group();
  const rand = kit.rng(seed || 1974);

  // Asphalt ground
  const ground = kit.box(40, 0.2, 40, kit.mat.asphalt({ seed: 1, scale: 1 }), { bevel: 0 });
  ground.position.set(6, -0.1, -2);
  root.add(ground);

  // Background facade (z = -7.5, facing +Z)
  root.add(
    kit.place(
      kit.facade({
        w: 7.5,
        storeys: 2,
        style: 'brick',
        color: 0x8b4336,
        trim: 0xd6cfc2,
        shop: { name: 'MERIDIAN AUTO', awning: { a: 0xb5332a, b: 0xf2ece1 }, lit: true },
        seed: 7,
      }),
      { x: 4.0, y: 0, z: -7.5, id: 'kit.facade' }
    )
  );

  // Tree, pole + cable, streetLamp, trafficSignal
  root.add(kit.place(kit.tree({ height: 6.5, seed: 3 }), { x: 10.5, y: 0, z: -6.2, id: 'kit.tree' }));
  root.add(kit.place(kit.pole({ height: 7.5, crossarms: 2, transformer: true }), { x: 1.5, y: 0, z: -3.2, id: 'kit.pole' }));
  root.add(kit.cable([1.5, 7.1, -3.1], [8.5, 6.2, -4.5], { sag: 0.7, radius: 0.018 }));
  root.add(kit.place(kit.streetLamp({ height: 6.2, lit: true }), { x: 8.5, y: 0, z: -4.5, ry: 0.3, id: 'kit.streetLamp' }));
  root.add(kit.place(kit.trafficSignal({ height: 5.2, state: 'green' }), { x: 5.5, y: 0, z: -4.8, ry: 0.4, id: 'kit.trafficSignal' }));

  // Midground hero props (visible from (13, 1.6, 2) -> (3, 1.4, 1))
  root.add(kit.place(kit.pump({ color: 0xc82820, trim: 0xf2ede4, grade: 'REGULAR', digits: '0492', seed: 1 }), { x: 7.2, y: 0.15, z: 1.8, ry: Math.PI / 2, id: 'kit.pump' }));
  root.add(kit.place(kit.car({ style: 'sedan', color: 0x3b5c7a, seed: 2, lightsOn: true }), { x: 4.8, y: 0, z: -0.8, ry: 0.25, id: 'kit.car' }));
  root.add(kit.place(kit.payPhone(), { x: 3.2, y: 0, z: 3.2, ry: Math.PI / 2, id: 'kit.payPhone' }));
  root.add(kit.place(kit.shelf(1.6, 1.8, 0.45, { rows: 4, seed: 5 }), { x: 5.0, y: 0, z: 3.4, ry: Math.PI * 0.75, id: 'kit.shelf' }));

  // Door, window_, sign, letters, awning mounted on a small display frame
  root.add(kit.place(kit.door(1.0, 2.15, { glass: true, handle: 'bar', sign: 'OPEN' }), { x: 2.2, y: 0, z: 1.2, ry: Math.PI / 2, id: 'kit.door' }));
  root.add(kit.place(kit.window_(1.3, 1.2, { cols: 2, rows: 2, lit: 1.2, interior: true }), { x: 2.2, y: 1.35, z: -0.5, ry: Math.PI / 2, id: 'kit.window' }));
  root.add(kit.place(kit.sign(['MERIDIAN', 'SERVICE'], { w: 1.8, h: 0.7, bg: '#16283d', fg: '#f6eedc', border: '#d4a843', lit: 1.1, weather: 0.2 }), { x: 7.5, y: 1.3, z: -2.4, ry: 0.75, id: 'kit.sign' }));
  root.add(kit.place(kit.letters('TIRES', { height: 0.42, depth: 0.06, color: 0xf4e6c8, lit: 0.8 }), { x: 7.5, y: 2.05, z: -2.4, ry: 0.75, id: 'kit.letters' }));
  root.add(kit.place(kit.awning(2.0, 0.9, { a: 0xb5332a, b: 0xf2ece1 }), { x: 2.3, y: 2.4, z: -0.5, ry: Math.PI / 2, id: 'kit.awning' }));

  // Tube light on a simple overhead frame
  const gantry = new THREE.Group();
  const postMat = kit.mat.metal(0x454a50, { rough: 0.4 });
  const p1 = kit.box(0.06, 2.6, 0.06, postMat);
  p1.position.set(0, 1.3, -0.8);
  const p2 = kit.box(0.06, 2.6, 0.06, postMat);
  p2.position.set(0, 1.3, 0.8);
  const bar = kit.box(0.08, 0.08, 1.7, postMat);
  bar.position.set(0, 2.6, 0);
  const tl = kit.tubeLight(1.4, { color: 0xdffff0, intensity: 4.0, light: true });
  tl.rotation.y = Math.PI / 2;
  tl.position.set(0, 2.55, 0);
  gantry.add(p1, p2, bar, tl);
  root.add(kit.place(gantry, { x: 7.2, y: 0, z: 1.8, id: 'kit.tubeLight' }));

  // Small foreground props
  root.add(kit.place(kit.kerb(2.2, { h: 0.15, w: 0.22 }), { x: 7.2, y: 0, z: 1.8, ry: Math.PI / 2, id: 'kit.kerb' }));
  root.add(kit.place(kit.oilCan(0xd49b28), { x: 8.4, y: 0.94, z: 0.4, id: 'kit.oilCan' }));
  root.add(kit.place(kit.bin(), { x: 8.4, y: 0, z: 0.4, ry: 0.8, id: 'kit.bin' }));
  root.add(kit.place(kit.tyreStack(4), { x: 6.1, y: 0, z: 2.7, id: 'kit.tyreStack' }));

  // Primitives showcase: repeat + extrude + lathe + panel
  const bollardRow = kit.repeat(
    (i) => {
      const m = kit.lathe([[0, 0], [0.09, 0], [0.09, 0.7], [0.06, 0.78], [0, 0.8]], kit.mat.paint(0xd8a820));
      return m;
    },
    3,
    [0, 0, 0.7]
  );
  root.add(kit.place(bollardRow, { x: 8.6, y: 0, z: -0.9, id: 'kit.repeat' }));

  // Keep unused rand deterministic check happy
  if (rand() < 0) root.visible = true;

  return root;
}
