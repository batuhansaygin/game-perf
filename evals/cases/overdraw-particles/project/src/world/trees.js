import * as THREE from 'three';

const COUNT = 1200;

export function createTrees() {
  const geometry = new THREE.ConeGeometry(1.4, 6, 8).translate(0, 3, 0);
  const material = new THREE.MeshLambertMaterial({ color: 0x1f3527 });
  const trees = new THREE.InstancedMesh(geometry, material, COUNT);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < COUNT; i++) {
    const angle = i * 2.399963;
    const radius = 14 + Math.sqrt(i) * 4.5;
    matrix.makeTranslation(Math.cos(angle) * radius, -2, Math.sin(angle) * radius);
    trees.setMatrixAt(i, matrix);
  }
  trees.name = 'trees';
  return trees;
}
