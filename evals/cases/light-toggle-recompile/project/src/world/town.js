import * as THREE from 'three';

const PALETTE = [
  0xb5563c, 0xd9a066, 0x8f9e8a, 0x6e7f9c, 0xc9c0a8, 0x9c6b8e, 0x5f8a8b, 0xa8823f,
];
const LAMPS = 24;

export function buildTown(scene) {
  const materials = [
    ...PALETTE.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 })),
    ...PALETTE.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.6 })),
    ...PALETTE.map((color) => new THREE.MeshPhysicalMaterial({ color, clearcoat: 1 })),
    ...PALETTE.map((color) => new THREE.MeshLambertMaterial({ color, flatShading: true })),
  ];
  const box = new THREE.BoxGeometry(3, 1, 3);
  for (let i = 0; i < 160; i++) {
    const house = new THREE.Mesh(box, materials[i % materials.length]);
    const height = 3 + ((i * 7) % 6);
    house.scale.y = height;
    house.position.set(((i % 16) - 8) * 5, height / 2, -Math.floor(i / 16) * 6);
    scene.add(house);
  }

  const lamps = [];
  for (let i = 0; i < LAMPS; i++) {
    const lamp = new THREE.PointLight(0xffc37a, 30, 18, 2);
    lamp.position.set(((i % 8) - 4) * 10 + 2.5, 4.5, -Math.floor(i / 8) * 18 + 3);
    lamp.visible = false;
    scene.add(lamp);
    lamps.push(lamp);
  }

  return {
    lamps,
    update(time) {
      for (let i = 0; i < lamps.length; i++) {
        lamps[i].intensity = 30 + Math.sin(time * 0.004 + i * 1.7) * 2;
      }
    },
  };
}
