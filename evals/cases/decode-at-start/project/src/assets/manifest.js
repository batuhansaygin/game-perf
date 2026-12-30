const image = (name) => ({ name, url: `/img/${name}.png` });
const sound = (name) => ({ name, url: `/snd/${name}.adp` });

// The title screen shows: title, button, cursor, hall_floor, hall_wall; it plays: menu_theme, click.
export const TEXTURES = [
  image('title'), image('button'), image('cursor'), image('hall_floor'), image('hall_wall'),
  ...Array.from({ length: 24 }, (_, i) => image(`level${1 + Math.floor(i / 4)}_tiles${i % 4}`)),
  ...Array.from({ length: 18 }, (_, i) => image(`enemy_${String(i).padStart(2, '0')}`)),
];

export const SOUNDS = [
  sound('menu_theme'), sound('click'),
  ...Array.from({ length: 6 }, (_, i) => sound(`level${i + 1}_theme`)),
  ...Array.from({ length: 30 }, (_, i) => sound(`fx_${String(i).padStart(2, '0')}`)),
];
