import * as THREE from 'three';

const NEIGHBOUR_RADIUS = 4;

function createBoid(i) {
  const angle = i * 2.399963;
  const radius = 2 + Math.sqrt(i) * 1.4;
  return {
    id: i,
    position: new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius),
    velocity: new THREE.Vector3(Math.sin(angle), 0, -Math.cos(angle)),
  };
}

export function createSwarm(count) {
  const boids = Array.from({ length: count }, (_, i) => createBoid(i));
  const grid = new Map();
  const key = (p) => `${Math.floor(p.x / NEIGHBOUR_RADIUS)}:${Math.floor(p.z / NEIGHBOUR_RADIUS)}`;

  function rebuildGrid() {
    grid.clear();
    for (const boid of boids) {
      const cell = key(boid.position);
      if (!grid.has(cell)) grid.set(cell, []);
      grid.get(cell).push(boid);
    }
  }

  return {
    boids,
    update(dt, target) {
      rebuildGrid();
      for (const boid of boids) {
        const near = (grid.get(key(boid.position)) ?? []).filter((other) => other !== boid);
        const away = near
          .map((other) => boid.position.clone().sub(other.position))
          .filter((offset) => offset.lengthSq() < NEIGHBOUR_RADIUS ** 2)
          .reduce((sum, offset) => sum.add(offset.divideScalar(offset.lengthSq() + 0.01)), new THREE.Vector3());
        const seek = new THREE.Vector3().subVectors(target, boid.position).normalize();
        const steer = seek.multiplyScalar(6).add(away.multiplyScalar(9));
        boid.velocity.add(steer.multiplyScalar(dt)).clampLength(0, 11);
        boid.position.add(boid.velocity.clone().multiplyScalar(dt));
      }
    },
  };
}
