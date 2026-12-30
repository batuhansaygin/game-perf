import * as THREE from 'three';

export function buildGround(scene) {
  const loader = new THREE.TextureLoader();
  // 4096 x 4096 seabed and quay texture
  const map = loader.load('/textures/quay_4096.jpg');
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;

  const material = new THREE.MeshStandardMaterial({ map, roughness: 1 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, 1, 1), material);
  ground.name = 'ground';
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.2;
  scene.add(ground);
  return ground;
}
