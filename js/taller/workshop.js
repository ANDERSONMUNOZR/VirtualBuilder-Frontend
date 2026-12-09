// Modelo de datos del taller: la lista de figuras.
// Igual que el mundo de bloques, no sabe nada de 3D: guarda datos y avisa cuando cambian.
// Una figura es: { id, type, color, position:{x,y,z}, size:{x,y,z}, rotation:{x,y,z} (grados) }
// Cada cambio se comunica como un diff: { id, before, after } (before = null -> nueva, after = null -> borrada).

import { normalizeShape } from './shapes.js';

const copy = (value) => (value ? structuredClone(value) : null);

export class Workshop extends EventTarget {
  constructor() {
    super();
    this.shapes = new Map();
    this.nextId = 1;
  }

  createId() {
    return `s${this.nextId++}`;
  }

  get count() {
    return this.shapes.size;
  }

  get(id) {
    return copy(this.shapes.get(id));
  }

  all() {
    return [...this.shapes.values()].map(copy);
  }

  /**
   * Aplica cambios [{ id, shape }] (shape = null para borrar).
   * source: quién hizo el cambio (user, drag, undo, gesture, ...).
   * recordable: si el historial debe guardarlo para poder deshacerlo.
   */
  apply(changes, { source = 'user', recordable = true } = {}) {
    const diff = [];
    for (const { id, shape } of changes) {
      const before = copy(this.shapes.get(id));
      const after = shape ? normalizeShape({ ...copy(shape), id }) : null;
      if (!before && !after) continue;
      if (after) this.shapes.set(id, after);
      else this.shapes.delete(id);
      diff.push({ id, before, after: copy(after) });

      // Si se cargan figuras con id (por ejemplo al deshacer), el contador no debe repetirlos.
      const number = Number(String(id).slice(1));
      if (number >= this.nextId) this.nextId = number + 1;
    }
    if (diff.length > 0) {
      this.dispatchEvent(new CustomEvent('change', { detail: { diff, source, recordable } }));
    }
    return diff;
  }

  add(shape, options) {
    const id = this.createId();
    this.apply([{ id, shape }], options);
    return id;
  }

  update(id, patch, options) {
    const current = this.shapes.get(id);
    if (!current) return [];
    return this.apply([{ id, shape: { ...copy(current), ...patch } }], options);
  }

  remove(id, options) {
    return this.apply([{ id, shape: null }], options);
  }

  clear(options) {
    return this.apply([...this.shapes.keys()].map((id) => ({ id, shape: null })), options);
  }
}
