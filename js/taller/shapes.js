// Catálogo de figuras geométricas del taller.
// Cada figura define:
//   params    -> sus medidas (lado, radio, altura...) con límites para los controles
//   toSize    -> convierte esas medidas en el tamaño de su "caja" (ancho x, alto y, fondo z)
//   fromSize  -> lo contrario
//   volume    -> fórmula del volumen (la parte educativa)
//   geometry  -> la forma 3D de tamaño 1x1x1; luego se escala con el tamaño real
// Todas las medidas están en "u" (unidades de la cuadrícula).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PLATFORM = Object.freeze({ half: 10, maxHeight: 12 });

/** Número con coma decimal y máximo 2 decimales: 3.14159 -> "3,14". */
export const fmt = (n) => Number(n.toFixed(2)).toLocaleString('es-EC', { maximumFractionDigits: 2 });

const flat = (geometry) => {
  // Caras planas (sin suavizado): se ven bien las aristas de pirámides y prismas.
  const result = geometry.toNonIndexed();
  result.computeVertexNormals();
  return result;
};

function hemisphereGeometry() {
  const dome = new THREE.SphereGeometry(0.5, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, 2, 1);          // la cúpula ocupa toda la altura de la caja
  dome.translate(0, -0.5, 0);
  const base = new THREE.CircleGeometry(0.5, 40);
  base.rotateX(Math.PI / 2);    // el círculo de la base mira hacia abajo
  base.translate(0, -0.5, 0);
  return mergeGeometries([dome, base]);
}

function pyramidGeometry() {
  // Un cono de 4 lados es una pirámide; se gira 45° para que la base quede alineada.
  const geometry = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1);
  geometry.rotateY(Math.PI / 4);
  return flat(geometry);
}

function triangularPrismGeometry() {
  const triangle = new THREE.Shape([
    new THREE.Vector2(-0.5, -0.5),
    new THREE.Vector2(0.5, -0.5),
    new THREE.Vector2(0, 0.5),
  ]);
  const geometry = new THREE.ExtrudeGeometry(triangle, { depth: 1, bevelEnabled: false });
  geometry.translate(0, 0, -0.5);
  return flat(geometry);
}

// Íconos de línea para la biblioteca (SVG de 40x40).
const icon = (paths) =>
  `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const SHAPES = {
  cube: {
    name: 'Cubo',
    params: [{ key: 'side', label: 'Lado', symbol: 'a', min: 0.5, max: 10, step: 0.5 }],
    defaults: { side: 2 },
    toSize: (p) => ({ x: p.side, y: p.side, z: p.side }),
    fromSize: (s) => ({ side: s.x }),
    volume: (p) => p.side ** 3,
    formula: (p) => `V = a³ = ${fmt(p.side)}³`,
    geometry: () => new THREE.BoxGeometry(1, 1, 1),
    icon: icon('<path d="M20 6 33 13v14L20 34 7 27V13z"/><path d="M7 13l13 7 13-7M20 20v14"/>'),
  },
  prism: {
    name: 'Prisma rectangular',
    params: [
      { key: 'length', label: 'Largo', symbol: 'l', min: 0.5, max: 12, step: 0.5 },
      { key: 'width', label: 'Ancho', symbol: 'a', min: 0.5, max: 12, step: 0.5 },
      { key: 'height', label: 'Alto', symbol: 'h', min: 0.5, max: 10, step: 0.5 },
    ],
    defaults: { length: 4, width: 2, height: 1.5 },
    toSize: (p) => ({ x: p.length, y: p.height, z: p.width }),
    fromSize: (s) => ({ length: s.x, width: s.z, height: s.y }),
    volume: (p) => p.length * p.width * p.height,
    formula: (p) => `V = l · a · h = ${fmt(p.length)} · ${fmt(p.width)} · ${fmt(p.height)}`,
    geometry: () => new THREE.BoxGeometry(1, 1, 1),
    icon: icon('<path d="M4 15 14 9h22v14l-10 7H4z"/><path d="M4 15h22l10-6M26 15v15"/>'),
  },
  sphere: {
    name: 'Esfera',
    params: [{ key: 'radius', label: 'Radio', symbol: 'r', min: 0.25, max: 5, step: 0.25 }],
    defaults: { radius: 1 },
    toSize: (p) => ({ x: p.radius * 2, y: p.radius * 2, z: p.radius * 2 }),
    fromSize: (s) => ({ radius: s.x / 2 }),
    volume: (p) => (4 / 3) * Math.PI * p.radius ** 3,
    formula: (p) => `V = 4/3 · π · r³ = 4/3 · π · ${fmt(p.radius)}³`,
    geometry: () => new THREE.SphereGeometry(0.5, 40, 24),
    icon: icon('<circle cx="20" cy="20" r="14"/><ellipse cx="20" cy="20" rx="14" ry="5"/>'),
  },
  hemisphere: {
    name: 'Semiesfera',
    params: [{ key: 'radius', label: 'Radio', symbol: 'r', min: 0.25, max: 5, step: 0.25 }],
    defaults: { radius: 1.5 },
    toSize: (p) => ({ x: p.radius * 2, y: p.radius, z: p.radius * 2 }),
    fromSize: (s) => ({ radius: s.x / 2 }),
    volume: (p) => (2 / 3) * Math.PI * p.radius ** 3,
    formula: (p) => `V = 2/3 · π · r³ = 2/3 · π · ${fmt(p.radius)}³`,
    geometry: hemisphereGeometry,
    icon: icon('<path d="M6 27a14 14 0 0 1 28 0"/><ellipse cx="20" cy="27" rx="14" ry="4"/>'),
  },
  cylinder: {
    name: 'Cilindro',
    params: [
      { key: 'radius', label: 'Radio', symbol: 'r', min: 0.25, max: 5, step: 0.25 },
      { key: 'height', label: 'Altura', symbol: 'h', min: 0.25, max: 10, step: 0.25 },
    ],
    defaults: { radius: 1, height: 2 },
    toSize: (p) => ({ x: p.radius * 2, y: p.height, z: p.radius * 2 }),
    fromSize: (s) => ({ radius: s.x / 2, height: s.y }),
    volume: (p) => Math.PI * p.radius ** 2 * p.height,
    formula: (p) => `V = π · r² · h = π · ${fmt(p.radius)}² · ${fmt(p.height)}`,
    geometry: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 40),
    icon: icon('<ellipse cx="20" cy="10" rx="11" ry="4"/><path d="M9 10v20M31 10v20"/><path d="M9 30a11 4 0 0 0 22 0"/>'),
  },
  cone: {
    name: 'Cono',
    params: [
      { key: 'radius', label: 'Radio', symbol: 'r', min: 0.25, max: 5, step: 0.25 },
      { key: 'height', label: 'Altura', symbol: 'h', min: 0.25, max: 10, step: 0.25 },
    ],
    defaults: { radius: 1, height: 2.5 },
    toSize: (p) => ({ x: p.radius * 2, y: p.height, z: p.radius * 2 }),
    fromSize: (s) => ({ radius: s.x / 2, height: s.y }),
    volume: (p) => (1 / 3) * Math.PI * p.radius ** 2 * p.height,
    formula: (p) => `V = 1/3 · π · r² · h = 1/3 · π · ${fmt(p.radius)}² · ${fmt(p.height)}`,
    geometry: () => new THREE.ConeGeometry(0.5, 1, 40),
    icon: icon('<path d="M20 5 9 30M20 5l11 25"/><path d="M9 30a11 4 0 0 0 22 0"/>'),
  },
  pyramid: {
    name: 'Pirámide',
    params: [
      { key: 'base', label: 'Lado de la base', symbol: 'b', min: 0.5, max: 10, step: 0.5 },
      { key: 'height', label: 'Altura', symbol: 'h', min: 0.5, max: 10, step: 0.5 },
    ],
    defaults: { base: 2, height: 2 },
    toSize: (p) => ({ x: p.base, y: p.height, z: p.base }),
    fromSize: (s) => ({ base: s.x, height: s.y }),
    volume: (p) => (1 / 3) * p.base ** 2 * p.height,
    formula: (p) => `V = 1/3 · b² · h = 1/3 · ${fmt(p.base)}² · ${fmt(p.height)}`,
    geometry: pyramidGeometry,
    icon: icon('<path d="M20 5 5 28l13 6 17-8z"/><path d="M20 5l-2 29"/>'),
  },
  triprism: {
    name: 'Prisma triangular',
    params: [
      { key: 'base', label: 'Base del triángulo', symbol: 'b', min: 0.5, max: 10, step: 0.5 },
      { key: 'height', label: 'Altura del triángulo', symbol: 'h', min: 0.5, max: 10, step: 0.5 },
      { key: 'length', label: 'Largo', symbol: 'l', min: 0.5, max: 12, step: 0.5 },
    ],
    defaults: { base: 2, height: 1.5, length: 3 },
    toSize: (p) => ({ x: p.base, y: p.height, z: p.length }),
    fromSize: (s) => ({ base: s.x, height: s.y, length: s.z }),
    volume: (p) => ((p.base * p.height) / 2) * p.length,
    formula: (p) => `V = (b · h ÷ 2) · l = (${fmt(p.base)} · ${fmt(p.height)} ÷ 2) · ${fmt(p.length)}`,
    geometry: triangularPrismGeometry,
    icon: icon('<path d="M6 30 15 12l9 18zM15 12l15-5 9 18-15 5"/>'),
  },
};

export const COLORS = [
  { id: '#f2f1ec', name: 'Blanco' },
  { id: '#9a9993', name: 'Gris' },
  { id: '#2b2b2d', name: 'Negro' },
  { id: '#e5484d', name: 'Rojo' },
  { id: '#ec5b1f', name: 'Naranja' },
  { id: '#f5c518', name: 'Amarillo' },
  { id: '#46a758', name: 'Verde' },
  { id: '#4cc3ff', name: 'Celeste' },
  { id: '#3e63dd', name: 'Azul' },
  { id: '#8e4ec6', name: 'Morado' },
];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const UNIT_BOX = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
const tmpMatrix = new THREE.Matrix4();
const tmpQuaternion = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();

/**
 * Caja que ocupa una figura en el espacio (alineada con los ejes), teniendo en cuenta su giro.
 * Sirve para saber si dos figuras se "tocan" desde arriba y apilarlas.
 */
export function shapeBounds(shape, position = shape.position) {
  const r = shape.rotation;
  tmpEuler.set((r.x * Math.PI) / 180, (r.y * Math.PI) / 180, (r.z * Math.PI) / 180);
  tmpQuaternion.setFromEuler(tmpEuler);
  tmpMatrix.compose(
    new THREE.Vector3(position.x, position.y, position.z),
    tmpQuaternion,
    new THREE.Vector3(shape.size.x, shape.size.y, shape.size.z),
  );
  return UNIT_BOX.clone().applyMatrix4(tmpMatrix);
}

/** Medidas (lado, radio...) de una figura a partir de su tamaño. */
export function paramsOf(shape) {
  return SHAPES[shape.type].fromSize(shape.size);
}

export function volumeOf(shape) {
  return SHAPES[shape.type].volume(paramsOf(shape));
}

/**
 * Corrige una figura para que sea válida: medidas dentro de los límites, proporciones correctas
 * (un cubo siempre tiene sus 3 lados iguales) y posición dentro de la plataforma.
 */
export function normalizeShape(shape) {
  const def = SHAPES[shape.type];
  const params = def.fromSize(shape.size);
  for (const p of def.params) params[p.key] = clamp(Number(params[p.key]) || p.min, p.min, p.max);
  const r = shape.rotation ?? { x: 0, y: 0, z: 0 };
  return {
    ...shape,
    size: def.toSize(params),
    position: {
      x: clamp(shape.position.x, -PLATFORM.half, PLATFORM.half),
      y: clamp(shape.position.y, 0, PLATFORM.maxHeight),
      z: clamp(shape.position.z, -PLATFORM.half, PLATFORM.half),
    },
    rotation: { x: ((r.x % 360) + 360) % 360, y: ((r.y % 360) + 360) % 360, z: ((r.z % 360) + 360) % 360 },
  };
}
