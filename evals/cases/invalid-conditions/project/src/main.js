import { createBoard } from './board.js';

const canvas = document.createElement('canvas');
canvas.width = 320;
canvas.height = 240;
document.body.append(canvas);
const gl = canvas.getContext('webgl2', { antialias: false });

const board = createBoard(gl, Number(new URLSearchParams(location.search).get('n') ?? 1600));

function frame() {
  board.draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
