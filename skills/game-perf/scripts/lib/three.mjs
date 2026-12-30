// --three: a census of what three.js holds, from the objects that announced themselves to its
// devtools hook. Only scenes and renderers do; what is not under an announced Scene is not seen.

/**
 * Runs in the page (it is turned into a string there, so it uses nothing from this module).
 * `seen` is { revision, objects } of hooks.js.
 */
export function census({ revision, objects }) {
  const TOP = 10;
  const largest = (list, by) => list.sort((a, b) => by(b) - by(a)).slice(0, TOP);
  const trianglesOf = (geometry) => {
    const count = geometry.index ? geometry.index.count : geometry.attributes?.position?.count ?? 0;
    return Math.floor(count / 3);
  };
  const materialsOf = (object) => (Array.isArray(object.material) ? object.material : [object.material]).filter(Boolean);
  const label = (thing) => thing.name || thing.type || '(unnamed)';

  const describeScene = (scene) => {
    const counts = {
      objects: 0, visibleObjects: 0, meshes: 0, visibleMeshes: 0, instancedMeshes: 0, skinnedMeshes: 0, points: 0, lines: 0, sprites: 0,
    };
    const lights = new Map();
    const materials = new Set();
    const geometries = new Map(); // geometry of meshes -> { meshes, name }
    const pointGeometries = new Map(); // geometry -> name: points and lines make no triangles
    const lineGeometries = new Map();
    const textures = new Map();
    const shared = new Map();
    const neverCulled = [];
    const visible = new Set();
    scene.traverseVisible?.((object) => visible.add(object));

    const addTexture = (value) => {
      if (value?.isTexture && !textures.has(value)) textures.set(value, value);
    };
    addTexture(scene.background);
    addTexture(scene.environment);

    scene.traverse((object) => {
      counts.objects++;
      const shown = visible.has(object);
      if (shown) counts.visibleObjects++;
      if (object.isLight) {
        const size = object.shadow?.mapSize;
        const key = `${object.type} ${Boolean(object.castShadow)} ${object.castShadow && size ? `${size.x}x${size.y}` : ''}`;
        const light = lights.get(key) ?? {
          type: object.type, count: 0, castShadow: Boolean(object.castShadow),
          shadowMapSize: object.castShadow && size ? [size.x, size.y] : null,
        };
        light.count++;
        lights.set(key, light);
      }
      if (object.isPoints) counts.points++;
      if (object.isLine) counts.lines++;
      if (object.isSprite) counts.sprites++;
      for (const material of materialsOf(object)) {
        materials.add(material);
        for (const value of Object.values(material)) addTexture(value);
        for (const uniform of Object.values(material.uniforms ?? {})) addTexture(uniform?.value);
      }
      const named = () => object.geometry.name || object.name || object.geometry.type;
      if (object.geometry && object.isPoints) pointGeometries.set(object.geometry, named());
      if (object.geometry && object.isLine) lineGeometries.set(object.geometry, named());
      if (!object.isMesh) return;
      const entry = geometries.get(object.geometry) ?? { meshes: 0, name: named() };
      entry.meshes++;
      geometries.set(object.geometry, entry);
      counts.meshes++;
      if (shown) counts.visibleMeshes++;
      if (object.isInstancedMesh) counts.instancedMeshes++;
      if (object.isSkinnedMesh) counts.skinnedMeshes++;
      if (object.frustumCulled === false) neverCulled.push({ name: label(object), triangles: trianglesOf(object.geometry) });
      if (shown && !object.isInstancedMesh && !object.isSkinnedMesh && !object.isBatchedMesh) {
        const key = `${object.geometry.uuid} ${materialsOf(object).map((m) => m.uuid).join(',')}`;
        const group = shared.get(key) ?? {
          meshes: 0,
          triangles: trianglesOf(object.geometry),
          geometry: object.geometry.name || object.name || object.geometry.type,
          material: label(materialsOf(object)[0] ?? {}),
        };
        group.meshes++;
        shared.set(key, group);
      }
    });

    const byType = {};
    for (const material of materials) byType[material.type] = (byType[material.type] ?? 0) + 1;
    const geometryList = [...geometries].map(([geometry, entry]) => ({
      name: entry.name,
      triangles: trianglesOf(geometry),
      vertices: geometry.attributes?.position?.count ?? 0,
      meshes: entry.meshes,
    }));
    const byVertices = (map) => {
      const list = [...map].map(([geometry, name]) => ({ name, vertices: geometry.attributes?.position?.count ?? 0 }));
      return {
        geometries: list.length,
        vertices: list.reduce((total, g) => total + g.vertices, 0),
        largest: largest(list, (g) => g.vertices),
      };
    };
    const textureList = [...textures.keys()].map((texture) => {
      const image = Array.isArray(texture.image) ? texture.image[0] : texture.image;
      return {
        name: texture.name || '(unnamed)',
        width: image?.width ?? image?.videoWidth ?? 0,
        height: image?.height ?? image?.videoHeight ?? 0,
        mipmaps: Boolean(texture.generateMipmaps),
      };
    });

    return {
      name: scene.name || '',
      ...counts,
      lights: [...lights.values()],
      materials: {
        count: materials.size,
        byType,
        transparent: [...materials].filter((m) => m.transparent).length,
        // Drawn twice by three.js unless forceSinglePass is set.
        doubleSideTransparent: [...materials].filter((m) => m.transparent && m.side === 2 && !m.forceSinglePass).length,
      },
      geometries: {
        count: geometries.size,
        triangles: geometryList.reduce((total, g) => total + g.triangles, 0),
        largest: largest(geometryList, (g) => g.triangles),
      },
      pointsAndLines: { points: byVertices(pointGeometries), lines: byVertices(lineGeometries) },
      textures: { count: textures.size, largest: largest(textureList, (t) => t.width * t.height) },
      neverCulled: { count: neverCulled.length, list: largest(neverCulled, (m) => m.triangles) },
      notInstanced: largest([...shared.values()].filter((g) => g.meshes > 1), (g) => g.meshes),
    };
  };

  const describeRenderer = (renderer) => {
    const size = renderer.domElement ? { width: renderer.domElement.width, height: renderer.domElement.height } : null;
    const info = renderer.info ?? {};
    return {
      type: renderer.isWebGPURenderer ? 'WebGPURenderer' : 'WebGLRenderer',
      drawingBuffer: size,
      pixelRatio: renderer.getPixelRatio?.() ?? null,
      shadowMap: renderer.shadowMap
        ? { enabled: Boolean(renderer.shadowMap.enabled), type: renderer.shadowMap.type, autoUpdate: renderer.shadowMap.autoUpdate !== false }
        : null,
      programs: info.programs?.length ?? null,
      geometries: info.memory?.geometries ?? null,
      textures: info.memory?.textures ?? null,
      // Of the last render() call only, unless the app resets the counters itself.
      lastRender: info.render ? { calls: info.render.calls ?? info.render.drawCalls, triangles: info.render.triangles } : null,
    };
  };

  return {
    revision,
    renderers: objects.filter((o) => o?.info && typeof o.render === 'function').map(describeRenderer),
    scenes: objects.filter((o) => o?.isScene).map(describeScene).sort((a, b) => b.objects - a.objects).slice(0, TOP),
  };
}

export const censusExpression = `(${census})(window.__gameperf.three())`;
