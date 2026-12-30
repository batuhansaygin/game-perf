import * as THREE from 'three';

const SIZE = 600;
const SEGMENTS = 960;

function heightAt(x, z) {
  return Math.sin(x * 0.031) * 3 + Math.cos(z * 0.047) * 2 + Math.sin((x + z) * 0.11) * 0.4;
}

export function createTerrain() {
  const geometry = new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    position.setY(i, heightAt(position.getX(i), position.getZ(i)) - 2);
  }
  geometry.computeVertexNormals();

  const material = new THREE.MeshLambertMaterial({ color: 0x2f4a37 });
  const terrain = new THREE.Mesh(geometry, material);
  terrain.name = 'terrain';
  return terrain;
}
