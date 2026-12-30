import * as THREE from 'three';
import { buildArena } from './level/arena.js';
import { createPost } from './render/post.js';

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 200);
camera.position.set(0, 14, 22);
camera.lookAt(0, 0, 0);

const arena = buildArena(scene);
const post = createPost(renderer, scene, camera);

renderer.setAnimationLoop((time) => {
  arena.update(time);
  post.render();
});
