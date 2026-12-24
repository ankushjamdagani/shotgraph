import * as THREE from 'three';

export function build({ THREE: T }) {
  const root = new T.Group();

  const ground = new T.Mesh(
    new T.PlaneGeometry(80, 80),
    new T.MeshStandardMaterial({ color: 0x2c2f36, roughness: 0.9, metalness: 0.05 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.userData.id = 'street';
  root.add(ground);

  const shop = new T.Mesh(
    new T.BoxGeometry(7, 3.2, 9.5),
    new T.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.7 }),
  );
  shop.position.set(-3.5, 1.6, 1.75);
  shop.userData.id = 'shop';
  root.add(shop);

  const kerb = new T.Mesh(
    new T.BoxGeometry(1.6, 0.15, 1.2),
    new T.MeshStandardMaterial({ color: 0x8a8f98, roughness: 0.85 }),
  );
  kerb.position.set(6.4, 0.075, 5.6);
  root.add(kerb);

  const pump = new T.Mesh(
    new T.BoxGeometry(0.95, 1.75, 0.6),
    new T.MeshStandardMaterial({ color: 0xc23b2b, roughness: 0.45, metalness: 0.2 }),
  );
  pump.position.set(6.4, 0.15 + 0.875, 5.6);
  pump.userData.id = 'pump.near';
  root.add(pump);

  const light = new T.PointLight(0xd9ffe8, 12, 20, 2);
  light.position.set(6.4, 3.4, 5.6);
  light.castShadow = true;
  root.add(light);

  return root;
}
