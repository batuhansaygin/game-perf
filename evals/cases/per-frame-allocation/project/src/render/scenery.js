import * as THREE from 'three';

const ROCKS = 36;

export function addScenery(scene) {
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(70, 64),
    new THREE.MeshStandardMaterial({ color: 0x1d2433 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1;
  scene.add(floor);

  for (let i = 0; i < ROCKS; i++) {
    const rock = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1 + (i % 4) * 0.5, 1),
      new THREE.MeshStandardMaterial({ color: 0x55606e, flatShading: true }),
    );
    const angle = (i / ROCKS) * Math.PI * 2;
    rock.position.set(Math.cos(angle) * 55, 0, Math.sin(angle) * 55);
    scene.add(rock);
  }
}
