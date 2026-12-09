// Gestos en el Taller de figuras:
//   ✌️ Dos dedos deslizando        -> cambiar de figura en el carrusel
//   🤏 Pinza en el tablero (eligiendo) -> colocar la figura elegida ahí y quedarse agarrándola
//   🤏 Pinza sobre una figura      -> agarrarla y moverla en cualquier dirección:
//                                     arriba/abajo/lados con la mano, adelante/atrás acercando o alejando la mano
//   🗑️ Soltarla sobre la papelera  -> borrarla
//   🤏 Pinza sobre un botón        -> presionarlo
//   🤏 Pinza en el vacío           -> soltar la selección
//   ✊ Puño y mover la mano         -> girar el tablero (la cámara)
//   🤏🤏 Pinza con las dos manos    -> estirar o achicar la figura seleccionada
//
// Usa las mismas acciones que el mouse (editor, workshop, history): solo cambia de dónde vienen las órdenes.

import * as THREE from 'three';
import { HandState, analyzeHand } from '../gestures/gestures.js';
import { DwellClicker } from '../gestures/dwell.js';
import { screenDeltaToFloor } from './mouseController.js';

const HAND_PIXELS_PER_UNIT = 70; // con la mano: píxeles de cursor por cada unidad que avanza la figura

const CLICKABLE = 'button:not(:disabled), a[href], [role="radio"]';
const DWELL_MS = 700;         // tiempo con la mano quieta sobre una figura del menú para sacarla
const DWELL_OPEN_MS = 500;    // mano quieta sobre el botón "Figuras" para abrir el menú
const MENU_AUTOCLOSE_MS = 1500; // el menú abierto se cierra si la mano se aleja este tiempo
const DWELL_GRACE_MS = 300;   // si el cursor sale del botón menos que esto (temblor), no se reinicia
const DWELL_MARGIN = 10;      // píxeles extra alrededor de cada botón del menú
const DWELL_MAX_SPEED = 450;  // px/s: si la mano pasa más rápido sobre el menú, no empieza a contar
const GRAB_MAX_SPEED = 1400;  // px/s: una pinza hecha a esta velocidad se considera accidental
const MOVE_GAIN = 0.6;        // la figura recorre el 60 % de lo que se mueve la mano: más lento y preciso
const MOVE_SMOOTH = 0.3;      // suavizado del movimiento de la figura (más bajo = más suave y lento)
const DEPTH_DEADZONE = 0.12;  // cambios de tamaño de la mano menores al 12 % se ignoran (temblor)
const DEPTH_GAIN = 6;         // unidades que avanza la figura por cada 100 % que cambia el tamaño de la mano
const BOARD_SPEED = { azimuth: 0.007, polar: 0.005 };
const POSE_NAMES = { open: 'Mano abierta', two: 'Dos dedos', fist: 'Puño', other: 'Mano' };

export class WorkshopGestures extends EventTarget {
  constructor({ stage, workshop, history, editor, mouse, overlay, carousel, trash, toast }) {
    super();
    Object.assign(this, { stage, workshop, history, editor, mouse, overlay, carousel, trash, toast });
    this.canvas = stage.renderer.domElement;
    this.hands = new Map(); // etiqueta de la mano -> HandState
    this.grab = null;       // figura agarrada con una mano
    this.stretch = null;    // figura que se estira con dos manos
    this.board = null;      // tablero agarrado con el puño
    this.waitRelease = false;
    this.hoverElement = null;
    this.status = { hands: 0, gesture: 'Sin manos', debug: '' };
    this.fps = 30;
    this.buttonDwell = new DwellClicker(800); // botones grandes (data-hand-dwell): "Modo juego", "Salir del reto"…
    this.guide = this.createDepthGuide();
  }

  /** Línea vertical y anillo en el suelo: ayudan a ver la profundidad de la figura agarrada. */
  createDepthGuide() {
    const group = new THREE.Group();
    const lineGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const line = new THREE.Line(lineGeometry, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.45, 40),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    group.add(line, ring);
    group.visible = false;
    this.stage.scene.add(group);
    return { group, line, ring };
  }

  updateDepthGuide(position) {
    const { group, line, ring } = this.guide;
    group.visible = Boolean(position);
    if (!position) return;
    const points = line.geometry.attributes.position;
    points.setXYZ(0, position.x, position.y, position.z);
    points.setXYZ(1, position.x, 0.01, position.z);
    points.needsUpdate = true;
    ring.position.set(position.x, 0.01, position.z);
  }

  /** Recibe cada resultado de MediaPipe. */
  handleFrame({ hands, width, height }) {
    const now = performance.now();
    // Detecciones por segundo (se muestra en el panel de la cámara para saber si la PC va lenta)
    if (this.lastFrameTime) this.fps += ((1000 / Math.max(now - this.lastFrameTime, 1)) - this.fps) * 0.1;
    this.lastFrameTime = now;
    const aspect = width / height;
    const seen = new Set();

    const tracked = hands.map((hand) => {
      seen.add(hand.label);
      if (!this.hands.has(hand.label)) this.hands.set(hand.label, new HandState());
      const state = this.hands.get(hand.label);
      const analysis = analyzeHand(hand.landmarks, aspect);
      const events = state.update(analysis, now);
      return { key: hand.label, landmarks: hand.landmarks, state, analysis, ...events };
    });

    // Una mano que desaparece de la cámara suelta lo que tenía agarrado.
    for (const key of [...this.hands.keys()]) {
      if (!seen.has(key)) {
        if (this.grab?.key === key) this.endGrab();
        if (this.board?.key === key) this.board = null;
        this.hands.delete(key);
      }
    }

    const extras = this.process(tracked, now);
    this.carousel.tick(now);
    this.overlay.draw(tracked, extras);
    this.dispatchEvent(new CustomEvent('status', { detail: this.status }));
  }

  process(tracked, now) {
    const extras = { hovering: false, stretchLine: null, dwellProgress: 0 };
    const pinching = tracked.filter((t) => t.state.pinching);
    const first = tracked[0];
    this.status = {
      hands: tracked.length,
      gesture: first ? POSE_NAMES[first.state.pose] : 'Sin manos',
      debug: first
        ? `${Math.round(this.fps)} fps · pinza ${first.analysis.pinchRatio.toFixed(2)} · vel ${Math.round(first.state.speed)} · ${first.state.pose}`
        : `${Math.round(this.fps)} fps`,
    };

    // --- Dos manos en pinza: estirar ---
    if (pinching.length === 2 && (this.stretch || this.editor.selectedId)) {
      const [a, b] = pinching.map((t) => t.state.cursor);
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (!this.stretch) {
        this.endGrab();
        this.stretch = { id: this.editor.selectedId, before: this.editor.selected, startDistance: Math.max(distance, 1) };
      }
      const factor = distance / this.stretch.startDistance;
      this.workshop.apply([{ id: this.stretch.id, shape: this.editor.shapeScaled(this.stretch.before, factor) }],
        { source: 'gesture', recordable: false });
      extras.stretchLine = [a, b];
      this.status.gesture = `Estirando ×${factor.toFixed(2)}`;
      return extras;
    }
    if (this.stretch) {
      this.history.record([{ id: this.stretch.id, before: this.stretch.before, after: this.workshop.get(this.stretch.id) }]);
      this.stretch = null;
      this.waitRelease = true; // no agarrar nada hasta que se suelten las dos pinzas
    }
    if (this.waitRelease) {
      if (pinching.length === 0) this.waitRelease = false;
      else return extras;
    }

    // --- Una mano: la que tiene algo agarrado, o la que hace pinza, o la primera ---
    const primary = (this.grab && tracked.find((t) => t.key === this.grab.key))
      ?? (this.board && tracked.find((t) => t.key === this.board.key))
      ?? pinching[0] ?? tracked[0];
    if (!primary) {
      this.endGrab();
      this.board = null;
      this.setHover(null);
      return extras;
    }

    // ✊ Puño: girar el tablero
    if (!this.grab && primary.state.fist) {
      this.setHover(null);
      this.rotateBoard(primary);
      this.status.gesture = 'Puño · girando el tablero';
      return extras;
    }
    this.board = null;

    // ✌️ Dos dedos: deslizar para elegir figura (no en los retos: ahí solo se mueven las piezas de la bandeja)
    if (!this.grab && primary.state.pose === 'two' && !this.creationBlocked) {
      this.setHover(null);
      const direction = primary.state.swipe(window.innerWidth * 0.08, now);
      if (direction) this.carousel.step(direction, now);
      this.status.gesture = `Dos dedos · ${this.carousel.isChoosing(now) ? 'eligiendo figura' : 'desliza para elegir'}`;
      return extras;
    }

    // 🤏 Pinza
    const { x, y } = primary.state.cursor;
    const element = document.elementFromPoint(x, y);
    const onCanvas = element === this.canvas;
    const hit = onCanvas && !this.grab ? this.pickNear(x, y) : null;
    extras.hovering = Boolean(hit);
    // La mano ya no presiona botones de la barra (se presionaban sin querer al pasar). Solo el menú de figuras.
    this.setHover(null);
    const movingFast = primary.state.speed > DWELL_MAX_SPEED;

    // Menú de figuras (esquina superior izquierda). Todo con la mano quieta, sin pinza:
    //   sobre "Figuras" 0,5 s -> se abre · sobre una figura 0,7 s -> se agrega y el menú se cierra.
    // Es tolerante: los botones "atrapan" el cursor con un margen extra y perdonan salidas cortas por el temblor.
    const target = this.grab ? null : this.menuTargetAt(x, y);
    const carouselIndex = target?.kind === 'item' ? target.index : -1;
    if (target && !primary.state.pinching) {
      const key = target.kind === 'item' ? `item${target.index}` : 'toggle';
      if (this.dwell?.key !== key) this.dwell = { key, since: now, used: false };
      this.dwell.lastInside = now;
      if (movingFast) this.dwell.since = now; // pasar de largo por el menú no cuenta: hay que detenerse
      this.setHover(target.kind === 'item' ? this.carousel.items[target.index] : this.carousel.toggle);
      const needed = target.kind === 'item' ? DWELL_MS : DWELL_OPEN_MS;
      extras.dwellProgress = this.dwell.used ? 0 : Math.min(1, (now - this.dwell.since) / needed);
      if (extras.dwellProgress >= 1) {
        this.dwell.used = true; // para repetir, hay que sacar la mano del botón y volver
        if (target.kind === 'toggle') {
          if (!this.carousel.isOpen) this.carousel.open();
        } else {
          this.carousel.add(target.index);
          this.toast?.('Figura agregada. Haz pinza sobre ella para moverla.');
        }
      }
      this.status.gesture = target.kind === 'item' ? 'Eligiendo figura' : 'Abriendo menú';
    } else if (this.dwell && now - this.dwell.lastInside > DWELL_GRACE_MS) {
      this.dwell = null;
    }

    // Botones grandes marcados con data-hand-dwell: se presionan con la mano quieta encima.
    if (!target && !this.grab && !primary.state.pinching) {
      extras.dwellProgress = this.buttonDwell.update(x, y, primary.state.speed, now);
      if (extras.dwellProgress > 0) this.status.gesture = 'Presionando botón';
    } else {
      this.buttonDwell.reset();
    }

    // El menú abierto se cierra solo si la mano se aleja un rato.
    if (this.carousel.isOpen) {
      if (this.isInsideMenu(x, y)) this.menuLastInside = now;
      else if (now - (this.menuLastInside ?? now) > MENU_AUTOCLOSE_MS) this.carousel.close();
    } else {
      this.menuLastInside = now;
    }

    if (primary.pinchStarted && primary.state.speed > GRAB_MAX_SPEED) {
      // Pinza hecha mientras la mano iba rápido: casi siempre es sin querer. Se ignora hasta soltarla.
      this.ignoredPinch = primary.key;
    } else if (primary.pinchStarted) {
      if (hit) this.startGrab(hit.id, primary);
      else if (carouselIndex >= 0) {
        this.carousel.select(carouselIndex);
        this.carousel.close();
        this.placeFromCarousel(primary);
      }
      else if (onCanvas && this.carousel.isChoosing(now) && !this.creationBlocked) this.placeFromCarousel(primary);
      else if (onCanvas) this.editor.select(null);
    } else if (primary.state.pinching && this.grab?.key === primary.key) {
      this.moveGrab(primary);
    }

    if (this.grab) {
      const overTrash = this.isOverTrash(x, y);
      this.trash.classList.toggle('is-hot', overTrash);
      this.status.gesture = overTrash ? 'Suelta para borrar' : 'Pinza · moviendo';
      if (primary.pinchEnded) this.endGrab(overTrash);
    } else if (primary.state.pinching) {
      this.status.gesture = this.ignoredPinch === primary.key ? 'Pinza ignorada (mano rápida)' : 'Pinza';
    }
    if (primary.pinchEnded && this.ignoredPinch === primary.key) this.ignoredPinch = null;
    return extras;
  }

  /** Qué parte del menú está bajo el cursor (con margen extra): { kind: 'toggle' } o { kind: 'item', index }. */
  menuTargetAt(x, y) {
    if (this.carousel.element.hidden || this.creationBlocked) return null;
    const inside = (element) => {
      const r = element.getBoundingClientRect();
      return r.width > 0 && x >= r.left - DWELL_MARGIN && x <= r.right + DWELL_MARGIN
        && y >= r.top - DWELL_MARGIN && y <= r.bottom + DWELL_MARGIN;
    };
    if (inside(this.carousel.toggle)) return { kind: 'toggle' };
    const index = this.carousel.items.findIndex(inside);
    return index >= 0 ? { kind: 'item', index } : null;
  }

  /** En los retos no se crean figuras con la mano (el menú se ocultó con CSS). */
  get creationBlocked() {
    return document.body.classList.contains('vb-challenge-on');
  }

  /** ¿El cursor está sobre el menú (con un margen generoso)? */
  isInsideMenu(x, y) {
    const r = this.carousel.element.getBoundingClientRect();
    return x >= r.left - 30 && x <= r.right + 30 && y >= r.top - 30 && y <= r.bottom + 30;
  }

  /**
   * Figura bajo el cursor. Si el rayo no toca ninguna, se toma la más cercana en pantalla (hasta 70 px):
   * con la mano es difícil apuntar exacto, este "imán" lo hace mucho más fácil.
   */
  pickNear(x, y) {
    const direct = this.mouse.pick({ clientX: x, clientY: y });
    if (direct && !this.workshop.get(direct.id)?.locked) return direct; // las piezas encajadas de un reto no se mueven
    const rect = this.canvas.getBoundingClientRect();
    let best = null;
    let bestDistance = 70;
    for (const shape of this.workshop.all()) {
      if (shape.locked) continue;
      const p = new THREE.Vector3(shape.position.x, shape.position.y, shape.position.z).project(this.stage.camera);
      const sx = rect.left + ((p.x + 1) / 2) * rect.width;
      const sy = rect.top + ((1 - p.y) / 2) * rect.height;
      const distance = Math.hypot(sx - x, sy - y);
      if (distance < bestDistance) { best = { id: shape.id }; bestDistance = distance; }
    }
    return best;
  }

  /** Coloca la figura elegida en el carrusel donde apunta la mano, y la deja agarrada. */
  placeFromCarousel(hand) {
    const id = this.editor.addShape(this.carousel.type);
    const shape = this.workshop.get(id);
    // Punto del suelo bajo el cursor (a la altura del centro de la figura, para que quede apoyada).
    // Si la mano está sobre el carrusel (fuera del tablero), la figura aparece en un lugar libre y luego la sigue.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -shape.size.y / 2);
    const overBoard = document.elementFromPoint(hand.state.cursor.x, hand.state.cursor.y) === this.canvas;
    const point = overBoard
      ? this.mouse.pointOnPlane({ clientX: hand.state.cursor.x, clientY: hand.state.cursor.y }, plane)
      : null;
    if (point) {
      this.workshop.update(id, { position: this.editor.constrain({ x: point.x, y: shape.size.y / 2, z: point.z }) },
        { source: 'gesture', recordable: false });
      // El historial ya guardó "agregar"; actualizamos ese paso con la posición final para que deshacer sea exacto.
      const last = this.history.undoStack[this.history.undoStack.length - 1];
      if (last?.length === 1 && last[0].id === id) last[0].after = this.workshop.get(id);
    }
    this.carousel.close();
    this.toast?.('Figura colocada: mueve la mano para ubicarla y suelta la pinza.');
    this.startGrab(id, hand);
  }

  startGrab(id, hand) {
    this.editor.select(id);
    const shape = this.workshop.get(id);
    const center = new THREE.Vector3(shape.position.x, shape.position.y, shape.position.z);
    // Plano perpendicular a la mirada de la cámara: la figura se mueve tal como se mueve la mano en la pantalla.
    // Si giras el tablero para verlo desde arriba, el mismo gesto la mueve sobre el suelo.
    const viewDirection = this.stage.camera.getWorldDirection(new THREE.Vector3());
    // Con "Pegar a caras" la figura se desliza sobre el suelo (como con el mouse): mano arriba/abajo = atrás/adelante;
    // y si el cursor apunta a la cara de otra figura, se pega a esa cara (como en Minecraft).
    const stackMode = this.editor.faceSnapping;
    const plane = stackMode
      ? new THREE.Plane(new THREE.Vector3(0, 1, 0), -center.y)
      : new THREE.Plane().setFromNormalAndCoplanarPoint(viewDirection, center);
    const start = this.mouse.pointOnPlane({ clientX: hand.state.cursor.x, clientY: hand.state.cursor.y }, plane) ?? center.clone();
    this.grab = {
      id, key: hand.key, before: shape, plane, moved: false, stackMode,
      cursor0: { ...hand.state.cursor }, // con "Apilar": se mueve según cuánto se desplaza la mano desde aquí
      offset: center.clone().sub(start),
      // Adelante/atrás se mueve paralelo al suelo (si no, al acercarla también subiría).
      towardCamera: viewDirection.clone().negate().setY(0).normalize(),
      palm0: hand.state.palm,
    };
    this.trash.classList.add('is-active');
    this.updateDepthGuide(shape.position);
  }

  moveGrab(hand) {
    const { x, y } = hand.state.cursor;
    // Pegar a caras: si el cursor de la mano apunta a otra figura, la agarrada se pega a esa cara.
    if (this.grab.stackMode) {
      const face = this.mouse.pickFace({ clientX: x, clientY: y }, this.grab.id);
      if (face?.targetId) {
        const next = this.editor.placementFor(this.grab.before, face);
        this.grab.smooth = { ...next };
        this.updateDepthGuide(next);
        const current = this.workshop.get(this.grab.id)?.position;
        if (current && (current.x !== next.x || current.y !== next.y || current.z !== next.z)) {
          this.workshop.update(this.grab.id, { position: next }, { source: 'gesture', recordable: false });
          this.grab.moved = true;
        }
        return;
      }
    }
    let target;
    if (this.grab.stackMode) {
      // Velocidad constante sobre el tablero (igual que el mouse): sin "acelerones" hacia el fondo por la perspectiva.
      const move = screenDeltaToFloor(this.stage.camera, x - this.grab.cursor0.x, y - this.grab.cursor0.y, HAND_PIXELS_PER_UNIT);
      const p = this.grab.before.position;
      target = new THREE.Vector3(p.x + move.x / MOVE_GAIN, p.y, p.z + move.z / MOVE_GAIN); // MOVE_GAIN se aplica abajo
    } else {
      const point = this.mouse.pointOnPlane({ clientX: x, clientY: y }, this.grab.plane);
      if (!point) return;
      target = point.add(this.grab.offset);
    }

    // Profundidad (solo sin "Apilar"): si la mano se ve más grande es porque se acercó a la cámara -> viene hacia ti.
    if (!this.grab.stackMode) {
      const change = hand.state.palm / this.grab.palm0 - 1;
      const depth = Math.sign(change) * Math.max(0, Math.abs(change) - DEPTH_DEADZONE) * DEPTH_GAIN;
      target.addScaledVector(this.grab.towardCamera, depth);
    }

    // Más lento: la figura recorre solo una parte del movimiento de la mano, y además se suaviza.
    const start = this.grab.before.position;
    const goal = {
      x: start.x + (target.x - start.x) * MOVE_GAIN,
      y: start.y + (target.y - start.y) * MOVE_GAIN,
      z: start.z + (target.z - start.z) * MOVE_GAIN,
    };
    const s = this.grab.smooth ?? { ...start };
    this.grab.smooth = {
      x: s.x + (goal.x - s.x) * MOVE_SMOOTH,
      y: s.y + (goal.y - s.y) * MOVE_SMOOTH,
      z: s.z + (goal.z - s.z) * MOVE_SMOOTH,
    };
    const half = this.editor.halfExtents(this.grab.before);
    let next = this.editor.constrain(this.grab.smooth, half);
    if (this.grab.stackMode) next = { ...next, y: half.y }; // sobre el suelo, apoyada en el suelo
    this.updateDepthGuide(next);
    const current = this.workshop.get(this.grab.id)?.position;
    if (!current || (current.x === next.x && current.y === next.y && current.z === next.z)) return;
    this.workshop.update(this.grab.id, { position: next }, { source: 'gesture', recordable: false });
    this.grab.moved = true;
  }

  endGrab(deleteIt = false) {
    if (!this.grab) return;
    const { id, before, moved } = this.grab;
    if (deleteIt) {
      // Se borra con un solo paso de historial que recuerda la posición original (Ctrl+Z la devuelve a su lugar).
      this.workshop.apply([{ id, shape: null }], { source: 'gesture', recordable: false });
      this.history.record([{ id, before, after: null }]);
      this.toast?.('Figura borrada. Ctrl+Z para recuperarla.');
    } else if (moved) {
      this.history.record([{ id, before, after: this.workshop.get(id) }]);
    }
    this.grab = null;
    this.trash.classList.remove('is-active', 'is-hot');
    this.updateDepthGuide(null);
  }

  isOverTrash(x, y) {
    if (this.trash.hidden) return false;
    const r = this.trash.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  /** Girar el tablero: mover el puño a los lados gira alrededor; arriba/abajo cambia la inclinación. */
  rotateBoard(hand) {
    const point = hand.state.palmPoint;
    if (!this.board || this.board.key !== hand.key) {
      this.board = { key: hand.key, last: { ...point } };
      return;
    }
    const dx = point.x - this.board.last.x;
    const dy = point.y - this.board.last.y;
    this.board.last = { ...point };

    const { camera, controls } = this.stage;
    const offset = camera.position.clone().sub(controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta -= dx * BOARD_SPEED.azimuth;
    spherical.phi = Math.min(controls.maxPolarAngle, Math.max(0.15, spherical.phi - dy * BOARD_SPEED.polar));
    offset.setFromSpherical(spherical);
    camera.position.copy(controls.target).add(offset);
    controls.update();
  }

  setHover(element) {
    if (element === this.hoverElement) return;
    this.hoverElement?.classList.remove('vb-hand-hover');
    this.hoverElement = element ?? null;
    this.hoverElement?.classList.add('vb-hand-hover');
  }

  /** Se apagó la cámara: soltar todo y limpiar el dibujo. */
  reset() {
    this.endGrab();
    if (this.stretch) this.handleFrame({ hands: [], width: 4, height: 3 });
    this.board = null;
    this.hands.clear();
    this.setHover(null);
    this.buttonDwell.reset();
    this.carousel.close();
    this.overlay.clear();
  }
}
