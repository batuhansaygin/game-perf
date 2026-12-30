import * as THREE from 'three';
import { buildGround } from './level/ground.js';
import { buildDock } from './level/dock.js';
import { createBoat } from './level/boat.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb8c8);
scene.fog = new THREE.Fog(0x9fb8c8, 120, 600);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 900);
camera.position.set(0, 9, 30);

const sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
sun.position.set(40, 80, 20);
scene.add(sun, new THREE.HemisphereLight(0xcfe4ff, 0x4a4438, 0.8));

buildGround(scene);
buildDock(scene);
const boat = createBoat(scene);

const keys = new Set();
addEventListener('keydown', (e) => keys.add(e.code));
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  boat.update(dt, keys);
  camera.position.z = boat.mesh.position.z + 30;
  camera.lookAt(0, 2, boat.mesh.position.z - 40);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
