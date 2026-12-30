import * as THREE from 'three';
import { buildTown } from './world/town.js';
import { createDayCycle } from './world/daycycle.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 600);
camera.position.set(0, 12, 40);
camera.lookAt(0, 4, 0);

const town = buildTown(scene);
const cycle = createDayCycle(scene, town);

document.getElementById('night').addEventListener('click', () => cycle.setNight(!cycle.night));

renderer.setAnimationLoop((time) => {
  town.update(time);
  renderer.render(scene, camera);
});

window.game = { setNight: (on) => cycle.setNight(on) };
