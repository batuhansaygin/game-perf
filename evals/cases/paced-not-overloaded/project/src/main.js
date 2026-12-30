import * as THREE from 'three';
import { buildValley } from './render/valley.js';
import { createMissionPanel } from './ui/panel.js';
import './ui/panel.css';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 800);
const valley = buildValley(scene);
const panel = createMissionPanel(document.body);

renderer.setAnimationLoop((time) => {
  valley.update(time, camera);
  panel.update(valley.progress);
  renderer.render(scene, camera);
});
