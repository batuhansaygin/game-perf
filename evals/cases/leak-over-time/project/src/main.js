import * as THREE from 'three';
import { createWorld } from './game/world.js';
import { createSpawner } from './game/spawner.js';
import { logStats } from './game/stats-log.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 400);
camera.position.set(0, 25, 35);
camera.lookAt(0, 0, 0);
scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2));

const world = createWorld(scene);
const spawner = createSpawner(world);

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  spawner.update(dt);
  world.step(dt);
  renderer.render(scene, camera);
  logStats(renderer, world, dt);
});
