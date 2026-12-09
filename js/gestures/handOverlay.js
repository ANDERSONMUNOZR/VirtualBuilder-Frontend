// Dibuja las manos detectadas encima de toda la pantalla (como una constelación de puntos)
// y el cursor de la mano: anillo abierto = mano libre, anillo lleno = pinza, arco rojo = puño borrando.

import { CONNECTIONS, FINGERTIPS } from './gestures.js';

const HAND_PALM_PX = 34; // tamaño de la palma dibujada (la mano completa queda de unos 100 px)

export class HandOverlay {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'vb-hand-overlay';
    this.canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const ratio = Math.min(window.devicePixelRatio, 2);
    this.canvas.width = window.innerWidth * ratio;
    this.canvas.height = window.innerHeight * ratio;
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  clear() {
    this.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }

  /**
   * hands: [{ landmarks, state }]
   * extras: { hovering: boolean, fistProgress: 0..1, stretchLine: [{x,y},{x,y}] | null }
   */
  draw(hands, extras = {}) {
    const ctx = this.ctx;
    this.clear();

    for (const { landmarks, state, analysis } of hands) {
      if (!state.cursor) continue;
      // Mano en miniatura: se dibuja alrededor del cursor con un tamaño fijo (la palma mide HAND_PALM_PX),
      // en vez de ocupar media pantalla. Así no tapa el tablero en pantallas grandes.
      const anchor = analysis.point;
      const scale = HAND_PALM_PX / analysis.palm;
      const aspect = analysis.aspect ?? 4 / 3;
      const points = landmarks.map((p) => ({
        x: state.cursor.x - (p.x - anchor.x) * aspect * scale, // signo menos: efecto espejo
        y: state.cursor.y + (p.y - anchor.y) * scale,
      }));

      // Esqueleto de la mano
      ctx.strokeStyle = 'rgba(242, 241, 236, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const [a, b] of CONNECTIONS) {
        ctx.moveTo(points[a].x, points[a].y);
        ctx.lineTo(points[b].x, points[b].y);
      }
      ctx.stroke();

      // Articulaciones (las puntas de los dedos un poco más grandes)
      ctx.fillStyle = 'rgba(242, 241, 236, 0.85)';
      points.forEach((p, i) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, FINGERTIPS.includes(i) ? 3.5 : 2.2, 0, Math.PI * 2);
        ctx.fill();
      });

      // Cursor
      this.drawCursor(state, extras);
    }

    // Línea entre las dos manos mientras se estira una figura
    if (extras.stretchLine) {
      const [a, b] = extras.stretchLine;
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(242, 241, 236, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawCursor(state, { hovering = false, fistProgress = 0, dwellProgress = 0 }) {
    const ctx = this.ctx;
    const { x, y } = state.cursor;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#f2f1ec';
    ctx.beginPath();
    ctx.arc(x, y, hovering ? 20 : 14, 0, Math.PI * 2);
    ctx.stroke();
    if (state.pinching) {
      ctx.fillStyle = '#f2f1ec';
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    if (dwellProgress > 0) {
      // Arco que se llena mientras la mano se mantiene quieta sobre una figura del menú
      ctx.strokeStyle = '#f2f1ec';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 26, -Math.PI / 2, -Math.PI / 2 + dwellProgress * Math.PI * 2);
      ctx.stroke();
    }
    if (state.fist && fistProgress > 0) {
      ctx.strokeStyle = '#ff5a52';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 26, -Math.PI / 2, -Math.PI / 2 + fistProgress * Math.PI * 2);
      ctx.stroke();
    }
  }
}
