import * as THREE from 'three';

function nameTag(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = '32px sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText(text, 12, 44);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas) }));
  sprite.scale.set(3, 0.75, 1);
  sprite.position.y = 1.4;
  return sprite;
}

export function createDrone(world, serial) {
  const object = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.TorusKnotGeometry(0.6, 0.2, 64, 12),
    new THREE.MeshStandardMaterial({ color: 0x66c2ff, metalness: 0.4 }),
  );
  object.add(body, nameTag(`D-${serial}`));
  object.position.set(((serial * 7) % 40) - 20, 1, ((serial * 11) % 30) - 15);

  const drone = {
    object,
    age: 0,
    expired: false,
    destroy() {
      world.scene.remove(object);
    },
  };

  const onTick = (event) => {
    drone.age += event.detail;
    body.rotation.y += event.detail * 2;
    object.position.y = 1 + Math.sin(drone.age * 3 + serial) * 0.4;
    object.updateMatrixWorld();
    if (drone.age > 12) drone.expired = true;
  };
  world.events.addEventListener('tick', onTick);

  return drone;
}
