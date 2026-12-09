// Control con mouse del taller:
//   Con una figura elegida en la biblioteca ("en la mano"):
//     Apuntar a una cara o al suelo  -> el fantasma muestra dónde quedará (pegada a esa cara, como en Minecraft)
//     Clic                           -> la coloca ahí (puedes seguir colocando; Esc para terminar)
//   Sin figura en la mano:
//     Clic en una figura             -> seleccionarla
//     Arrastrar una figura           -> moverla; si apuntas a la cara de otra figura, se pega a esa cara
//     Shift + arrastrar              -> subirla o bajarla (se puede presionar Shift en cualquier momento del arrastre)
//     Rueda mientras arrastras       -> subirla o bajarla medio cuadro por "clic" de la rueda
//   Arrastrar en el vacío            -> girar la cámara (clic derecho: desplazar; rueda: zoom)
//   Clic en el vacío                 -> quitar la selección

import * as THREE from 'three';
import { PlacementGhost } from './ghost.js';

const CLICK_TOLERANCE_PX = 5;
const WHEEL_STEP = 0.5; // unidades que sube o baja la figura por cada "clic" de la rueda mientras se arrastra
// Velocidad del arrastre sobre el suelo: píxeles de mouse por cada unidad que avanza la figura.
// Es igual en todas las direcciones (si siguiera al puntero, por la perspectiva iría muy rápido hacia el fondo).
export const PIXELS_PER_UNIT = 55;
const FLOOR = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/**
 * Convierte un movimiento en pantalla (dx, dy en píxeles) en un movimiento sobre el suelo,
 * relativo a la cámara: a la derecha en pantalla = a la derecha del tablero; arriba = hacia el fondo.
 */
export function screenDeltaToFloor(camera, dx, dy, pixelsPerUnit = PIXELS_PER_UNIT) {
  const forward = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  return right.multiplyScalar(dx / pixelsPerUnit).addScaledVector(forward, -dy / pixelsPerUnit);
}

export class WorkshopMouse {
  constructor({ stage, renderer, workshop, history, editor }) {
    this.stage = stage;
    this.renderer = renderer;
    this.workshop = workshop;
    this.history = history;
    this.editor = editor;
    this.canvas = stage.renderer.domElement;
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.press = null;
    this.drag = null;
    this.enabled = true; // se desactiva durante el modo juego
    this.ghost = new PlacementGhost(stage.scene, renderer);

    // Fase de captura en el contenedor: nos enteramos ANTES que OrbitControls,
    // así podemos desactivar la cámara cuando el clic cae sobre una figura.
    this.canvas.parentElement.addEventListener('pointerdown', (e) => this.onDown(e), { capture: true });
    // La rueda, mientras se arrastra una figura, la sube o baja (si no, hace zoom como siempre).
    this.canvas.parentElement.addEventListener('wheel', (e) => this.onWheel(e), { capture: true, passive: false });
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    this.canvas.addEventListener('pointermove', (e) => this.onHover(e));
    this.canvas.addEventListener('pointerleave', () => this.ghost.hide());
    editor.addEventListener('statechange', () => { if (!editor.placingType) this.ghost.hide(); });
  }

  setRay(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.ndc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.stage.camera);
  }

  /** Figura bajo el puntero (o null). */
  pick(event) {
    this.setRay(event);
    this.renderer.group.updateMatrixWorld(); // por si una figura cambió y aún no se dibujó
    const [hit] = this.raycaster.intersectObjects(this.renderer.pickables, false);
    return hit ? { id: hit.object.userData.id, point: hit.point } : null;
  }

  /**
   * Raycasting como en Minecraft: qué cara apunta el puntero.
   * Devuelve { targetId, point, normal } (normal = hacia dónde mira la cara, en el mundo)
   * o, si no hay figura, el punto del suelo con targetId = null. excludeId: figura a ignorar (la que se arrastra).
   */
  pickFace(event, excludeId = null) {
    this.setRay(event);
    this.renderer.group.updateMatrixWorld();
    const meshes = this.renderer.pickables.filter((m) => m.userData.id !== excludeId);
    const [hit] = this.raycaster.intersectObjects(meshes, false);
    if (hit) {
      const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      return { targetId: hit.object.userData.id, point: hit.point, normal };
    }
    const point = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(FLOOR, point)) return null;
    return { targetId: null, point, normal: new THREE.Vector3(0, 1, 0) };
  }

  /** Punto donde el rayo del puntero cruza un plano. */
  pointOnPlane(event, plane) {
    this.setRay(event);
    const point = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, point) ? point : null;
  }

  /** Figura que se colocaría con un clic en este punto (o null si se apunta al cielo). */
  placementAt(event) {
    const hit = this.pickFace(event);
    if (!hit) return null;
    const shape = this.editor.template(this.editor.placingType);
    return { ...shape, position: this.editor.placementFor(shape, hit) };
  }

  onHover(event) {
    if (this.drag || !this.enabled) return;
    if (this.editor.placingType) {
      const preview = this.placementAt(event);
      if (preview) this.ghost.show(preview); else this.ghost.hide();
      this.canvas.style.cursor = 'copy';
      return;
    }
    const hit = this.pick(event);
    this.canvas.style.cursor = hit && !this.workshop.get(hit.id)?.locked ? 'grab' : '';
  }

  onDown(event) {
    this.press = { x: event.clientX, y: event.clientY, button: event.button, onShape: false };
    if (!this.enabled || event.target !== this.canvas || event.button !== 0) return;
    if (this.editor.placingType) return; // colocando: un clic coloca, arrastrar gira la cámara

    const hit = this.pick(event);
    if (!hit) return;
    const shape = this.workshop.get(hit.id);
    if (shape.locked) return; // pieza ya encajada en un reto: no se mueve (se puede girar la cámara)
    this.press.onShape = true;
    this.editor.select(hit.id);
    this.stage.controls.enabled = false;

    // Se guarda dónde empezó el arrastre: sobre el suelo, la figura se mueve según cuánto se desplaza el mouse.
    this.drag = {
      id: hit.id, before: shape, vertical: event.shiftKey, moved: false,
      startX: event.clientX, startY: event.clientY,
      base: shape.position, // posición desde la que se mide el movimiento (cambia al presionar o soltar Shift)
      manualHeight: false,  // true si el usuario ya eligió la altura con Shift
    };
    this.canvas.style.cursor = 'grabbing';
  }

  onMove(event) {
    if (!this.drag) return;
    this.drag.lastX = event.clientX;
    this.drag.lastY = event.clientY;
    const { before } = this.drag;
    const half = this.editor.halfExtents(before);
    let next;

    // Shift se puede presionar o soltar en medio del arrastre: se cambia de modo desde donde está la figura
    // (sin saltos): con Shift sube y baja; sin Shift se desliza por el suelo.
    if (event.shiftKey !== this.drag.vertical) {
      this.drag.vertical = event.shiftKey;
      this.drag.startX = event.clientX;
      this.drag.startY = event.clientY;
      this.drag.base = this.workshop.get(this.drag.id)?.position ?? this.drag.base;
      if (event.shiftKey) this.drag.manualHeight = true;
    }
    const start = this.drag.base;

    if (this.drag.vertical) {
      // Shift: mover el mouse arriba/abajo sube o baja la figura (sin física: se queda a la altura que dejes)
      const dy = event.clientY - this.drag.startY;
      next = this.editor.constrain({ x: start.x, y: start.y - dy / PIXELS_PER_UNIT, z: start.z }, half);
    } else {
      const face = this.editor.faceSnapping ? this.pickFace(event, before.id) : null;
      if (face?.targetId) {
        // Apunta a la cara de otra figura: se pega a esa cara, alineada (como un bloque de Minecraft)
        next = this.editor.placementFor(before, face);
      } else {
        // Sobre el suelo: se desliza a velocidad constante
        const move = screenDeltaToFloor(this.stage.camera, event.clientX - this.drag.startX, event.clientY - this.drag.startY);
        // Altura: la que eligió el usuario con Shift, o (con "Pegar") apoyada en el suelo.
        const y = this.editor.faceSnapping && !this.drag.manualHeight ? half.y : start.y;
        next = this.editor.constrain({ x: start.x + move.x, y, z: start.z + move.z }, half, false);
      }
    }

    const current = this.workshop.get(this.drag.id)?.position;
    if (!current || (current.x === next.x && current.y === next.y && current.z === next.z)) return;
    // Mientras se arrastra no se guarda en el historial (serían cientos de pasos).
    this.workshop.update(this.drag.id, { position: next }, { source: 'drag', recordable: false });
    this.drag.moved = true;
  }

  /** Rueda del mouse durante un arrastre: sube o baja la figura (sin soltarla). */
  onWheel(event) {
    if (!this.drag) return;
    event.preventDefault();
    event.stopPropagation(); // que la cámara no haga zoom
    const current = this.workshop.get(this.drag.id);
    if (!current) return;
    const half = this.editor.halfExtents(current);
    const up = event.deltaY < 0; // rueda hacia adelante = subir
    const next = this.editor.constrain({ ...current.position, y: current.position.y + (up ? WHEEL_STEP : -WHEEL_STEP) }, half, false);
    if (next.y === current.position.y) return;
    this.workshop.update(this.drag.id, { position: next }, { source: 'drag', recordable: false });
    this.drag.moved = true;
    // Desde ahora la altura es la que eligió el usuario; el arrastre sigue desde aquí sin saltos.
    this.drag.manualHeight = true;
    this.drag.base = next;
    this.drag.startX = this.drag.lastX ?? this.drag.startX;
    this.drag.startY = this.drag.lastY ?? this.drag.startY;
  }

  onUp(event) {
    if (this.drag) {
      if (this.drag.moved) {
        // Un solo paso de historial con la posición inicial y la final.
        this.history.record([{ id: this.drag.id, before: this.drag.before, after: this.workshop.get(this.drag.id) }]);
      }
      this.drag = null;
      this.stage.controls.enabled = true;
      this.canvas.style.cursor = '';
    } else if (this.enabled && this.press && !this.press.onShape && this.press.button === 0 && event.target === this.canvas) {
      const moved = Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y);
      if (moved <= CLICK_TOLERANCE_PX) {
        if (this.editor.placingType) {
          // Clic con una figura en la mano: colocarla donde muestra el fantasma
          const preview = this.placementAt(event);
          if (preview) this.editor.addShapeAt(preview.type, preview.position);
          this.onHover(event);
        } else {
          this.editor.select(null);
        }
      }
    }
    this.press = null;
  }
}
