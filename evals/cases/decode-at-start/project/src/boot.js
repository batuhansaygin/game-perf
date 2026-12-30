import { loadTextures, loadSounds } from './assets/loader.js';
import { TEXTURES, SOUNDS } from './assets/manifest.js';
import { startGame } from './game.js';

const canvas = document.getElementById('game');
const gl = canvas.getContext('webgl2');
const audio = new AudioContext();

async function boot() {
  const textures = await loadTextures(gl, TEXTURES);
  const sounds = await loadSounds(audio, SOUNDS);
  document.getElementById('loading').remove();
  startGame({ gl, audio, textures, sounds });
  performance.mark('first-frame');
}

boot();
