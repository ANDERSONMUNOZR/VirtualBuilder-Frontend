// Colores de la web -> bloques de concreto de Minecraft (16 colores).

// Color aproximado de cada concreto (RGB), para buscar el más parecido.
const CONCRETE = {
  white: [207, 213, 214], orange: [224, 97, 1], magenta: [169, 48, 159], light_blue: [36, 137, 199],
  yellow: [241, 175, 21], lime: [94, 169, 24], pink: [213, 101, 142], gray: [54, 57, 61],
  light_gray: [125, 125, 115], cyan: [21, 119, 136], purple: [100, 32, 156], blue: [44, 46, 143],
  brown: [96, 60, 32], green: [73, 91, 36], red: [142, 33, 33], black: [8, 10, 15],
};

// Los colores de la paleta del taller, elegidos a mano (a veces "el más parecido" por números no es el que el ojo espera).
const KNOWN = {
  '#f2f1ec': 'white', '#9a9993': 'light_gray', '#2b2b2d': 'gray', '#e5484d': 'red', '#ec5b1f': 'orange',
  '#f5c518': 'yellow', '#46a758': 'lime', '#4cc3ff': 'light_blue', '#3e63dd': 'blue', '#8e4ec6': 'purple',
  '#8a5a2b': 'brown',
};

const hexToRgb = (hex) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Bloque de concreto para un color "#rrggbb": "minecraft:red_concrete". */
export function colorToBlock(hex) {
  const key = String(hex).toLowerCase();
  let name = KNOWN[key];
  if (!name) {
    // Color libre: el concreto con menor distancia de color (distancia entre dos puntos en el espacio RGB).
    const [r, g, b] = hexToRgb(key);
    let best = Infinity;
    for (const [candidate, [cr, cg, cb]] of Object.entries(CONCRETE)) {
      const distance = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
      if (distance < best) { best = distance; name = candidate; }
    }
  }
  return `minecraft:${name}_concrete`;
}
