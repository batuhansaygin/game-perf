import { Vector3 } from 'three';

export function createNameTags(root, camera) {
  const tags = new Map();
  const point = new Vector3();

  return {
    add(player) {
      const element = document.createElement('div');
      element.className = 'tag';
      element.innerHTML = '<span class="name"></span><span class="hp"></span>';
      root.append(element);
      tags.set(player.id, element);
    },
    remove(player) {
      tags.get(player.id)?.remove();
      tags.delete(player.id);
    },
    update(players) {
      for (const player of players.values()) {
        const element = tags.get(player.id);
        if (!element) continue;
        element.querySelector('.name').textContent = player.name;
        element.querySelector('.hp').textContent = `${Math.round(player.health)} hp`;
        const half = element.offsetWidth / 2;
        point.fromArray(player.position);
        point.y += 2.2;
        point.project(camera);
        const x = ((point.x + 1) / 2) * root.clientWidth - half;
        const y = ((1 - point.y) / 2) * root.clientHeight;
        element.style.left = `${x}px`;
        element.style.top = `${y}px`;
        element.hidden = point.z > 1;
      }
    },
  };
}
