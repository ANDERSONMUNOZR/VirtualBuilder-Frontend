// Creaciones de ejemplo armadas solo con figuras geométricas.
// Las piezas no se meten unas dentro de otras: así respetan la detección de colisiones del taller.

/** Camión: caja (prisma) + carga (semiesfera) + cabina y capó (prismas) + 2 ventanas + 4 ruedas (cilindros). */
export function truck() {
  const flat = { x: 0, y: 0, z: 0 };
  const wheel = (x, z) => ({
    type: 'cylinder', color: '#2b2b2d',
    size: { x: 1.6, y: 0.5, z: 1.6 },               // radio 0,8 · grosor 0,5
    position: { x, y: 0.8, z },                      // las ruedas van por fuera de la caja (z = ±1,45)
    rotation: { x: 90, y: 0, z: 0 },                 // acostado: la rueda mira hacia el costado
  });
  const window = (z) => ({
    type: 'prism', color: '#4cc3ff', size: { x: 0.9, y: 0.8, z: 0.5 }, position: { x: 1.5, y: 3.0, z }, rotation: flat,
  });
  return [
    { type: 'prism', color: '#f2f1ec', size: { x: 4.4, y: 1.4, z: 2.4 }, position: { x: -1.5, y: 1.7, z: 0 }, rotation: flat },
    { type: 'hemisphere', color: '#f5c518', size: { x: 2.4, y: 1.2, z: 2.4 }, position: { x: -1.5, y: 3.0, z: 0 }, rotation: flat },
    { type: 'prism', color: '#ec5b1f', size: { x: 1.6, y: 2.6, z: 2.4 }, position: { x: 1.5, y: 2.3, z: 0 }, rotation: flat },
    { type: 'prism', color: '#ec5b1f', size: { x: 1.6, y: 1.3, z: 2.4 }, position: { x: 3.1, y: 1.65, z: 0 }, rotation: flat },
    window(1.45), window(-1.45),
    wheel(-2.6, 1.45), wheel(-2.6, -1.45), wheel(2.6, 1.45), wheel(2.6, -1.45),
  ];
}
