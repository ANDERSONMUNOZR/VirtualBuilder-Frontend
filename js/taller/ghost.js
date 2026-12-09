// Figura "fantasma": muestra, transparente, dónde va a quedar la figura antes de hacer clic
// (igual que el cubo de vista previa del modo bloques).

import * as THREE from 'three';

const toRadians = (degrees) => (degrees * Math.PI) / 180;

export class PlacementGhost {
  constructor(scene, renderer) {
    this.renderer = renderer;
    this.group = new THREE.Group();
    this.group.visible = false;
    this.group.renderOrder = 10;
    scene.add(this.group);
    this.fillMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false });
    this.edgeMaterial = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 });
    this.type = null;
  }

  show(shape) {
    if (shape.type !== this.type) {
      this.group.clear();
      const { geometry, edges } = this.renderer.geometryFor(shape.type);
      this.group.add(new THREE.Mesh(geometry, this.fillMaterial), new THREE.LineSegments(edges, this.edgeMaterial));
      this.type = shape.type;
    }
    this.fillMaterial.color.set(shape.color ?? '#ffffff');
    this.group.position.set(shape.position.x, shape.position.y, shape.position.z);
    this.group.scale.set(shape.size.x, shape.size.y, shape.size.z);
    this.group.rotation.set(toRadians(shape.rotation.x), toRadians(shape.rotation.y), toRadians(shape.rotation.z));
    this.group.visible = true;
  }

  hide() {
    this.group.visible = false;
  }
}
