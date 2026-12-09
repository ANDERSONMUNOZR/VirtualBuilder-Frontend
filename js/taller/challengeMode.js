// Modo reto: el tablero muestra el molde transparente de un objeto y una bandeja con sus piezas.
// Al soltar una pieza cerca de su hueco (en pantalla), encaja sola y queda fija.
// Así armar con las manos es fácil: no hace falta precisión, solo acercar la pieza.

import * as THREE from 'three';
import { SHAPES, normalizeShape, paramsOf, fmt, volumeOf } from './shapes.js';

const SNAP_WORLD = 1.2;      // la pieza encaja si en el espacio 3D está a menos de esto de su hueco…
const SNAP_SCREEN_PX = 90;   // …o, solo con gestos, si en pantalla se ve a menos de esto (la mano no maneja bien la profundidad)
const toRadians = (degrees) => (degrees * Math.PI) / 180;

/** Mitad de la altura que ocupa una pieza según su giro (para apoyarla en la bandeja). */
function halfHeight(shape) {
  if (shape.rotation.x % 180 === 90) return shape.size.z / 2;
  if (shape.rotation.z % 180 === 90) return shape.size.x / 2;
  return shape.size.y / 2;
}

const sameSize = (a, b) => ['x', 'y', 'z'].every((k) => Math.abs(a.size[k] - b.size[k]) < 0.05);

export class ChallengeMode extends EventTarget {
  constructor({ stage, workshop, history, editor, toast, hud }) {
    super();
    Object.assign(this, { stage, workshop, history, editor, toast, hud });
    this.challenge = null;
    this.slots = [];
    this.trayPositions = new Map();
    this.ghosts = new THREE.Group();
    stage.scene.add(this.ghosts);

    // Al soltar una pieza (el historial guarda un paso) se revisa si encaja.
    history.addEventListener('change', () => this.checkSnaps());
    // Mientras se mueve una pieza, su hueco se ilumina cuando está cerca.
    workshop.addEventListener('change', () => this.updateHighlights());
  }

  get active() {
    return Boolean(this.challenge);
  }

  get filled() {
    return this.slots.filter((s) => s.filledBy).length;
  }

  get complete() {
    return this.active && this.filled === this.slots.length;
  }

  start(challenge) {
    this.exit();
    this.challenge = challenge;
    this.editor.faceSnapSuspended = true; // en el reto el molde decide dónde va cada pieza
    this.editor.setPlacing(null);
    // En el reto no se crean figuras nuevas: con la mano se abría el menú de figuras sin querer.
    document.body.classList.add('vb-challenge-on');
    this.slots = challenge.pieces().map((piece, index) => ({ index, shape: normalizeShape({ ...piece, id: `slot${index}` }), filledBy: null }));

    // Tablero limpio (sin historial: el reto empieza de cero)
    this.workshop.apply(this.workshop.all().map((s) => ({ id: s.id, shape: null })), { source: 'challenge', recordable: false });
    this.buildGhosts();
    this.fillTray();
    this.history.reset();
    // Encuadre: que se vean a la vez el molde (al centro) y la bandeja (al frente)
    // (los objetos altos, como el cohete, necesitan la cámara un poco más arriba y atrás)
    const top = Math.max(...this.slots.map((s) => s.shape.position.y + s.shape.size.y / 2));
    const { camera, controls } = this.stage;
    camera.position.set(0, 12 + top * 0.5, 21 + top * 0.4);
    controls.target.set(0, top * 0.35, 2.4);
    controls.update();
    this.editor.select(null);
    this.render();
    this.toast?.(`Reto: arma el ${challenge.name.toLowerCase()}. Lleva cada pieza a su hueco transparente.`);
  }

  exit() {
    if (!this.challenge) return;
    // Las piezas quedan en el tablero, pero ya se pueden mover libremente.
    const unlock = this.workshop.all().filter((s) => s.locked).map((s) => ({ id: s.id, shape: { ...s, locked: false } }));
    if (unlock.length) this.workshop.apply(unlock, { source: 'challenge', recordable: false });
    this.ghosts.clear();
    this.challenge = null;
    this.slots = [];
    this.editor.faceSnapSuspended = false;
    document.body.classList.remove('vb-challenge-on');
    this.render();
    this.dispatchEvent(new Event('exit'));
  }

  /** Molde: cada hueco es la figura en blanco translúcido con sus aristas. */
  buildGhosts() {
    this.ghosts.clear();
    for (const slot of this.slots) {
      const { shape } = slot;
      const geometry = SHAPES[shape.type].geometry();
      const fill = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.07, depthWrite: false,
      }));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 30), new THREE.LineBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.45,
      }));
      fill.add(edges);
      fill.position.set(shape.position.x, shape.position.y, shape.position.z);
      fill.scale.set(shape.size.x, shape.size.y, shape.size.z);
      fill.rotation.set(toRadians(shape.rotation.x), toRadians(shape.rotation.y), toRadians(shape.rotation.z));
      fill.userData = { slot, edges };
      this.ghosts.add(fill);
      slot.ghost = fill;
    }
  }

  /** Bandeja: las piezas aparecen desordenadas al frente de la plataforma, ya con su tamaño y giro correctos. */
  fillTray() {
    const pieces = this.slots.map((s) => s.shape).sort(() => Math.random() - 0.5);
    const changes = [];
    let x = -9;
    let z = 5.2;
    for (const piece of pieces) {
      const footprint = Math.max(piece.size.x, piece.rotation.x % 180 === 90 ? piece.size.y : piece.size.z, 1);
      if (x + footprint > 9.5) { x = -9; z += 2.5; }
      changes.push({
        id: this.workshop.createId(),
        shape: { ...piece, id: undefined, position: { x: x + footprint / 2, y: halfHeight(piece), z }, locked: false },
      });
      x += footprint + 0.7;
    }
    const diff = this.workshop.apply(changes, { source: 'challenge', recordable: false });
    this.trayPositions = new Map(diff.map((d) => [d.id, d.after.position]));
  }

  /**
   * Hueco libre compatible más cercano a una pieza, o null si ninguno está lo bastante cerca.
   * Con el mouse cuenta la distancia real en 3D: hay que llevar la pieza a su lugar (también subirla o bajarla).
   * Con gestos (this.screenSnap = true) también vale que se vea cerca en pantalla.
   */
  nearestSlot(shape) {
    const camera = this.stage.camera;
    const rect = this.stage.renderer.domElement.getBoundingClientRect();
    const toScreen = (p) => {
      const v = new THREE.Vector3(p.x, p.y, p.z).project(camera);
      return { x: ((v.x + 1) / 2) * rect.width, y: ((1 - v.y) / 2) * rect.height };
    };
    const piece = toScreen(shape.position);
    let best = null;
    let bestScore = Infinity;
    for (const slot of this.slots) {
      if (slot.filledBy || slot.shape.type !== shape.type || !sameSize(slot.shape, shape)) continue;
      const target = toScreen(slot.shape.position);
      const screen = Math.hypot(piece.x - target.x, piece.y - target.y);
      const p = shape.position;
      const s = slot.shape.position;
      const world = Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z);
      const byScreen = this.screenSnap && screen <= SNAP_SCREEN_PX;
      if (!byScreen && world > SNAP_WORLD) continue;
      const score = this.screenSnap ? Math.min(screen / SNAP_SCREEN_PX, world / SNAP_WORLD) : world / SNAP_WORLD;
      if (score < bestScore) { best = slot; bestScore = score; }
    }
    return best;
  }

  checkSnaps() {
    if (!this.active || this.snapping) return;
    this.snapping = true;
    for (const shape of this.workshop.all()) {
      if (shape.locked) continue;
      // Solo cuentan las piezas que el usuario movió (las de la bandeja no encajan "solas").
      const tray = this.trayPositions.get(shape.id);
      if (tray && Math.hypot(shape.position.x - tray.x, shape.position.y - tray.y, shape.position.z - tray.z) < 0.3) continue;
      const slot = this.nearestSlot(shape);
      if (!slot) continue;
      // ¡Encaja! Toma la posición exacta del hueco y queda fija.
      this.workshop.apply([{ id: shape.id, shape: { ...slot.shape, id: shape.id, color: shape.color, locked: true } }],
        { source: 'challenge', recordable: false });
      slot.filledBy = shape.id;
      slot.ghost.visible = false;
      const def = SHAPES[shape.type];
      this.toast?.(`¡${def.name} encajado! ${def.formula(paramsOf(shape))} = ${fmt(volumeOf(shape))} u³`);
      this.editor.select(null);
    }
    this.history.reset(); // una pieza encajada no se puede "deshacer" y salir del molde
    this.snapping = false;
    this.render();
    if (this.complete && !this.celebrated) {
      this.celebrated = true;
      this.toast?.(`¡Completaste el ${this.challenge.name.toLowerCase()}! Ahora puedes activar el modo juego.`);
      this.dispatchEvent(new Event('complete'));
    }
  }

  /** El hueco al que se acerca la pieza seleccionada brilla más. */
  updateHighlights() {
    if (!this.active) return;
    const moving = this.editor.selected;
    const near = moving && !moving.locked ? this.nearestSlot(moving) : null;
    for (const slot of this.slots) {
      if (!slot.ghost) continue; // el molde todavía se está construyendo
      const lit = slot === near;
      slot.ghost.material.opacity = lit ? 0.25 : 0.07;
      slot.ghost.userData.edges.material.opacity = lit ? 1 : 0.45;
    }
  }

  render() {
    const { hud } = this;
    hud.root.hidden = !this.active;
    if (!this.active) return;
    if (!this.complete) this.celebrated = false;
    hud.title.textContent = this.challenge.name;
    hud.count.textContent = `${this.filled}/${this.slots.length} piezas`;
    hud.bar.style.width = `${(this.filled / this.slots.length) * 100}%`;
    hud.play.hidden = !this.complete;
  }
}
