// Deshacer / rehacer del taller.
// Guarda cada diff { id, before, after }. Deshacer = volver a poner "before"; rehacer = volver a poner "after".
// Al arrastrar una figura se generan muchos cambios pequeños (no se guardan); al soltarla se guarda
// un solo paso con record(), para que un Ctrl+Z deshaga todo el movimiento.

export class ShapeHistory extends EventTarget {
  constructor(workshop, limit = 150) {
    super();
    this.workshop = workshop;
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];

    workshop.addEventListener('change', (event) => {
      if (event.detail.recordable) this.record(event.detail.diff);
    });
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  get canRedo() {
    return this.redoStack.length > 0;
  }

  record(diff) {
    if (!diff.length) return;
    this.undoStack.push(diff);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
    this.dispatchEvent(new Event('recorded')); // aviso: hubo una acción nueva del usuario
    this.notify();
  }

  /**
   * Agrega cambios automáticos (por ejemplo, figuras que se acomodaron por una colisión) al ÚLTIMO paso,
   * para que un solo Ctrl+Z deshaga la acción del usuario y sus consecuencias juntas.
   */
  extendLast(diff) {
    const last = this.undoStack[this.undoStack.length - 1];
    if (!last) return;
    for (const change of diff) {
      const existing = last.find((entry) => entry.id === change.id);
      if (existing) existing.after = change.after;
      else last.push({ id: change.id, before: change.before, after: change.after });
    }
  }

  undo() {
    const diff = this.undoStack.pop();
    if (!diff) return false;
    const changes = [...diff].reverse().map(({ id, before }) => ({ id, shape: before }));
    this.workshop.apply(changes, { source: 'undo', recordable: false });
    this.redoStack.push(diff);
    this.notify();
    return true;
  }

  redo() {
    const diff = this.redoStack.pop();
    if (!diff) return false;
    const changes = diff.map(({ id, after }) => ({ id, shape: after }));
    this.workshop.apply(changes, { source: 'redo', recordable: false });
    this.undoStack.push(diff);
    this.notify();
    return true;
  }

  /** Vacía el historial (por ejemplo, al empezar un reto o cuando una pieza queda encajada). */
  reset() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.notify();
  }

  notify() {
    this.dispatchEvent(new Event('change'));
  }
}
