// Acciones del taller: figura seleccionada, color, agregar, colocar, duplicar, borrar, mover, girar y cambiar medidas.
// Lo usan el mouse, el teclado y los gestos de MediaPipe.
//
// Colocación "como Minecraft" (pegar a caras): se apunta a una cara de una figura (o al suelo) y la figura
// nueva queda pegada justo contra esa cara, alineada a la cuadrícula. No hay gravedad ni física:
// una figura pegada al costado de otra se queda ahí, aunque esté en el aire.

import { SHAPES, PLATFORM, paramsOf, shapeBounds } from './shapes.js';

const STEP = 0.5;
export const snapValue = (value, step = STEP) => Math.round(value / step) * step;

export class ShapeEditor extends EventTarget {
  constructor(workshop) {
    super();
    this.workshop = workshop;
    this.selectedId = null;
    this.color = '#f2f1ec';
    this.snap = true;            // Imán: posiciones en pasos de 0,5 de la cuadrícula
    this.faceSnap = true;        // Pegar a caras (como Minecraft)
    this.faceSnapSuspended = false; // en los retos se desactiva (el molde ya dice dónde va cada pieza)
    this.placingType = null;     // figura "en la mano" para colocarla con clic (null = ninguna)

    workshop.addEventListener('change', (event) => {
      // Si se borró la figura seleccionada, se quita la selección.
      if (this.selectedId && !workshop.get(this.selectedId)) this.select(null);
      else if (event.detail.diff.some((d) => d.id === this.selectedId)) this.notify('shapechange');
    });
  }

  get selected() {
    return this.selectedId ? this.workshop.get(this.selectedId) : null;
  }

  select(id) {
    const next = id && this.workshop.get(id) ? id : null;
    if (next === this.selectedId) return;
    this.selectedId = next;
    this.notify('selectionchange');
  }

  setColor(color) {
    this.color = color;
    if (this.selectedId) this.workshop.update(this.selectedId, { color });
    this.notify('statechange');
  }

  setSnap(enabled) {
    this.snap = enabled;
    this.notify('statechange');
  }

  setFaceSnap(enabled) {
    this.faceSnap = enabled;
    this.notify('statechange');
  }

  get faceSnapping() {
    return this.faceSnap && !this.faceSnapSuspended;
  }

  /** Elige (o suelta) la figura que se va a colocar con clic. Elegir la misma otra vez la suelta. */
  setPlacing(type) {
    this.placingType = type && type !== this.placingType && SHAPES[type] ? type : null;
    this.notify('statechange');
  }

  /** Figura nueva con medidas por defecto (todavía sin posición). */
  template(type) {
    const def = SHAPES[type];
    return { type, color: this.color, size: def.toSize(def.defaults), rotation: { x: 0, y: 0, z: 0 } };
  }

  /** Mitad del ancho, alto y fondo que ocupa una figura (con su giro). */
  halfExtents(shape) {
    const b = shapeBounds(shape, { x: 0, y: 0, z: 0 });
    return { x: (b.max.x - b.min.x) / 2, y: (b.max.y - b.min.y) / 2, z: (b.max.z - b.min.z) / 2 };
  }

  /**
   * Dónde queda una figura si se coloca contra lo que apunta el rayo (la técnica de Minecraft):
   *   hit = { targetId, point, normal }   (targetId = null -> el rayo tocó el suelo)
   * - La figura nueva queda pegada a la cara apuntada (encima, debajo o a un costado), sin encimarse.
   * - En las otras dos direcciones se alinea con los bordes de esa cara, como los bloques de Minecraft:
   *   dos cubos iguales quedan exactamente uno junto al otro; uno pequeño sobre uno grande se acomoda
   *   en "casillas" del tamaño del pequeño, empezando en el borde.
   */
  placementFor(shape, hit) {
    const half = this.halfExtents(shape);
    const s = this.snap ? snapValue : (v) => v;
    if (!hit.targetId) return this.constrain({ x: s(hit.point.x), y: half.y, z: s(hit.point.z) }, half);

    const target = this.workshop.get(hit.targetId);
    const b = shapeBounds(target);
    const n = hit.normal;
    const axis = ['x', 'y', 'z'].reduce((best, a) => (Math.abs(n[a]) > Math.abs(n[best]) ? a : best), 'x');
    const out = n[axis] > 0;
    const position = {};
    for (const a of ['x', 'y', 'z']) {
      position[a] = a === axis
        ? (out ? b.max[a] + half[a] : b.min[a] - half[a])
        : alignOnFace(hit.point[a], b.min[a], b.max[a], half[a]);
    }
    return {
      x: Math.max(-PLATFORM.half, Math.min(PLATFORM.half, position.x)),
      y: Math.max(half.y, Math.min(PLATFORM.maxHeight, position.y)),
      z: Math.max(-PLATFORM.half, Math.min(PLATFORM.half, position.z)),
    };
  }

  /** Coloca una figura nueva en una posición (la usa el modo "colocar con clic"). */
  addShapeAt(type, position) {
    const id = this.workshop.add({ ...this.template(type), position });
    this.select(id);
    return id;
  }

  /** Busca un lugar libre cerca del centro para que la figura nueva no aparezca dentro de otra. */
  freeSpot(size) {
    const candidates = [];
    for (let i = -3; i <= 3; i++) {
      for (let j = -2; j <= 2; j++) candidates.push({ x: i * 2.5, z: j * 2.5 });
    }
    candidates.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    const others = this.workshop.all();
    const overlaps = ({ x, z }) => others.some((o) =>
      Math.abs(o.position.x - x) < (o.size.x + size.x) / 2 + 0.2 &&
      Math.abs(o.position.z - z) < (o.size.z + size.z) / 2 + 0.2);
    return candidates.find((c) => !overlaps(c)) ?? { x: 0, z: 0 };
  }

  /** Agrega una figura en un lugar libre del suelo (lo usa el menú de los gestos). */
  addShape(type) {
    if (!SHAPES[type]) return null;
    const shape = this.template(type);
    const spot = this.freeSpot(shape.size);
    return this.addShapeAt(type, { x: spot.x, y: shape.size.y / 2, z: spot.z });
  }

  duplicate() {
    const shape = this.selected;
    if (!shape) return null;
    const beside = { ...shape.position, x: shape.position.x + shape.size.x / 2 + 1 };
    const id = this.workshop.add({ ...shape, locked: false, position: beside });
    this.select(id);
    return id;
  }

  removeSelected() {
    if (this.selectedId) this.workshop.remove(this.selectedId);
  }

  /** Cambia una medida (radio, lado...). La base de la figura se queda donde estaba: crece hacia arriba. */
  shapeWithParam(shape, key, value) {
    const def = SHAPES[shape.type];
    const size = def.toSize({ ...paramsOf(shape), [key]: value });
    return this.keepSupported(shape, { ...shape, size });
  }

  /** Tras cambiar tamaño o giro, la base de la figura se queda a la misma altura (en el suelo o sobre otra). */
  keepSupported(before, after) {
    const oldBottom = Math.max(0, shapeBounds(before).min.y);
    return { ...after, position: { ...after.position, y: oldBottom + this.halfExtents(after).y } };
  }

  /** Agranda o achica todas las medidas a la vez (lo usan las dos manos). */
  shapeScaled(shape, factor) {
    const def = SHAPES[shape.type];
    const params = paramsOf(shape);
    for (const key of Object.keys(params)) params[key] *= factor;
    return this.keepSupported(shape, { ...shape, size: def.toSize(params) });
  }

  nudge(dx, dy, dz) {
    const shape = this.selected;
    if (!shape || shape.locked) return;
    const p = shape.position;
    const half = this.halfExtents(shape);
    this.workshop.update(shape.id, { position: { x: p.x + dx, y: Math.max(half.y, p.y + dy), z: p.z + dz } });
  }

  rotate(axis, degrees) {
    const shape = this.selected;
    if (!shape || shape.locked) return;
    const rotated = { ...shape, rotation: { ...shape.rotation, [axis]: shape.rotation[axis] + degrees } };
    this.workshop.apply([{ id: shape.id, shape: this.keepSupported(shape, rotated) }]);
  }

  scale(factor) {
    const shape = this.selected;
    if (shape) this.workshop.apply([{ id: shape.id, shape: this.shapeScaled(shape, factor) }]);
  }

  /**
   * Posición ajustada a la cuadrícula (si el imán está activo), dentro de la plataforma y nunca bajo el suelo.
   * half: mitades de la figura (para que no se hunda en el suelo). snapY = false deja la altura exacta.
   */
  constrain(position, half = { y: 0 }, snapY = true) {
    const s = this.snap ? snapValue : (v) => v;
    const y = snapY && this.snap ? snapValue(position.y, 0.25) : position.y;
    return {
      x: Math.max(-PLATFORM.half, Math.min(PLATFORM.half, s(position.x))),
      y: Math.max(half.y, Math.min(PLATFORM.maxHeight, y)),
      z: Math.max(-PLATFORM.half, Math.min(PLATFORM.half, s(position.z))),
    };
  }

  notify(type) {
    this.dispatchEvent(new Event(type));
    if (type !== 'statechange') this.dispatchEvent(new Event('statechange'));
  }
}

/**
 * Centro de la figura nueva a lo largo de una cara que va de `lo` a `hi`, alineado como en Minecraft.
 * La cara se divide en casillas del tamaño de la figura (2·half) contadas desde el borde `lo`,
 * y se elige la casilla donde apunta el mouse (`aimed`).
 * Si la figura es igual o más grande que la cara, queda centrada en ella.
 */
function alignOnFace(aimed, lo, hi, half) {
  const size = 2 * half;
  if (size >= hi - lo - 1e-6) return (lo + hi) / 2;
  const slot = Math.round((aimed - lo - half) / size);
  return Math.max(lo + half, Math.min(hi - half, lo + half + slot * size));
}
