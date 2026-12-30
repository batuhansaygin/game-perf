import * as THREE from 'three';
import { createSwarm } from './sim/swarm.js';
import { createView } from './render/view.js';
import { addScenery } from './render/scenery.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 500);
camera.position.set(0, 60, 70);
camera.lookAt(0, 0, 0);
scene.add(new THREE.DirectionalLight(0xffffff, 2), new THREE.AmbientLight(0x404060));

const player = new THREE.Vector3(0, 0, 0);
addEventListener('pointermove', (e) => {
  player.set((e.clientX / innerWidth - 0.5) * 80, 0, (e.clientY / innerHeight - 0.5) * 80);
});

addScenery(scene);
const swarm = createSwarm(900);
const view = createView(scene, swarm.boids.length);

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  swarm.update(dt, player);
  view.sync(swarm.boids);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
