import { createStage } from './render/stage.js';
import { createNameTags } from './hud/nametags.js';
import { connectLobby } from './net/lobby.js';

const stage = createStage(document.getElementById('view'));
const tags = createNameTags(document.getElementById('hud'), stage.camera);
const lobby = connectLobby();

lobby.on('join', (player) => {
  stage.addPlayer(player);
  tags.add(player);
});
lobby.on('leave', (player) => {
  stage.removePlayer(player);
  tags.remove(player);
});

let last = performance.now();
function frame(now) {
  const dt = (now - last) / 1000;
  last = now;
  lobby.interpolate(dt);
  stage.render(lobby.players);
  tags.update(lobby.players);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
