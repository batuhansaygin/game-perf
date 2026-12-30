import * as THREE from 'three';

const loader = new THREE.TextureLoader();

export function createDayCycle(scene, town) {
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.5);
  sun.position.set(30, 60, 25);
  const fill = new THREE.HemisphereLight(0xbcd8ff, 0x55504a, 1.2);
  scene.add(sun, fill);

  const day = loader.load('/textures/sky_day_2048.jpg');
  let nightSky = null;
  for (const texture of [day]) texture.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = day;

  const state = {
    night: false,
    setNight(on) {
      state.night = on;
      if (on && !nightSky) {
        // 8192 x 4096 star sky, fetched the first time it is needed
        nightSky = loader.load('/textures/sky_night_8k.jpg');
        nightSky.mapping = THREE.EquirectangularReflectionMapping;
      }
      scene.background = on ? nightSky : day;
      sun.intensity = on ? 0.15 : 2.5;
      fill.intensity = on ? 0.25 : 1.2;
      for (const lamp of town.lamps) lamp.visible = on;
    },
  };
  return state;
}
