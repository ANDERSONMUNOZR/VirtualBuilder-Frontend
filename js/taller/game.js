// Modo juego "Construye y destruye": lo que armaste queda al fondo del tablero y tú manejas una nave.
//   ✋ Mano a izquierda/derecha -> mueve la nave      ✊ Cerrar la mano -> dispara (mantenerla cerrada = ráfaga)
//   Teclado: ← → (o A D) y Espacio      Mouse: mover a los lados y clic
// Cada figura aguanta más disparos según su volumen y al destruirla suma puntos (volumen × 10).
// Tu creación se mueve de lado a lado y lanza bombas que debes esquivar. Tienes 3 vidas.
// El juego usa copias de las figuras: tu creación no se borra del taller.
// Si la creación viene de un reto completado, se vuelve un JEFE con ataques propios (ver bosses.js).

import * as THREE from 'three';
import { SHAPES, volumeOf, fmt } from './shapes.js';
import { HandState, analyzeHand } from '../gestures/gestures.js';
import { DwellClicker } from '../gestures/dwell.js';
import { ARENA, createBoss } from './bosses.js';

const { FIELD_HALF, PLAYER_Z, ENEMY_Z } = ARENA;
const BULLET_SPEED = 26;
const BOMB_SPEED = 7.5;
const FIRE_EVERY_MS = 330;     // ráfaga al mantener el puño, la barra espaciadora o el clic
const BOMB_EVERY_MS = 1800;
const LIVES = 3;
const INVULNERABLE_MS = 1200; // tras recibir un golpe, un momento sin daño (la nave parpadea)
const toRadians = (degrees) => (degrees * Math.PI) / 180;
const BEST_KEY = (id) => `vb-record-${id}`;

export class ShapeGame extends EventTarget {
  constructor({ stage, renderer, overlay, hud }) {
    super();
    Object.assign(this, { stage, renderer, overlay, hud });
    this.active = false;
    this.keys = new Set();
    this.hand = new HandState();
    this.dwell = new DwellClicker(800);
    this.raycaster = new THREE.Raycaster();
    this.playPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.6);

    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    const canvas = stage.renderer.domElement;
    canvas.addEventListener('pointermove', (e) => { if (this.active) this.pointerX = this.worldXAt(e.clientX, e.clientY); });
    canvas.addEventListener('pointerdown', (e) => { if (this.active && e.button === 0) this.mouseFiring = true; });
    window.addEventListener('pointerup', () => { this.mouseFiring = false; });
    hud.exit.addEventListener('click', () => this.stop());
    stage.onFrame((time) => this.tick(time));
  }

  // ---------- Inicio y fin ----------

  start(shapes, { id = 'libre', name = 'Tu creación' } = {}) {
    if (!shapes.length || this.active) return;
    this.active = true;
    this.source = { shapes, id, name };
    const { camera, controls, scene } = this.stage;
    this.savedView = { position: camera.position.clone(), target: controls.target.clone() };
    controls.enabled = false;
    this.renderer.group.visible = false;

    this.root = new THREE.Group();
    scene.add(this.root);
    this.buildEnemies(shapes);
    this.player = this.buildShip();
    this.root.add(this.player);

    this.bullets = [];
    this.bombs = [];
    this.debris = [];
    this.hazards = [];      // avisos rojos, misiles… (los crea el jefe)
    this.invulnerableUntil = 0;
    this.shakeTime = 0;

    // ¿Jefe? Solo si la creación viene de un reto. Aguanta más: la vida de cada pieza se multiplica.
    this.boss = createBoss(id, this);
    if (this.boss) {
      for (const enemy of this.enemies.children) enemy.userData.hp *= this.boss.hpScale;
    }
    this.totalHp = this.enemies.children.reduce((sum, e) => sum + e.userData.hp, 0);
    this.bossPhase = 1;
    this.hud.boss.hidden = !this.boss;
    if (this.boss) this.hud.bossName.textContent = this.boss.name;
    this.score = 0;
    this.lives = LIVES;
    this.playerX = 0;
    this.targetX = 0;
    this.pointerX = null;
    this.handX = null;
    this.lastShot = 0;
    this.lastBomb = performance.now() + 1500;
    this.startTime = performance.now();
    this.state = 'countdown';
    this.best = this.loadBest();

    this.cameraHome = new THREE.Vector3(0, 17, 20);
    camera.position.copy(this.cameraHome);
    controls.target.set(0, 1, 0);
    camera.lookAt(controls.target);
    this.hud.root.hidden = false;
    this.renderHud();
    this.dispatchEvent(new Event('start'));
  }

  stop({ notify = true } = {}) {
    if (!this.active) return;
    this.active = false;
    this.root.removeFromParent();
    this.renderer.group.visible = true;
    const { camera, controls } = this.stage;
    camera.position.copy(this.savedView.position);
    controls.target.copy(this.savedView.target);
    controls.enabled = true;
    controls.update();
    this.hud.root.hidden = true;
    this.hud.boss.hidden = true;
    this.hud.message.innerHTML = '';
    this.keys.clear();
    this.mouseFiring = false;
    this.dwell.reset();
    this.overlay.clear();
    if (notify) this.dispatchEvent(new Event('exit'));
  }

  /** Jugar otra vez con la misma creación (sin volver al taller entre medio). */
  restart() {
    const { shapes, id, name } = this.source;
    this.stop({ notify: false });
    this.start(shapes, { id, name });
  }

  // ---------- Construcción de la escena ----------

  buildEnemies(shapes) {
    this.enemies = new THREE.Group();
    // Centrar la creación en el tablero
    const xs = shapes.flatMap((s) => [s.position.x - s.size.x / 2, s.position.x + s.size.x / 2]);
    const zs = shapes.map((s) => s.position.z);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    for (const shape of shapes) {
      const geometry = this.renderer.geometryFor(shape.type).geometry;
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: shape.color, roughness: 0.5 }));
      mesh.position.set(shape.position.x - cx, shape.position.y, shape.position.z - cz);
      mesh.scale.set(shape.size.x, shape.size.y, shape.size.z);
      mesh.rotation.set(toRadians(shape.rotation.x), toRadians(shape.rotation.y), toRadians(shape.rotation.z));
      mesh.castShadow = true;
      const volume = volumeOf(shape);
      const hp = Math.max(1, Math.min(4, Math.round(volume / 4) + 1)); // figuras grandes aguantan más
      mesh.userData = { hp, volume, name: SHAPES[shape.type].name, color: shape.color, type: shape.type };
      this.enemies.add(mesh);
    }
    this.enemies.position.z = ENEMY_Z;
    this.root.add(this.enemies);
  }

  /** La nave también está hecha de figuras: un cono, un prisma (alas) y una esfera (cabina). */
  buildShip() {
    const ship = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f1ec, roughness: 0.4 });
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.8, 24), white);
    nose.rotation.x = -Math.PI / 2; // la punta mira hacia la creación
    const wings = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.18, 0.8), new THREE.MeshStandardMaterial({ color: 0x9a9993 }));
    wings.position.z = 0.35;
    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 12), new THREE.MeshStandardMaterial({ color: 0x4cc3ff }));
    cockpit.position.set(0, 0.3, 0.1);
    ship.add(nose, wings, cockpit);
    ship.position.set(0, 0.6, PLAYER_Z);
    ship.traverse((o) => { o.castShadow = true; });
    return ship;
  }

  // ---------- Controles ----------

  onKey(event, down) {
    if (!this.active) return;
    const key = event.key.toLowerCase();
    if (['arrowleft', 'arrowright', 'a', 'd', ' '].includes(key)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (down) this.keys.add(key); else this.keys.delete(key);
    }
    if (down && key === 'escape') this.stop();
  }

  /** Posición X del tablero bajo un punto de la pantalla (para el mouse y la mano). */
  worldXAt(clientX, clientY) {
    const rect = this.stage.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.stage.camera);
    const point = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.playPlane, point) ? point.x : null;
  }

  /** Recibe cada resultado de MediaPipe mientras se juega. */
  handleFrame({ hands, width, height }) {
    if (!this.active) return;
    const now = performance.now();
    const hand = hands[0];
    if (!hand) {
      this.handX = null;
      this.handFiring = false;
      this.overlay.clear();
      return;
    }
    const analysis = analyzeHand(hand.landmarks, width / height);
    this.hand.update(analysis, now);
    const point = this.hand.palmPoint;
    this.handX = this.worldXAt(point.x, point.y);
    this.handFiring = this.hand.fist;
    // Botones del juego ("Salir", "Jugar otra vez"…): se presionan con la mano abierta y quieta encima.
    const dwellProgress = this.hand.fist ? 0 : this.dwell.update(this.hand.cursor.x, this.hand.cursor.y, this.hand.speed, now);
    this.overlay.draw([{ landmarks: hand.landmarks, state: this.hand, analysis }], { dwellProgress });
  }

  // ---------- Bucle del juego ----------

  tick(time) {
    if (!this.active) return;
    const now = performance.now();
    const dt = Math.min(0.05, (time - (this.lastTime ?? time)) / 1000);
    this.lastTime = time;

    if (this.state === 'countdown') {
      const left = Math.ceil((this.startTime + 2400 - now) / 800);
      this.hud.message.innerHTML = left > 0 ? `<div class="vb-game-count">${left}</div>` : '';
      if (left <= 0) {
        this.state = 'playing';
        if (this.boss) this.banner(`¡${this.boss.name}! Esquiva las zonas rojas`);
      }
    }

    this.updatePlayer(dt);
    if (this.state === 'playing') {
      this.updateFiring(now);
      if (this.boss) this.updateBoss(now, dt);
      else this.updateBombs(now, dt);
    }
    if (this.state !== 'countdown') this.updateHazards(dt, now);
    this.updateBullets(dt);
    this.updateDebris(dt);
    this.updateShake(dt);
    // Sin jefe, la creación solo se balancea de lado a lado (el jefe se mueve solo)
    if (!this.boss && this.state !== 'over') this.enemies.position.x = Math.sin(now / 1400) * 2.5;
    // Mientras es invulnerable, la nave parpadea
    this.player.visible = now >= this.invulnerableUntil || Math.floor(now / 90) % 2 === 0;
  }

  // ---------- Jefe ----------

  /** Vida que le queda al jefe, de 0 a 1. */
  get bossHealth() {
    const left = this.enemies.children.reduce((sum, e) => sum + Math.max(0, e.userData.hp), 0);
    return this.totalHp ? left / this.totalHp : 0;
  }

  updateBoss(now, dt) {
    this.boss.update(dt, now);
    // ¿El cuerpo del jefe (o su techo) toca la nave?
    const ship = new THREE.Box3(
      new THREE.Vector3(this.playerX - 1.1, 0, PLAYER_Z - 0.7),
      new THREE.Vector3(this.playerX + 1.1, 1.3, PLAYER_Z + 0.7),
    );
    if (this.boss.hurtBoxes().some((box) => box.intersectsBox(ship))) this.damagePlayer(now);
    // Al bajar de fase, el jefe se enoja (ataca más rápido)
    const phase = this.boss.phase;
    if (phase > this.bossPhase) {
      this.bossPhase = phase;
      this.banner(`Fase ${phase}: ¡se enoja y ataca más rápido!`);
    }
  }

  addHazard(hazard) {
    this.root.add(hazard.object);
    this.hazards.push(hazard);
    return hazard;
  }

  updateHazards(dt, now) {
    for (const hazard of [...this.hazards]) {
      const alive = hazard.update(dt);
      if (!alive) { this.removeHazard(hazard); continue; }
      if (this.state === 'playing' && hazard.hits?.(this.playerX)) {
        this.removeHazard(hazard);
        this.explode(hazard.object.position.clone(), '#ff5a52', new THREE.Vector3(1, 1, 1));
        this.damagePlayer(now);
      }
    }
  }

  removeHazard(hazard) {
    const index = this.hazards.indexOf(hazard);
    if (index >= 0) this.hazards.splice(index, 1);
    hazard.object.removeFromParent();
  }

  /** La nave recibe un golpe (bomba, misil, embestida…). Luego tiene un momento de invulnerabilidad. */
  damagePlayer(now = performance.now()) {
    if (this.state !== 'playing' || now < this.invulnerableUntil) return;
    this.invulnerableUntil = now + INVULNERABLE_MS;
    this.lives -= 1;
    this.explode(this.player.position.clone(), '#ff5a52', new THREE.Vector3(2, 2, 2));
    this.shake(0.3);
    this.renderHud();
    if (this.lives <= 0) this.finish(false);
  }

  /** Temblor de cámara (golpes y caídas del jefe). */
  shake(amount) {
    this.shakeTime = 0.35;
    this.shakeAmount = amount;
  }

  updateShake(dt) {
    if (this.shakeTime <= 0) return;
    this.shakeTime -= dt;
    const camera = this.stage.camera;
    camera.position.copy(this.cameraHome);
    if (this.shakeTime > 0) {
      const s = this.shakeAmount * (this.shakeTime / 0.35);
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
    }
  }

  /** Mensaje grande y breve en el centro (no tapa el juego). */
  banner(text) {
    const element = document.createElement('div');
    element.className = 'vb-game-banner';
    element.textContent = text;
    this.hud.popups.appendChild(element);
    setTimeout(() => element.remove(), 1800);
  }

  updatePlayer(dt) {
    if (this.handX !== null) this.targetX = this.handX;
    else if (this.pointerX !== null) this.targetX = this.pointerX;
    const left = this.keys.has('arrowleft') || this.keys.has('a');
    const right = this.keys.has('arrowright') || this.keys.has('d');
    if (left || right) {
      this.pointerX = null;
      this.targetX = this.playerX + (right ? 1 : -1) * 14 * dt * 4;
    }
    this.targetX = Math.max(-FIELD_HALF, Math.min(FIELD_HALF, this.targetX));
    this.playerX += (this.targetX - this.playerX) * Math.min(1, dt * 10);
    this.player.position.x = this.playerX;
    this.player.rotation.z = (this.playerX - this.targetX) * 0.08; // se inclina al moverse
  }

  updateFiring(now) {
    const firing = this.keys.has(' ') || this.mouseFiring || this.handFiring;
    if (firing && now - this.lastShot >= FIRE_EVERY_MS) {
      this.lastShot = now;
      const bullet = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      bullet.position.set(this.playerX, 0.9, PLAYER_Z - 1);
      this.root.add(bullet);
      this.bullets.push(bullet);
    }
  }

  updateBullets(dt) {
    const box = new THREE.Box3();
    for (const bullet of [...this.bullets]) {
      bullet.position.z -= BULLET_SPEED * dt;
      let hit = null;
      for (const enemy of this.enemies.children) {
        box.setFromObject(enemy).expandByScalar(0.2);
        // La bala vuela a baja altura: se compara solo su posición sobre el suelo (x, z)
        if (bullet.position.x >= box.min.x && bullet.position.x <= box.max.x
          && bullet.position.z >= box.min.z && bullet.position.z <= box.max.z) { hit = enemy; break; }
      }
      const missile = hit ? null : this.hazards.find((h) => h.shootable
        && Math.abs(h.object.position.x - bullet.position.x) < 0.7
        && Math.abs(h.object.position.z - bullet.position.z) < 0.7);
      if (hit) {
        this.removeFrom(this.bullets, bullet);
        this.hitEnemy(hit);
      } else if (missile) {
        // ¡Derribaste un misil!
        this.removeFrom(this.bullets, bullet);
        this.removeHazard(missile);
        this.explode(missile.object.position.clone(), '#ffb347', new THREE.Vector3(1, 1, 1));
        this.score += 10;
        this.renderHud();
      } else if (bullet.position.z < ENEMY_Z - 12) {
        this.removeFrom(this.bullets, bullet);
      }
    }
  }

  hitEnemy(enemy) {
    enemy.userData.hp -= 1;
    enemy.material.emissive.setHex(0x444444);
    setTimeout(() => enemy.material.emissive.setHex(0x000000), 90);
    if (this.boss) this.renderHud(); // la barra de vida del jefe baja con cada disparo
    if (enemy.userData.hp > 0) return;

    const { volume, name, color } = enemy.userData;
    const points = Math.round(volume * 10) + 50;
    this.score += points;
    const position = enemy.getWorldPosition(new THREE.Vector3());
    this.explode(position, color, enemy.scale);
    this.popup(`+${points} · ${name} ${fmt(volume)} u³`, position);
    enemy.removeFromParent();
    this.renderHud();
    if (this.enemies.children.length === 0) this.finish(true);
  }

  /** Explosión: la figura se rompe en cubitos de su color que salen volando y caen. */
  explode(position, color, scale) {
    const material = new THREE.MeshStandardMaterial({ color, transparent: true });
    const count = 18;
    const size = Math.max(0.18, Math.min(0.45, (scale.x + scale.y + scale.z) / 18));
    for (let i = 0; i < count; i++) {
      const piece = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), material);
      piece.position.copy(position);
      piece.userData = {
        velocity: new THREE.Vector3((Math.random() - 0.5) * 10, Math.random() * 8 + 2, (Math.random() - 0.5) * 10),
        spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, 0),
        life: 1.2,
      };
      this.root.add(piece);
      this.debris.push(piece);
    }
  }

  updateDebris(dt) {
    for (const piece of [...this.debris]) {
      const data = piece.userData;
      data.velocity.y -= 18 * dt; // gravedad
      piece.position.addScaledVector(data.velocity, dt);
      if (piece.position.y < 0.1) { piece.position.y = 0.1; data.velocity.multiplyScalar(0.5); data.velocity.y *= -0.4; }
      piece.rotation.x += data.spin.x * dt;
      piece.rotation.y += data.spin.y * dt;
      data.life -= dt;
      piece.material.opacity = Math.max(0, data.life / 1.2);
      if (data.life <= 0) this.removeFrom(this.debris, piece);
    }
  }

  updateBombs(now, dt) {
    const alive = this.enemies.children;
    if (alive.length && now - this.lastBomb >= BOMB_EVERY_MS) {
      this.lastBomb = now;
      const from = alive[Math.floor(Math.random() * alive.length)].getWorldPosition(new THREE.Vector3());
      const bomb = new THREE.Mesh(new THREE.OctahedronGeometry(0.32), new THREE.MeshStandardMaterial({
        color: 0xff5a52, emissive: 0x551510,
      }));
      bomb.position.copy(from);
      this.root.add(bomb);
      this.bombs.push(bomb);
    }
    for (const bomb of [...this.bombs]) {
      bomb.position.z += BOMB_SPEED * dt;
      bomb.position.y += (0.6 - bomb.position.y) * Math.min(1, dt * 2);
      bomb.rotation.y += dt * 4;
      const hitsPlayer = Math.abs(bomb.position.x - this.playerX) < 1.25 && Math.abs(bomb.position.z - PLAYER_Z) < 0.8;
      if (hitsPlayer && now >= this.invulnerableUntil) {
        this.removeFrom(this.bombs, bomb);
        this.damagePlayer(now);
      } else if (bomb.position.z > PLAYER_Z + 3) {
        this.removeFrom(this.bombs, bomb);
      }
    }
  }

  finish(won) {
    this.state = 'over';
    const seconds = (performance.now() - this.startTime) / 1000;
    if (won) this.score += Math.max(0, Math.round(300 - seconds * 5)) + this.lives * 100; // bonos por rapidez y vidas
    const isRecord = this.score > this.best;
    if (isRecord) this.saveBest(this.score);
    this.renderHud();
    this.hud.message.innerHTML = `
      <div class="vb-game-card">
        <p class="vb-label">${won ? (this.boss ? 'Jefe derrotado' : 'Creación destruida') : 'Sin vidas'}</p>
        <h2>${won ? '¡Victoria!' : 'Fin del juego'}</h2>
        <p>${this.source.name} · <strong>${this.score}</strong> puntos${isRecord ? ' · ¡Nuevo récord!' : ''}</p>
        <div class="vb-game-actions">
          <button type="button" class="vb-btn" data-game="again" data-hand-dwell>Jugar otra vez</button>
          <button type="button" class="vb-btn vb-btn-ghost" data-game="exit" data-hand-dwell>Volver al taller</button>
        </div>
      </div>`;
    this.hud.message.querySelector('[data-game="again"]').addEventListener('click', () => this.restart());
    this.hud.message.querySelector('[data-game="exit"]').addEventListener('click', () => this.stop());
  }

  // ---------- Utilidades ----------

  removeFrom(list, object) {
    list.splice(list.indexOf(object), 1);
    object.removeFromParent();
  }

  popup(text, worldPosition) {
    const v = worldPosition.clone().project(this.stage.camera);
    const rect = this.stage.renderer.domElement.getBoundingClientRect();
    const label = document.createElement('div');
    label.className = 'vb-game-popup';
    label.textContent = text;
    label.style.left = `${rect.left + ((v.x + 1) / 2) * rect.width}px`;
    label.style.top = `${rect.top + ((1 - v.y) / 2) * rect.height}px`;
    this.hud.popups.appendChild(label);
    setTimeout(() => label.remove(), 1200);
  }

  renderHud() {
    this.hud.score.textContent = this.score;
    const lives = Math.max(0, Math.min(LIVES, this.lives));
    this.hud.lives.textContent = '♥'.repeat(lives) + '♡'.repeat(LIVES - lives);
    this.hud.left.textContent = this.enemies.children.length;
    this.hud.best.textContent = Math.max(this.best, this.score);
    if (this.boss) {
      const health = this.bossHealth;
      this.hud.bossBar.style.width = `${Math.round(health * 100)}%`;
      this.hud.bossPhase.textContent = `Fase ${health > 0.66 ? 1 : health > 0.33 ? 2 : 3}`;
    }
  }

  loadBest() {
    try { return Number(localStorage.getItem(BEST_KEY(this.source.id))) || 0; } catch { return 0; }
  }

  saveBest(score) {
    this.best = score;
    try { localStorage.setItem(BEST_KEY(this.source.id), String(score)); } catch { /* sin almacenamiento */ }
  }
}
