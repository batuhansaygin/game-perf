import * as THREE from 'three';

const LAYERS = 64;
const PUFF_SIZE = 46;

// The puff picture is a soft round blob in the middle of a 512 x 512 square; the outer half of the
// square is fully transparent.
export function createMist() {
  const map = new THREE.TextureLoader().load('/textures/puff_512.png');
  const geometry = new THREE.PlaneGeometry(PUFF_SIZE, PUFF_SIZE);
  const material = new THREE.MeshBasicMaterial({
    map,
    color: 0x93a7b5,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const group = new THREE.Group();
  group.name = 'mist';
  const puffs = [];
  for (let i = 0; i < LAYERS; i++) {
    const puff = new THREE.Mesh(geometry, material);
    const home = new THREE.Vector3(((i * 13) % 17) - 8, 2 + (i % 5), 24 - i * 1.1);
    puff.position.copy(home);
    puffs.push({ puff, home });
    group.add(puff);
  }

  return {
    group,
    update(t, camera) {
      for (let i = 0; i < puffs.length; i++) {
        const { puff, home } = puffs[i];
        puff.position.x = home.x + Math.sin(t * 0.12 + i) * 3;
        puff.quaternion.copy(camera.quaternion);
      }
    },
  };
}
