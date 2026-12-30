import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { census } from '../skills/game-perf/scripts/lib/three.mjs';

// Objects of the shape three.js has, as far as the census reads them.
const geometry = (uuid, triangles) => ({ uuid, type: 'BufferGeometry', attributes: { position: { count: triangles * 3 } } });
const texture = (width, height) => ({ isTexture: true, image: { width, height }, generateMipmaps: true });
const mesh = (g, material, extra = {}) => ({ isMesh: true, type: 'Mesh', geometry: g, material, visible: true, ...extra });

function scene(children) {
  const walk = (object, visit, onlyVisible) => {
    if (onlyVisible && object.visible === false) return;
    visit(object);
    for (const child of object.children ?? []) walk(child, visit, onlyVisible);
  };
  const root = { isScene: true, type: 'Scene', name: 'main', visible: true, children };
  root.traverse = (visit) => walk(root, visit, false);
  root.traverseVisible = (visit) => walk(root, visit, true);
  return root;
}

test('meshes, materials, lights, textures and what could be instanced', () => {
  const crate = geometry('g1', 12);
  const ground = geometry('g2', 2000);
  const map = texture(2048, 2048);
  const wood = { uuid: 'm1', type: 'MeshStandardMaterial', name: 'wood', map };
  const glass = { uuid: 'm2', type: 'MeshPhysicalMaterial', transparent: true, side: 2, map };
  const sun = { isLight: true, type: 'DirectionalLight', castShadow: true, shadow: { mapSize: { x: 1024, y: 1024 } }, visible: true };
  const root = scene([
    mesh(crate, wood), mesh(crate, wood), mesh(crate, wood, { visible: false }),
    mesh(ground, glass, { frustumCulled: false, name: 'ground' }),
    mesh(crate, wood, { isInstancedMesh: true }),
    sun,
  ]);
  const renderer = { info: { memory: { geometries: 2, textures: 1 }, programs: [{}, {}], render: { calls: 5, triangles: 9 } }, render() {}, getPixelRatio: () => 2 };
  // As in the page: the function alone, turned into a string, in a world of its own.
  const run = vm.runInNewContext(`(${census})`);
  const result = JSON.parse(JSON.stringify(run({ revision: '188', objects: [root, renderer, { isAnimationMixer: true }] })));

  assert.equal(result.revision, '188');
  assert.deepEqual([result.renderers[0].programs, result.renderers[0].pixelRatio, result.renderers[0].lastRender.calls], [2, 2, 5]);
  const [main] = result.scenes;
  assert.deepEqual([main.objects, main.meshes, main.visibleMeshes, main.instancedMeshes], [7, 5, 4, 1]);
  assert.deepEqual(main.lights, [{ type: 'DirectionalLight', count: 1, castShadow: true, shadowMapSize: [1024, 1024] }]);
  assert.deepEqual([main.materials.count, main.materials.transparent, main.materials.doubleSideTransparent], [2, 1, 1]);
  assert.deepEqual([main.geometries.count, main.geometries.triangles, main.geometries.largest[0].triangles], [2, 2012, 2000]);
  assert.deepEqual(main.textures, { count: 1, largest: [{ name: '(unnamed)', width: 2048, height: 2048, mipmaps: true }] });
  assert.deepEqual(main.neverCulled, { count: 1, list: [{ name: 'ground', triangles: 2000 }] });
  assert.deepEqual(main.notInstanced, [{ meshes: 2, triangles: 12, geometry: 'BufferGeometry', material: 'wood' }]);
});

test('only meshes make triangles; points and lines are listed apart', () => {
  const flat = { uuid: 'm', type: 'MeshBasicMaterial' };
  const dots = geometry('p', 3000);
  const root = scene([
    mesh(geometry('g', 12), flat),
    { isPoints: true, type: 'Points', name: 'snow', geometry: dots, material: flat, visible: true },
    { isLine: true, type: 'Line', geometry: geometry('l', 10), material: flat, visible: true },
    { isSprite: true, type: 'Sprite', geometry: geometry('s', 2), material: flat, visible: true },
  ]);
  const [main] = JSON.parse(JSON.stringify(census({ revision: '188', objects: [root] }))).scenes;
  assert.deepEqual([main.geometries.count, main.geometries.triangles], [1, 12]);
  assert.deepEqual(main.pointsAndLines.points, { geometries: 1, vertices: 9000, largest: [{ name: 'snow', vertices: 9000 }] });
  assert.deepEqual([main.pointsAndLines.lines.geometries, main.pointsAndLines.lines.vertices], [1, 30]);
  assert.deepEqual([main.points, main.lines, main.sprites], [1, 1, 1]);
});
