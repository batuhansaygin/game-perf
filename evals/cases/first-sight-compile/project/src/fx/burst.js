const SPARKS_PER_BURST = 400;
const LIFE_MS = 900;

export function createBursts(gl, materials) {
  let active = [];

  const colourOf = (kind) => [
    ((kind * 0.37) % 1).toFixed(6),
    ((kind * 0.21 + 0.3) % 1).toFixed(6),
    '0.2',
  ];

  return {
    spawn(cells) {
      const started = performance.now();
      for (const cell of cells) {
        const sparks = Array.from({ length: SPARKS_PER_BURST }, () => ({
          x: (cell.column / 10) * 2 - 1,
          y: 0,
          vx: Math.random() - 0.5,
          vy: Math.random() - 0.5,
        }));
        active.push({ kind: cell.kind, column: cell.column, sparks, started });
      }
    },
    draw() {
      const now = performance.now();
      active = active.filter((burst) => now - burst.started < LIFE_MS);
      for (const burst of active) {
        for (const spark of burst.sparks) {
          spark.x += spark.vx * 0.016;
          spark.y += spark.vy * 0.016;
        }
        const material = materials.get(`spark-${burst.kind}`, colourOf(burst.kind));
        gl.useProgram(material.program);
        gl.uniform4f(material.rect, burst.column / 10, 0, 0.08, 0.08);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    },
  };
}
