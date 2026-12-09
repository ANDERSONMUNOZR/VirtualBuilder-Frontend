// Dibuja las figuras del taller. Escucha los cambios del modelo y solo actualiza lo que cambió.
// Cada figura usa una geometría de tamaño 1x1x1 que se escala con su tamaño real.

import * as THREE from 'three';
import { SHAPES } from './shapes.js';

const EDGE_IDLE = 0.16;
const toRadians = (degrees) => (degrees * Math.PI) / 180;

export class ShapeRenderer {
  constructor(scene, workshop) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.meshes = new Map(); // id -> Mesh
    this.geometries = new Map(); // tipo -> { geometry, edges }
    this.selectedId = null;

    for (const shape of workshop.all()) this.sync(shape.id, shape);
    workshop.addEventListener('change', (event) => {
      for (const { id, after } of event.detail.diff) this.sync(id, after);
    });
  }

  /** Mallas que se pueden apuntar con el mouse o la mano. */
  get pickables() {
    return [...this.meshes.values()];
  }

  geometryFor(type) {
    if (!this.geometries.has(type)) {
      const geometry = SHAPES[type].geometry();
      this.geometries.set(type, { geometry, edges: new THREE.EdgesGeometry(geometry, 30) });
    }
    return this.geometries.get(type);
  }

  sync(id, shape) {
    let mesh = this.meshes.get(id);
    if (!shape) {
      if (mesh) {
        this.group.remove(mesh);
        mesh.material.dispose();
        this.meshes.delete(id);
      }
      return;
    }

    if (!mesh) {
      const { geometry, edges } = this.geometryFor(shape.type);
      mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 }));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.id = id;
      // Aristas finas: le dan el aspecto "de plano técnico" a cada figura.
      const outline = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: EDGE_IDLE }),
      );
      mesh.add(outline);
      mesh.userData.outline = outline;
      this.group.add(mesh);
      this.meshes.set(id, mesh);
    }

    mesh.material.color.set(shape.color);
    mesh.position.set(shape.position.x, shape.position.y, shape.position.z);
    mesh.scale.set(shape.size.x, shape.size.y, shape.size.z);
    mesh.rotation.set(toRadians(shape.rotation.x), toRadians(shape.rotation.y), toRadians(shape.rotation.z));
    this.paintSelection(mesh, id === this.selectedId);
  }

  setSelected(id) {
    const previous = this.meshes.get(this.selectedId);
    if (previous) this.paintSelection(previous, false);
    this.selectedId = id;
    const current = this.meshes.get(id);
    if (current) this.paintSelection(current, true);
  }

  paintSelection(mesh, selected) {
    mesh.userData.outline.material.opacity = selected ? 1 : EDGE_IDLE;
    mesh.material.emissive.setHex(selected ? 0x262626 : 0x000000);
  }
}
