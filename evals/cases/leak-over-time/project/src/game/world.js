export function createWorld(scene) {
  const events = new EventTarget();
  const entities = new Set();

  return {
    scene,
    events,
    entities,
    add(entity) {
      entities.add(entity);
      scene.add(entity.object);
    },
    step(dt) {
      events.dispatchEvent(new CustomEvent('tick', { detail: dt }));
      for (const entity of entities) {
        if (entity.expired) {
          entity.destroy();
          entities.delete(entity);
        }
      }
    },
  };
}
