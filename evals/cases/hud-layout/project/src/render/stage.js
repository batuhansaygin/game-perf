import * as THREE from 'three';

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(innerWidth, innerHeight);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 300);
  camera.position.set(0, 18, 28);
  camera.lookAt(0, 0, 0);
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(10, 30, 12);
  scene.add(sun, new THREE.AmbientLight(0x8899aa));
  scene.add(new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x3b5b3f }),
  ));

  const body = new THREE.CapsuleGeometry(0.5, 1.1, 8, 16);
  const material = new THREE.MeshStandardMaterial({ color: 0xd9a441 });
  const meshes = new Map();

  return {
    camera,
    addPlayer(player) {
      const mesh = new THREE.Mesh(body, material);
      meshes.set(player.id, mesh);
      scene.add(mesh);
    },
    removePlayer(player) {
      scene.remove(meshes.get(player.id));
      meshes.delete(player.id);
    },
    render(players) {
      for (const [id, player] of players) meshes.get(id)?.position.fromArray(player.position);
      renderer.render(scene, camera);
    },
  };
}
