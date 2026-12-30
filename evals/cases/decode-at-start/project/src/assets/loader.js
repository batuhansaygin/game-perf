import { decodeAdpcm } from './adpcm.js';

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
  });
}

export async function loadTextures(gl, list) {
  const textures = new Map();
  for (const { name, url } of list) {
    const image = await loadImage(url);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    textures.set(name, texture);
  }
  return textures;
}

export async function loadSounds(audio, list) {
  const sounds = new Map();
  for (const { name, url } of list) {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const { samples, rate } = decodeAdpcm(bytes);
    const buffer = audio.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    sounds.set(name, buffer);
  }
  return sounds;
}
