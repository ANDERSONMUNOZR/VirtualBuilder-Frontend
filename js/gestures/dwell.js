// "Clic con la mano quieta": los botones grandes marcados con data-hand-dwell se presionan
// dejando el cursor de la mano encima un momento. Más seguro que la pinza (no se activa al pasar de largo).

const MARGIN = 14;        // píxeles extra alrededor del botón
const GRACE_MS = 300;     // salir del botón por un instante (temblor) no reinicia la cuenta
const MAX_SPEED = 450;    // px/s: si la mano va más rápido, no cuenta

export class DwellClicker {
  constructor(ms = 800) {
    this.ms = ms;
    this.target = null;
    this.since = 0;
    this.lastInside = 0;
    this.used = false;
  }

  /** Botón con data-hand-dwell bajo (o muy cerca de) el cursor. */
  find(x, y) {
    const under = document.elementFromPoint(x, y)?.closest('[data-hand-dwell]');
    if (under && !under.disabled && under.offsetParent !== null) return under;
    if (this.target?.isConnected && this.target.offsetParent !== null) {
      const r = this.target.getBoundingClientRect();
      if (x >= r.left - MARGIN && x <= r.right + MARGIN && y >= r.top - MARGIN && y <= r.bottom + MARGIN) return this.target;
    }
    return null;
  }

  /** Devuelve el progreso (0 a 1) para dibujarlo en el cursor; al llegar a 1 presiona el botón. */
  update(x, y, speed, now) {
    const element = this.find(x, y);
    if (!element) {
      if (this.target && now - this.lastInside > GRACE_MS) this.reset();
      return 0;
    }
    if (element !== this.target) {
      this.reset();
      this.target = element;
      this.target.classList.add('vb-hand-hover');
      this.since = now;
    }
    this.lastInside = now;
    if (speed > MAX_SPEED) this.since = now;
    if (this.used) return 0;
    const progress = Math.min(1, (now - this.since) / this.ms);
    if (progress >= 1) {
      this.used = true; // para repetir hay que salir del botón y volver
      element.click();
    }
    return progress;
  }

  reset() {
    this.target?.classList.remove('vb-hand-hover');
    this.target = null;
    this.used = false;
  }
}
