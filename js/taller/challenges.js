// Retos guiados: objetos que se arman encajando figuras en su molde.
// Cada pieza indica su figura, color, tamaño (caja x/y/z), posición final y giro (en grados).

import { truck } from './examples.js';

const flat = { x: 0, y: 0, z: 0 };

function house() {
  return [
    { type: 'prism', color: '#f2f1ec', size: { x: 5, y: 3, z: 4 }, position: { x: 0, y: 1.5, z: 0 }, rotation: flat },
    { type: 'triprism', color: '#e5484d', size: { x: 5.5, y: 2, z: 4.5 }, position: { x: 0, y: 4, z: 0 }, rotation: flat },
    // Puerta y ventanas van pegadas al frente de la pared (sin meterse en ella)
    { type: 'prism', color: '#8a5a2b', size: { x: 1, y: 1.8, z: 0.5 }, position: { x: 0, y: 0.9, z: 2.25 }, rotation: flat },
    { type: 'cube', color: '#4cc3ff', size: { x: 0.8, y: 0.8, z: 0.8 }, position: { x: -1.6, y: 1.9, z: 2.4 }, rotation: flat },
    { type: 'cube', color: '#4cc3ff', size: { x: 0.8, y: 0.8, z: 0.8 }, position: { x: 1.6, y: 1.9, z: 2.4 }, rotation: flat },
    { type: 'cylinder', color: '#9a9993', size: { x: 0.7, y: 1.5, z: 0.7 }, position: { x: 1.6, y: 4.6, z: -0.9 }, rotation: flat },
  ];
}

function rocket() {
  return [
    { type: 'cylinder', color: '#9a9993', size: { x: 1.2, y: 0.6, z: 1.2 }, position: { x: 0, y: 0.3, z: 0 }, rotation: flat },
    { type: 'cylinder', color: '#f2f1ec', size: { x: 2, y: 4, z: 2 }, position: { x: 0, y: 2.6, z: 0 }, rotation: flat },
    { type: 'cone', color: '#e5484d', size: { x: 2, y: 1.75, z: 2 }, position: { x: 0, y: 5.475, z: 0 }, rotation: flat },
    // Ventana y aletas por fuera del cuerpo (pegadas, sin atravesarlo)
    { type: 'sphere', color: '#4cc3ff', size: { x: 1, y: 1, z: 1 }, position: { x: 0, y: 3.4, z: 1.5 }, rotation: flat },
    { type: 'triprism', color: '#ec5b1f', size: { x: 1.5, y: 1.5, z: 0.5 }, position: { x: -1.75, y: 1.35, z: 0 }, rotation: flat },
    { type: 'triprism', color: '#ec5b1f', size: { x: 1.5, y: 1.5, z: 0.5 }, position: { x: 1.75, y: 1.35, z: 0 }, rotation: flat },
  ];
}

export const CHALLENGES = [
  { id: 'truck', name: 'Camión', icon: 'bi-truck', pieces: truck },
  { id: 'house', name: 'Casa', icon: 'bi-house', pieces: house },
  { id: 'rocket', name: 'Cohete', icon: 'bi-rocket-takeoff', pieces: rocket },
];
