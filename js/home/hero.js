// Escena 3D de la portada: una pirámide escalonada con una torre, hecha con los mismos bloques del constructor.
// Los bloques suben desde el suelo uno tras otro, la cámara gira despacio y responde al mouse.

import * as THREE from 'three';
import { getBlock } from '../constructor/materials.js';
import { getBlockTexture } from '../constructor/textures.js';

const BACKGROUND = 0x050505;

function makeMaterial(blockId) {
  const block = getBlock(blockId);
  const texture = getBlockTexture(block);
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85 });
  if (block.transparent) material.transparent = true;
  if (block.emissive) {
    material.emissive = new THREE.Color(0xffffff);
    material.emissiveMap = texture;
    material.emissiveIntensity = 1.1;
  }
  return material;
}

/** Lista de bloques de la estructura: { x, y, z, block }. */
function buildStructure() {
  const blocks = [];
  // Pirámide escalonada: 9x9, 7x7, 5x5, 3x3
  [9, 7, 5, 3].forEach((size, level) => {
    const half = Math.floor(size / 2);
    for (let x = -half; x <= half; x++) {
      for (let z = -half; z <= half; z++) {
        const edge = Math.abs(x) === half || Math.abs(z) === half;
        blocks.push({ x, y: level, z, block: edge ? 'quartz' : 'stone' });
      }
    }
  });
  // Torre central con una luz en la cima
  for (let y = 4; y < 8; y++) blocks.push({ x: 0, y, z: 0, block: y === 7 ? 'sea_lantern' : 'black' });
  // Esquinas con vidrio
  for (const [x, z] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) blocks.push({ x, y: 1, z, block: 'glass' });
  return blocks;
}

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

export function createHero(canvas, { reducedMotion = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BACKGROUND);
  scene.fog = new THREE.Fog(BACKGROUND, 22, 52);

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);

  // Iluminación de cine: una luz principal lateral fuerte, un contraluz y muy poca luz ambiente.
  scene.add(new THREE.HemisphereLight(0xffffff, 0x0a0a0a, 0.35));
  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.position.set(-12, 18, 9);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 60 });
  key.shadow.bias = -0.0008;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 0.9);
  rim.position.set(12, 6, -14);
  scene.add(rim);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 120),
    new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const grid = new THREE.GridHelper(60, 60, 0x1e1e1e, 0x141414);
  grid.position.y = 0.002;
  scene.add(grid);

  // --- Bloques de la estructura ---
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const materials = new Map();
  const getMaterial = (id) => {
    if (!materials.has(id)) materials.set(id, makeMaterial(id));
    return materials.get(id);
  };

  const pieces = buildStructure().map(({ x, y, z, block }) => {
    const mesh = new THREE.Mesh(geometry, getMaterial(block));
    mesh.castShadow = block !== 'glass';
    mesh.receiveShadow = true;
    const targetY = y + 0.5;
    // Retraso según el nivel y la distancia al centro: se arma de abajo hacia arriba y de adentro hacia afuera.
    const delay = y * 0.35 + Math.hypot(x, z) * 0.05;
    mesh.position.set(x, reducedMotion ? targetY : targetY - 12, z);
    mesh.visible = reducedMotion;
    scene.add(mesh);
    return { mesh, targetY, delay };
  });

  // --- Bloques flotando alrededor ---
  const floaters = [];
  ['glass', 'quartz', 'sea_lantern', 'black', 'glass', 'quartz'].forEach((id, i) => {
    const mesh = new THREE.Mesh(geometry, getMaterial(id));
    const angle = (i / 6) * Math.PI * 2;
    const radius = 7.5 + (i % 2) * 1.6;
    mesh.scale.setScalar(0.55 + (i % 3) * 0.15);
    mesh.castShadow = true;
    scene.add(mesh);
    floaters.push({ mesh, angle, radius, height: 3 + (i % 3) * 1.4, speed: 0.08 + i * 0.01 });
  });

  // --- Tamaño ---
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // En pantallas estrechas la cámara se aleja para que la estructura quepa
    camera.userData.distance = width / height < 1 ? 34 : 25;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  // --- Mouse: la cámara se inclina un poco hacia donde está el puntero ---
  const pointer = { x: 0, y: 0 };
  const smooth = { x: 0, y: 0 };
  window.addEventListener('pointermove', (event) => {
    pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  // --- Pausar cuando la portada no se ve (ahorra batería) ---
  let onScreen = true;
  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; }).observe(canvas);

  let playing = reducedMotion; // con movimiento reducido todo aparece armado y quieto
  let playStart = 0;
  const clock = new THREE.Clock();

  renderer.setAnimationLoop(() => {
    if (!onScreen) return;
    const time = clock.getElapsedTime();

    // Bloques subiendo a su lugar
    if (playing && !reducedMotion) {
      const elapsed = time - playStart;
      for (const piece of pieces) {
        const t = Math.min(1, Math.max(0, (elapsed - piece.delay) / 0.9));
        piece.mesh.visible = t > 0;
        piece.mesh.position.y = piece.targetY - 12 * (1 - easeOutCubic(t));
      }
    }

    // Bloques flotantes
    for (const f of floaters) {
      const a = f.angle + (reducedMotion ? 0 : time * f.speed);
      f.mesh.position.set(Math.cos(a) * f.radius, f.height + Math.sin(time * 0.8 + f.angle) * 0.35, Math.sin(a) * f.radius);
      if (!reducedMotion) f.mesh.rotation.set(time * 0.3 + f.angle, time * 0.4, 0);
    }

    // Cámara orbitando despacio
    smooth.x += (pointer.x - smooth.x) * 0.04;
    smooth.y += (pointer.y - smooth.y) * 0.04;
    const orbit = (reducedMotion ? 0.6 : time * 0.05 + 0.6) + smooth.x * 0.25;
    const distance = camera.userData.distance;
    camera.position.set(Math.cos(orbit) * distance, 10.5 + smooth.y * 2, Math.sin(orbit) * distance);
    camera.lookAt(0, 5.2, 0); // mirar por encima de la estructura la deja en la parte baja, debajo del título

    renderer.render(scene, camera);
  });

  return {
    /** Empieza la animación de armado (se llama al terminar la pantalla de carga). */
    play() {
      if (playing) return;
      playing = true;
      playStart = clock.getElapsedTime();
    },
  };
}
