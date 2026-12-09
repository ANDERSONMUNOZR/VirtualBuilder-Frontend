// Escena 3D del taller: una plataforma con cuadrícula (inspirada en la mesa holográfica del video),
// cámara de frente, luces y controles de órbita.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PLATFORM } from './shapes.js';

export function createWorkshopStage(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050505);
  scene.fog = new THREE.Fog(0x050505, 35, 80);

  // Cámara de frente y un poco elevada: así se arma como en un dibujo (por ejemplo, el camión de lado).
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
  camera.position.set(0, 10, 23);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 2, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 6;
  controls.maxDistance = 45;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.update();

  scene.add(new THREE.HemisphereLight(0xffffff, 0x111111, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.9);
  key.position.set(8, 16, 12);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 60 });
  key.shadow.bias = -0.0005;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.45);
  fill.position.set(-10, 6, -8);
  scene.add(fill);

  // Plataforma
  const side = PLATFORM.half * 2;
  const platform = new THREE.Mesh(
    new THREE.BoxGeometry(side, 0.3, side),
    new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.9 }),
  );
  platform.position.y = -0.15;
  platform.receiveShadow = true;
  scene.add(platform);

  const grid = new THREE.GridHelper(side, side, 0x6a6a66, 0x222224);
  grid.position.y = 0.003;
  scene.add(grid);

  const rim = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(side, 0.3, side)),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }),
  );
  rim.position.y = -0.15;
  scene.add(rim);

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = container;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(container);
  resize();

  const frameCallbacks = [];
  renderer.setAnimationLoop((time) => {
    controls.update();
    for (const callback of frameCallbacks) callback(time);
    renderer.render(scene, camera);
  });

  return { renderer, scene, camera, controls, onFrame: (callback) => frameCallbacks.push(callback) };
}
