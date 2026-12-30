import * as THREE from 'three';
import { createTerrain } from './world/terrain.js';
import { createTrees } from './world/trees.js';
import { createMist } from './fx/mist.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x6d7f8c);
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.3, 1500);
camera.position.set(0, 6, 40);

const moon = new THREE.DirectionalLight(0xbdd1ff, 1.6);
moon.position.set(-60, 90, 30);
scene.add(moon, new THREE.AmbientLight(0x35465a, 1.2));

scene.add(createTerrain());
scene.add(createTrees());
const mist = createMist();
scene.add(mist.group);

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();
  camera.position.x = Math.sin(t * 0.05) * 12;
  camera.lookAt(0, 3, 0);
  mist.update(t, camera);
  renderer.render(scene, camera);
});
