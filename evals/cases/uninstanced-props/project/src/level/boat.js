import * as THREE from 'three';

export function createBoat(scene) {
  const mesh = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(3, 1, 7),
    new THREE.MeshStandardMaterial({ color: 0xb8332a, roughness: 0.5 }),
  );
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 1.2, 2.2),
    new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.6 }),
  );
  cabin.position.set(0, 1.1, 0.8);
  mesh.add(hull, cabin);
  mesh.position.set(12, 0.4, 0);
  scene.add(mesh);

  let speed = 0;
  return {
    mesh,
    update(dt, keys) {
      const throttle = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      speed += (throttle * 9 - speed * 0.6) * dt;
      mesh.position.z -= speed * dt;
      mesh.rotation.y = ((keys.has('KeyA') ? 1 : 0) - (keys.has('KeyD') ? 1 : 0)) * 0.12;
    },
  };
}
