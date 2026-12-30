import * as THREE from 'three';

export function buildValley(scene) {
  scene.background = new THREE.Color(0xa9c6de);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
  sun.position.set(50, 80, 10);
  scene.add(sun, new THREE.HemisphereLight(0xd5e8ff, 0x4d5a3a, 1));

  const ground = new THREE.PlaneGeometry(600, 600, 200, 200).rotateX(-Math.PI / 2);
  const p = ground.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    p.setY(i, Math.abs(x) ** 1.3 * 0.05 + Math.sin(p.getZ(i) * 0.05) * 2);
  }
  ground.computeVertexNormals();
  scene.add(new THREE.Mesh(ground, new THREE.MeshStandardMaterial({ color: 0x5d7a45 })));

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 600).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x3f7a99, roughness: 0.15, metalness: 0.4 }),
  );
  water.position.y = 0.6;
  scene.add(water);

  return {
    progress: 0,
    update(time, camera) {
      const along = (time * 0.012) % 500;
      camera.position.set(Math.sin(time * 0.0002) * 6, 22, 250 - along);
      camera.lookAt(0, 8, 180 - along);
      this.progress = Math.floor(along / 100);
    },
  };
}
