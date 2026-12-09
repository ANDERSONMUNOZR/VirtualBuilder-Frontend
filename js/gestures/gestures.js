// Reconocimiento de gestos a partir de los 21 puntos de una mano (MediaPipe).
//
//   0 muñeca · 4 punta del pulgar · 8 punta del índice · 12 medio · 16 anular · 20 meñique
//   5, 9, 13, 17 = nudillos (base de los dedos)
//
// Todas las distancias se dividen por el tamaño de la palma (muñeca -> nudillo del medio),
// así el gesto funciona igual con la mano cerca o lejos de la cámara.

export const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],           // pulgar
  [0, 5], [5, 6], [6, 7], [7, 8],           // índice
  [5, 9], [9, 10], [10, 11], [11, 12],      // medio
  [9, 13], [13, 14], [14, 15], [15, 16],    // anular
  [13, 17], [17, 18], [18, 19], [19, 20],   // meñique
  [0, 17],                                  // palma
];
export const FINGERTIPS = [4, 8, 12, 16, 20];

// Umbrales (se pueden ajustar probando con la cámara real)
export const PINCH_ON = 0.32;   // pulgar e índice más cerca que esto -> empieza la pinza
export const PINCH_OFF = 0.48;  // se suelta al separarlos más que esto (histéresis: evita parpadeos)
export const CURLED = 0.8;      // punta del dedo más cerca del centro de la palma que esto -> dedo doblado
export const EXTENDED = 1.0;    // más lejos que esto -> dedo estirado
// Zona de la imagen de la cámara que se usa para mover el cursor por TODA la pantalla.
// Es un poco más chica que la imagen para llegar a los bordes sin que la mano salga de cámara.
// (Una zona más chica haría el cursor más rápido: el usuario prefirió esta velocidad.)
const ZONE = { left: 0.12, right: 0.88, top: 0.12, bottom: 0.88 };

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/**
 * Mide una mano y reconoce su postura:
 *   'fist' ✊ (4 dedos doblados) · 'two' ✌️ (índice y medio estirados, anular y meñique doblados)
 *   'open' ✋ (4 dedos estirados) · 'other' (cualquier otra)
 * Además: tamaño de la palma (sirve para saber si la mano se acerca o se aleja), apertura de la pinza y cursor.
 */
export function analyzeHand(lm, aspect) {
  const dist = (a, b) => Math.hypot((lm[a].x - lm[b].x) * aspect, lm[a].y - lm[b].y);
  const palm = dist(0, 9) || 1e-6;
  const palmCenter = [0, 5, 9, 13, 17].reduce(
    (acc, i) => ({ x: acc.x + lm[i].x / 5, y: acc.y + lm[i].y / 5 }), { x: 0, y: 0 });
  const toCenter = (i) => Math.hypot((lm[i].x - palmCenter.x) * aspect, lm[i].y - palmCenter.y) / palm;

  const reach = [8, 12, 16, 20].map(toCenter); // índice, medio, anular, meñique
  const curled = reach.map((r) => r < CURLED);
  const extended = reach.map((r) => r > EXTENDED);
  let pose = 'other';
  if (curled.every(Boolean)) pose = 'fist';
  // Dos dedos: índice y medio estirados; anular y meñique sin estirar (no hace falta doblarlos del todo).
  else if (extended[0] && extended[1] && !extended[2] && !extended[3]) pose = 'two';
  else if (extended.every(Boolean)) pose = 'open';

  return {
    palm,
    aspect,
    pose,
    fist: pose === 'fist',
    pinchRatio: dist(4, 8) / palm,
    palmCenter,
    // El cursor es el punto medio entre pulgar e índice: no salta al cerrar la pinza.
    point: { x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 },
  };
}

/**
 * Convierte un punto de la cámara (0..1) en píxeles de la pantalla.
 * La imagen se refleja como un espejo (x = 1 - x): si mueves la mano a la derecha, el cursor va a la derecha.
 */
export function toScreen(point, clampToEdges = true) {
  let nx = (1 - point.x - ZONE.left) / (ZONE.right - ZONE.left);
  let ny = (point.y - ZONE.top) / (ZONE.bottom - ZONE.top);
  if (clampToEdges) { nx = clamp(nx, 0, 1); ny = clamp(ny, 0, 1); }
  return { x: nx * window.innerWidth, y: ny * window.innerHeight };
}

// Tiempo que la pinza debe mantenerse para contar (filtra pinzas "falsas" que aparecen al mover rápido la mano)
export const PINCH_CONFIRM_MS = 90;
export const RELEASE_CONFIRM_MS = 130;

/**
 * Filtro "One Euro" (Casiez, 2012): el estándar para suavizar cursores de manos y lápices.
 * Con la mano quieta filtra mucho (adiós temblor); al moverla rápido filtra poco (sin retraso).
 */
class OneEuroFilter {
  constructor(minCutoff = 0.9, beta = 0.006, derivativeCutoff = 1) {
    Object.assign(this, { minCutoff, beta, derivativeCutoff });
    this.value = null;
    this.speed = 0;
    this.time = null;
  }

  static alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  filter(value, now) {
    if (this.value === null) {
      this.value = value;
      this.time = now;
      return value;
    }
    const dt = Math.max((now - this.time) / 1000, 1 / 120);
    this.time = now;
    const rawSpeed = (value - this.value) / dt;
    this.speed += OneEuroFilter.alpha(this.derivativeCutoff, dt) * (rawSpeed - this.speed);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.speed);
    this.value += OneEuroFilter.alpha(cutoff, dt) * (value - this.value);
    return this.value;
  }
}

/** Punto 2D filtrado con One Euro en cada eje. */
class PointFilter {
  constructor() {
    this.x = new OneEuroFilter();
    this.y = new OneEuroFilter();
  }

  filter(point, now) {
    return { x: this.x.filter(point.x, now), y: this.y.filter(point.y, now) };
  }

  /** Velocidad aproximada en píxeles por segundo. */
  get speed() {
    return Math.hypot(this.x.speed, this.y.speed);
  }
}

/** Estado de una mano a lo largo del tiempo: pinza confirmada, cursor y palma filtrados, velocidad. */
export class HandState {
  constructor() {
    this.pinching = false;
    this.pinchCandidateSince = null;
    this.cursor = null;     // punto entre pulgar e índice, en píxeles de pantalla
    this.palmPoint = null;  // centro de la palma, en píxeles (para deslizar y girar el tablero)
    this.palm = null;       // tamaño suavizado de la palma (crece si la mano se acerca a la cámara)
    this.speed = 0;         // velocidad del cursor en píxeles por segundo
    this.pose = 'other';
    this.fist = false;
    this.history = [];      // últimas posiciones de la palma, para detectar deslizamientos
    this.cursorFilter = new PointFilter();
    this.palmFilter = new PointFilter();
  }

  update(analysis, now) {
    const was = this.pinching;
    this.pose = analysis.pose;
    this.fist = analysis.fist;

    // La pinza solo cambia si el nuevo estado se mantiene un instante (confirmación).
    const looksPinched = this.pinching
      ? analysis.pinchRatio < PINCH_OFF && !analysis.fist
      : analysis.pinchRatio < PINCH_ON && analysis.pose !== 'fist' && analysis.pose !== 'two';
    if (looksPinched === this.pinching) {
      this.pinchCandidateSince = null;
    } else {
      this.pinchCandidateSince ??= now;
      const wait = looksPinched ? PINCH_CONFIRM_MS : RELEASE_CONFIRM_MS;
      if (now - this.pinchCandidateSince >= wait) {
        this.pinching = looksPinched;
        this.pinchCandidateSince = null;
      }
    }

    this.cursor = this.cursorFilter.filter(toScreen(analysis.point), now);
    this.speed = this.cursorFilter.speed;
    this.palmPoint = this.palmFilter.filter(toScreen(analysis.palmCenter, false), now);
    this.palm = this.palm ? this.palm + (analysis.palm - this.palm) * 0.25 : analysis.palm;

    this.history.push({ x: this.palmPoint.x, t: now });
    while (this.history.length && now - this.history[0].t > 350) this.history.shift();

    return { pinchStarted: !was && this.pinching, pinchEnded: was && !this.pinching };
  }

  /** Deslizamiento horizontal rápido en los últimos 350 ms: +1 derecha, -1 izquierda, 0 nada. */
  swipe(minPixels, now) {
    if (this.history.length < 3 || now - (this.lastSwipe ?? 0) < 500) return 0; // pausa: un gesto = un paso
    const dx = this.history[this.history.length - 1].x - this.history[0].x;
    if (Math.abs(dx) < minPixels) return 0;
    this.history.length = 0;
    this.lastSwipe = now;
    return Math.sign(dx);
  }
}
