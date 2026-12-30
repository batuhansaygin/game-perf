import * as THREE from 'three';

const PIER_COUNT = 8;
const PIER_LENGTH = 400;
const POSTS_PER_SIDE = 250;

const postGeometry = new THREE.CylinderGeometry(0.25, 0.32, 1.6, 10);
const postMaterial = new THREE.MeshStandardMaterial({ color: 0x5b4531, roughness: 0.9 });
const deckMaterial = new THREE.MeshStandardMaterial({ color: 0x8a6f4d, roughness: 0.85 });

export function buildDock(scene) {
  const dock = new THREE.Group();
  dock.name = 'dock';
  for (let p = 0; p < PIER_COUNT; p++) {
    const x = (p - (PIER_COUNT - 1) / 2) * 24;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, PIER_LENGTH), deckMaterial);
    deck.position.set(x, 0.8, -PIER_LENGTH / 2);
    dock.add(deck);

    for (let i = 0; i < POSTS_PER_SIDE; i++) {
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(postGeometry, postMaterial);
        post.position.set(x + side * 3.1, 0.9, -i * (PIER_LENGTH / POSTS_PER_SIDE));
        post.rotation.y = (i * 37) % 6.28;
        dock.add(post);
      }
    }
  }
  scene.add(dock);
  return dock;
}
