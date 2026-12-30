export function connectLobby(url = '/lobby') {
  const socket = new WebSocket(url.replace(/^\//, `ws://${location.host}/`));
  const players = new Map();
  const listeners = { join: [], leave: [] };

  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === 'join') {
      players.set(message.id, { ...message.player, target: message.player.position });
      listeners.join.forEach((fn) => fn(players.get(message.id)));
    } else if (message.type === 'leave') {
      const player = players.get(message.id);
      players.delete(message.id);
      listeners.leave.forEach((fn) => fn(player));
    } else if (message.type === 'state') {
      for (const [id, state] of message.players) Object.assign(players.get(id) ?? {}, state);
    }
  });

  return {
    players,
    on(type, fn) {
      listeners[type].push(fn);
    },
    interpolate(dt) {
      for (const player of players.values()) {
        for (let axis = 0; axis < 3; axis++) {
          player.position[axis] += (player.target[axis] - player.position[axis]) * Math.min(1, dt * 12);
        }
      }
    },
  };
}
