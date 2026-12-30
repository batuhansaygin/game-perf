import * as THREE from 'three';

export function createView(scene, count) {
  const mesh = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.35, 1.2, 6).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xff8a3d }),
    count,
  );
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);
  const dummy = new THREE.Object3D();

  return {
    sync(boids) {
      for (let i = 0; i < boids.length; i++) {
        const { position, velocity } = boids[i];
        dummy.position.copy(position);
        dummy.rotation.y = Math.atan2(velocity.x, velocity.z);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
