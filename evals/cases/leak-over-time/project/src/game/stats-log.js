const rows = [];
let elapsed = 0;
let next = 60;
let frameTimes = [];

export function logStats(renderer, world, dt) {
  elapsed += dt;
  frameTimes.push(dt * 1000);
  if (elapsed < next) return;
  next += 60;
  frameTimes.sort((a, b) => a - b);
  rows.push({
    minute: rows.length + 1,
    frameP50ms: frameTimes[Math.floor(frameTimes.length / 2)].toFixed(1),
    alive: world.entities.size,
    calls: renderer.info.render.calls,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    heapMB: Math.round(performance.memory.usedJSHeapSize / 1048576),
  });
  frameTimes = [];
  console.table(rows);
}
