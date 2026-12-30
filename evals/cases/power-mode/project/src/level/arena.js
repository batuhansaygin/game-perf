import * as THREE from 'three';

const PILLARS = 48;

export function buildArena(scene) {
  scene.background = new THREE.Color(0x07070d);
  scene.add(new THREE.AmbientLight(0x303050, 2));
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(24, 96).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x1a1a28, roughness: 0.4 }),
  );
  scene.add(floor);

  const glow = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x39d0ff, emissiveIntensity: 2 });
  const pillar = new THREE.BoxGeometry(0.4, 3, 0.4);
  for (let i = 0; i < PILLARS; i++) {
    const mesh = new THREE.Mesh(pillar, glow);
    const angle = (i / PILLARS) * Math.PI * 2;
    mesh.position.set(Math.cos(angle) * 23, 1.5, Math.sin(angle) * 23);
    scene.add(mesh);
  }

  const lights = [0xff4d6d, 0x4dffb0, 0xffd24d, 0x8a6dff].map((color, i) => {
    const light = new THREE.PointLight(color, 40, 30);
    light.position.set(i < 2 ? -10 : 10, 5, i % 2 ? -10 : 10);
    scene.add(light);
    return light;
  });

  return {
    update(time) {
      lights.forEach((light, i) => { light.intensity = 40 + Math.sin(time * 0.003 + i) * 8; });
    },
  };
}
