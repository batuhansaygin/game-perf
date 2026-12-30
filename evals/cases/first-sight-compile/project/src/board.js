const COLUMNS = 10;
const ROWS = 8;

export function createBoard(gl, materials) {
  const background = materials.get('board', ['0.08', '0.07', '0.12']);
  const cells = Array.from({ length: COLUMNS * ROWS }, (_, i) => (i * 7 + 3) % 5);

  return {
    draw() {
      gl.useProgram(background.program);
      gl.uniform4f(background.rect, -1, -1, 2, 2);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },
    pick(x, y) {
      const column = Math.floor((x / gl.canvas.width) * COLUMNS);
      const row = Math.floor((y / gl.canvas.height) * ROWS);
      const colour = cells[row * COLUMNS + column];
      const hits = cells
        .map((value, index) => ({ value, column: index % COLUMNS }))
        .filter((cell) => cell.value === colour);
      return hits.length >= 3 ? hits.map((cell, n) => ({ kind: colour * 5 + (n % 5), column: cell.column })) : null;
    },
  };
}
