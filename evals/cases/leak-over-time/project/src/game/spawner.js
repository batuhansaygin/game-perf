import { createDrone } from '../entities/drone.js';

const TARGET_ALIVE = 40;
const SPAWN_EVERY = 0.25;

export function createSpawner(world) {
  let since = 0;
  let serial = 0;
  return {
    update(dt) {
      since += dt;
      if (since < SPAWN_EVERY || world.entities.size >= TARGET_ALIVE) return;
      since = 0;
      world.add(createDrone(world, serial++));
    },
  };
}
