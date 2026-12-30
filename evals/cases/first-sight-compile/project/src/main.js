import { createBoard } from './board.js';
import { createMaterials } from './gl/materials.js';
import { createBursts } from './fx/burst.js';

const canvas = document.getElementById('board');
const gl = canvas.getContext('webgl2', { antialias: false });

const materials = createMaterials(gl);
const board = createBoard(gl, materials);
const bursts = createBursts(gl, materials);

// ?at=<frame>&n=<kinds> plays a scripted combo, used by the test scripts.
const params = new URLSearchParams(location.search);
const scriptedAt = Number(params.get('at') ?? 0);
const scriptedKinds = Number(params.get('n') ?? 24);

let frameNumber = 0;
canvas.addEventListener('pointerdown', (event) => {
  const combo = board.pick(event.offsetX, event.offsetY);
  if (combo) bursts.spawn(combo);
});

function frame(time) {
  frameNumber++;
  board.draw(time);
  if (frameNumber === scriptedAt) {
    bursts.spawn(Array.from({ length: scriptedKinds }, (_, kind) => ({ kind, column: kind % 10 })));
    window.__gameperf?.mark('combo');
  }
  bursts.draw(time);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
