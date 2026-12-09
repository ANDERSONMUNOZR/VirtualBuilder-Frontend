// "Voxelizar": convertir las figuras del taller (cubos, esferas, conos…) en bloques de Minecraft.
//
// Idea: el espacio se divide en cubitos (vóxeles) de 1/SCALE unidades. Para cada cubito se mira si su centro
// cae DENTRO de la figura; si cae, ahí va un bloque del color de la figura.
//
// Para saber si un punto está dentro de una figura girada y estirada, se "deshace" su transformación:
// el punto se lleva al espacio propio de la figura, donde siempre mide 1×1×1 y está centrada en (0, 0, 0).
// Ahí la prueba es una fórmula sencilla (la misma geometría que se estudia en clase):
//   esfera: x² + y² + z² ≤ 0,5²      cilindro: x² + z² ≤ 0,5²      cubo: |x|, |y|, |z| ≤ 0,5 …

import * as THREE from 'three';
import { shapeBounds } from '../taller/shapes.js';
import { colorToBlock } from './palette.js';

export const SCALE = 2; // bloques por cada unidad del taller (un cubo de lado 2 = 4×4×4 bloques)

const inBox = (p) => Math.abs(p.x) <= 0.5 && Math.abs(p.y) <= 0.5 && Math.abs(p.z) <= 0.5;
const inHeight = (p) => Math.abs(p.y) <= 0.5;

// Prueba "¿el punto está dentro?" de cada figura, en su espacio propio de 1×1×1.
const INSIDE = {
  cube: inBox,
  prism: inBox,
  sphere: (p) => p.lengthSq() <= 0.25,
  // Semiesfera: cúpula apoyada en la base (y = −0,5), estirada al doble de alto
  hemisphere: (p) => p.y >= -0.5 && p.x ** 2 + p.z ** 2 + ((p.y + 0.5) / 2) ** 2 <= 0.25,
  cylinder: (p) => inHeight(p) && p.x ** 2 + p.z ** 2 <= 0.25,
  // Cono y pirámide: el radio (o medio lado) se achica al subir: 0,5 abajo y 0 en la punta
  cone: (p) => inHeight(p) && p.x ** 2 + p.z ** 2 <= (0.5 * (0.5 - p.y)) ** 2,
  pyramid: (p) => inHeight(p) && Math.abs(p.x) <= 0.5 * (0.5 - p.y) && Math.abs(p.z) <= 0.5 * (0.5 - p.y),
  // Prisma triangular: triángulo en el plano XY (base abajo, punta arriba), extendido a lo largo de Z
  triprism: (p) => inHeight(p) && Math.abs(p.z) <= 0.5 && Math.abs(p.x) <= (0.5 - p.y) / 2,
};

const toRadians = (degrees) => (degrees * Math.PI) / 180;

/**
 * Convierte figuras en bloques para la zona de Minecraft.
 * size: tamaño de la zona [x, y, z] en bloques (el centro del tablero queda en el centro de la zona).
 * Devuelve [[x, y, z, "minecraft:..._concrete"], ...] en coordenadas locales de la zona.
 */
export function voxelizeShapes(shapes, { size = [48, 40, 48], scale = SCALE } = {}) {
  const cells = new Map(); // "x,y,z" -> [x, y, z, bloque] (si dos figuras se tocan, gana la última)
  const offsetX = Math.floor(size[0] / 2);
  const offsetZ = Math.floor(size[2] / 2);
  const center = new THREE.Vector3();
  const local = new THREE.Vector3();

  for (const shape of shapes) {
    const inside = INSIDE[shape.type];
    if (!inside) continue;
    // Matriz de la figura (mover + girar + estirar) y su inversa, para llevar puntos a su espacio propio
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(shape.position.x, shape.position.y, shape.position.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(
        toRadians(shape.rotation.x), toRadians(shape.rotation.y), toRadians(shape.rotation.z),
      )),
      new THREE.Vector3(shape.size.x, shape.size.y, shape.size.z),
    );
    const inverse = matrix.clone().invert();
    const block = colorToBlock(shape.color);
    const bounds = shapeBounds(shape);
    let added = 0;

    const add = (ix, iy, iz) => {
      const cell = [ix + offsetX, iy, iz + offsetZ, block];
      if (cell[0] < 0 || cell[0] >= size[0] || iy < 0 || iy >= size[1] || cell[2] < 0 || cell[2] >= size[2]) return;
      cells.set(`${cell[0]},${cell[1]},${cell[2]}`, cell);
      added++;
    };

    for (let ix = Math.floor(bounds.min.x * scale); ix < Math.ceil(bounds.max.x * scale); ix++) {
      for (let iy = Math.floor(bounds.min.y * scale); iy < Math.ceil(bounds.max.y * scale); iy++) {
        for (let iz = Math.floor(bounds.min.z * scale); iz < Math.ceil(bounds.max.z * scale); iz++) {
          center.set((ix + 0.5) / scale, (iy + 0.5) / scale, (iz + 0.5) / scale); // centro del cubito
          local.copy(center).applyMatrix4(inverse);
          if (inside(local)) add(ix, iy, iz);
        }
      }
    }
    // Una pieza más delgada que un bloque podría no tocar ningún centro: al menos un bloque en su centro.
    if (added === 0) {
      const p = shape.position;
      add(Math.floor(p.x * scale), Math.floor(p.y * scale), Math.floor(p.z * scale));
    }
  }
  return [...cells.values()];
}
