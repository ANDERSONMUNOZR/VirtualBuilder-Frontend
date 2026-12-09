// Jefes de los retos: al completar un reto y jugar, lo que armaste se vuelve un JEFE con ataques propios.
// Cada ataque se AVISA antes con una zona roja en el suelo, para que dé tiempo a esquivar (también con la mano).
//   Camión -> embiste por un carril (fase 2: también en diagonal · fase 3: dos embestidas seguidas). No dispara.
//   Casa   -> salta y cae donde estás (fase 2: lanza su techo, que se desliza hacia ti · fase 3: tres saltos). No dispara.
//   Cohete -> vuela ACOSTADO apuntándote: dispara misiles y cada tanto se lanza de punta a chocar contra ti
//             (fase 2: también en diagonal · fase 3: da la vuelta y vuelve a embestir desde atrás). Es el único que dispara.
// Fases según la vida que le queda: más de 66 % = fase 1 · más de 33 % = fase 2 · menos = fase 3 (más rápido).
//
// Cada jefe es una "máquina de estados": en cada momento está en un estado ('idle', 'aim', 'charge'…) y
// update() decide qué hacer en ese estado y cuándo pasar al siguiente.

import * as THREE from 'three';

export const ARENA = { FIELD_HALF: 9, PLAYER_Z: 7.5, ENEMY_Z: -2.5 };
const { FIELD_HALF, PLAYER_Z, ENEMY_Z } = ARENA;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t); // empieza y termina suave

// ---------- Avisos de peligro (zonas rojas en el suelo) ----------

function blinkingMaterial() {
  return new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.3, depthWrite: false });
}

/** Rectángulo rojo que parpadea, de `from` a `to` (puntos {x, z}), con un ancho. Dura `seconds`. */
export function dangerStrip(from, to, width, seconds) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const material = blinkingMaterial();
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, Math.hypot(dx, dz) || 0.1), material);
  plane.rotation.x = -Math.PI / 2; // acostado sobre el suelo, a lo largo del eje Z
  const object = new THREE.Group();
  object.add(plane);
  object.position.set((from.x + to.x) / 2, 0.04, (from.z + to.z) / 2);
  object.rotation.y = Math.atan2(dx, dz); // se gira hacia la dirección del ataque
  return warning(object, material, seconds);
}

/** Círculo rojo que parpadea (la "sombra" de algo que va a caer). Se puede mover con moveTo(x, z). */
export function dangerCircle(x, z, radius, seconds) {
  const material = blinkingMaterial();
  const circle = new THREE.Mesh(new THREE.CircleGeometry(radius, 40), material);
  circle.rotation.x = -Math.PI / 2;
  circle.position.set(x, 0.04, z);
  const hazard = warning(circle, material, seconds);
  hazard.moveTo = (nx, nz) => circle.position.set(nx, 0.04, nz);
  return hazard;
}

function warning(object, material, seconds) {
  let life = seconds;
  let age = 0;
  return {
    object,
    update(dt) {
      age += dt;
      life -= dt;
      material.opacity = 0.16 + 0.26 * (0.5 + 0.5 * Math.sin(age * 14)); // parpadeo
      return life > 0;
    },
    end() { life = 0; },
  };
}

/** Misil del cohete: baja hacia la nave y la persigue un poco; luego sigue derecho (se puede esquivar). */
function missile(game, x, y, z, speed) {
  const object = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.95, 14),
    new THREE.MeshStandardMaterial({ color: 0xff5a52, emissive: 0x661a14 }),
  );
  body.rotation.x = Math.PI / 2; // la punta mira hacia la nave (+Z)
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffb347 }));
  flame.position.z = -0.5;
  object.add(body, flame);
  object.position.set(x, y, z);
  let vx = 0;
  return {
    object,
    shootable: true, // tus disparos lo pueden destruir
    update(dt) {
      const p = object.position;
      if (p.z < PLAYER_Z - 2.5) {
        // Persigue: gira poco a poco hacia la nave (no de golpe, para que se pueda esquivar)
        vx = lerp(vx, clamp((game.playerX - p.x) * 1.5, -4, 4), Math.min(1, dt * 3));
      }
      p.x += vx * dt;
      p.z += speed * dt;
      p.y = lerp(p.y, 0.7, Math.min(1, dt * 2.5));
      object.rotation.y = Math.atan2(vx, speed);
      flame.scale.setScalar(0.8 + Math.random() * 0.5);
      return p.z < PLAYER_Z + 4;
    },
    hits(playerX) {
      const p = object.position;
      return Math.abs(p.x - playerX) < 0.9 && Math.abs(p.z - PLAYER_Z) < 0.7;
    },
  };
}

// ---------- Base común ----------

class Boss {
  constructor(game, name, hpScale) {
    this.game = game;
    this.name = name;
    this.hpScale = hpScale; // los jefes aguantan más disparos que las figuras sueltas
    this.group = game.enemies;
    this.dangerous = false; // ¿su cuerpo hace daño ahora? (al embestir, al caer…)
    this.go('idle', 1.5);
  }

  /** 1, 2 o 3 según la vida que le queda. */
  get phase() {
    const health = this.game.bossHealth;
    return health > 0.66 ? 1 : health > 0.33 ? 2 : 3;
  }

  /** Elige un valor según la fase: pick([fase1, fase2, fase3]). */
  pick(values) { return values[this.phase - 1]; }

  get playerX() { return this.game.playerX; }

  go(state, duration = 0) {
    this.state = state;
    this.t = 0;
    this.duration = duration;
  }

  /** Avance del estado actual, de 0 a 1. */
  get progress() { return this.duration ? Math.min(1, this.t / this.duration) : 1; }

  /** Cajas que dañan a la nave si la tocan. */
  hurtBoxes() {
    return this.dangerous ? [new THREE.Box3().setFromObject(this.group)] : [];
  }

  /** Medidas del jefe (caja que lo envuelve), relativas a su posición. */
  measure() {
    this.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.group);
    const p = this.group.position;
    return {
      width: box.max.x - box.min.x,
      height: box.max.y - box.min.y,
      front: box.max.z - p.z, // cuánto sobresale hacia la nave
      back: p.z - box.min.z,
    };
  }
}

// ---------- 🚚 Camión: embiste ----------

class TruckBoss extends Boss {
  constructor(game) {
    super(game, 'Camión atropellador', 3);
    this.group.rotation.y = -Math.PI / 2; // el capó (que estaba hacia +X) ahora mira hacia la nave
    const size = this.measure();
    this.reach = size.front; // del centro al capó
    this.width = size.width;
    this.queue = 0;
    this.go('idle', 1.2);
  }

  update(dt, now) {
    const g = this.group;
    this.t += dt;
    if (this.state === 'idle') {
      // Espera en su lugar balanceándose
      this.dangerous = false;
      const k = Math.min(1, dt * 2.5);
      g.position.x = lerp(g.position.x, Math.sin(now / 900) * 2, k);
      g.position.z = lerp(g.position.z, ENEMY_Z, Math.min(1, dt * 4));
      g.rotation.y = lerp(g.rotation.y, -Math.PI / 2, k);
      if (this.t >= this.duration) this.prepare();
    } else if (this.state === 'aim') {
      // Se acomoda en su carril y "ruge": tiembla cada vez más fuerte
      const k = Math.min(1, dt * 5);
      this.base.x = lerp(this.base.x, this.from.x, k);
      this.base.z = lerp(this.base.z, this.from.z, k);
      g.rotation.y = lerp(g.rotation.y, this.heading, k);
      const shake = 0.05 + 0.15 * this.progress;
      g.position.set(this.base.x + (Math.random() - 0.5) * shake, 0, this.base.z + (Math.random() - 0.5) * shake);
      if (this.progress >= 1) {
        g.position.set(this.from.x, 0, this.from.z);
        g.rotation.y = this.heading;
        this.go('charge');
      }
    } else if (this.state === 'charge' || this.state === 'back') {
      // Embiste a toda velocidad... y luego vuelve en reversa por el mismo camino
      // (la reversa no hace daño: si no, un mismo ataque quitaría dos vidas)
      this.dangerous = this.state === 'charge';
      const goal = this.state === 'charge' ? this.to : this.from;
      const speed = this.state === 'charge' ? this.speed : 9;
      const dx = goal.x - g.position.x;
      const dz = goal.z - g.position.z;
      const distance = Math.hypot(dx, dz);
      const step = speed * dt;
      if (distance <= step) {
        g.position.x = goal.x;
        g.position.z = goal.z;
        if (this.state === 'charge') this.go('brake', 0.4);
        else if (this.queue > 0) { this.queue -= 1; this.prepare(); }
        else { this.chain = false; this.go('idle', this.pick([1.6, 1.2, 0.9])); }
      } else {
        g.position.x += (dx / distance) * step;
        g.position.z += (dz / distance) * step;
      }
    } else if (this.state === 'brake') {
      this.dangerous = this.t < 0.15;
      g.rotation.z = Math.sin(this.t * 40) * 0.03; // frenazo
      if (this.progress >= 1) { g.rotation.z = 0; this.go('back'); }
    }
  }

  /** Elige el carril (recto o en diagonal), muestra el aviso y empieza a rugir. */
  prepare() {
    const phase = this.phase;
    const px = clamp(this.playerX, -7, 7);
    const diagonal = phase >= 2 && Math.random() < 0.55;
    let from;
    let to;
    if (diagonal) {
      const side = px >= 0 ? -1 : 1; // sale del lado contrario a la nave, cruzando el tablero
      from = { x: side * 6.5, z: ENEMY_Z };
      const t = (PLAYER_Z + 3 - from.z) / (PLAYER_Z - from.z); // la línea pasa justo por donde está la nave
      to = { x: clamp(from.x + (px - from.x) * t, -FIELD_HALF - 2, FIELD_HALF + 2), z: PLAYER_Z + 3 };
    } else {
      from = { x: px, z: ENEMY_Z };
      to = { x: px, z: PLAYER_Z + 3 };
    }
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    const dir = { x: dx / length, z: dz / length };
    this.from = from;
    this.to = to;
    this.heading = Math.atan2(-dz, dx); // giro para que el capó (+X local) apunte en esa dirección
    this.speed = this.pick([20, 24, 28]);
    if (phase === 3 && !this.chain) { this.queue = 1; this.chain = true; } // fase 3: dos embestidas seguidas

    const aimTime = this.pick([1.1, 0.9, 0.75]);
    const reach = this.reach;
    this.game.addHazard(dangerStrip(
      { x: from.x + dir.x * reach, z: from.z + dir.z * reach },
      { x: to.x + dir.x * reach, z: to.z + dir.z * reach },
      this.width + 0.4,
      aimTime + length / this.speed + 0.15,
    ));
    this.base = this.group.position.clone();
    this.go('aim', aimTime);
  }
}

// ---------- 🏠 Casa: salta y aplasta; lanza su techo ----------

class HouseBoss extends Boss {
  constructor(game) {
    super(game, 'Casa aplastadora', 4);
    this.size = this.measure();
    this.roof = this.group.children.find((mesh) => mesh.userData.type === 'triprism');
    if (this.roof) this.roofHome = this.roof.position.clone();
    this.queue = 0;
    this.count = 0;
    this.go('idle', 1.4);
  }

  get roofAlive() { return Boolean(this.roof?.parent); }

  update(dt, now) {
    const g = this.group;
    this.t += dt;
    const p = this.progress;
    switch (this.state) {
      case 'idle':
        this.dangerous = false;
        g.position.x = lerp(g.position.x, Math.sin(now / 1100) * 2.5, Math.min(1, dt * 2));
        if (this.t >= this.duration) this.nextAttack();
        break;

      case 'crouch': // se agacha para tomar impulso
        g.scale.y = lerp(1, 0.8, ease(p));
        if (p >= 1) {
          g.scale.y = 1;
          this.start = g.position.clone();
          this.go('jump', 0.85);
        }
        break;

      case 'jump': { // vuela en arco y cae justo en la zona roja
        g.position.x = lerp(this.start.x, this.target.x, p);
        g.position.z = lerp(this.start.z, this.target.z, p);
        g.position.y = Math.sin(Math.PI * p) * 7;
        this.dangerous = p > 0.5 && g.position.y < 1.2;
        if (p >= 1) {
          g.position.y = 0;
          this.dangerous = false; // solo hace daño al caer, no mientras está quieta
          this.game.shake(0.45);
          this.game.explode(new THREE.Vector3(g.position.x, 0.3, g.position.z), '#9a9993', new THREE.Vector3(3, 3, 3));
          this.go('landed', 0.55);
        }
        break;
      }

      case 'landed':
        if (p >= 1) {
          this.zone?.end();
          if (this.queue > 0) { this.queue -= 1; this.aimJump(); } // fase 3: otro salto sin volver
          else {
            this.start = g.position.clone();
            this.target = { x: clamp(g.position.x, -3, 3), z: ENEMY_Z };
            this.go('hop', 0.8);
          }
        }
        break;

      case 'hop': // vuelve a su lugar con un salto pequeño (no hace daño)
        this.dangerous = false;
        g.position.x = lerp(this.start.x, this.target.x, p);
        g.position.z = lerp(this.start.z, this.target.z, p);
        g.position.y = Math.sin(Math.PI * p) * 3.5;
        if (p >= 1) { g.position.y = 0; this.go('idle', this.pick([1.5, 1.1, 0.8])); }
        break;

      case 'roofThrow': { // el techo salta al frente de la casa y queda listo para deslizarse
        if (!this.roofAlive) { this.go('idle', 0.8); break; }
        const roofSize = this.roof.scale;
        const out = { y: roofSize.y / 2, z: this.size.front + roofSize.z / 2 + 0.3 };
        this.roof.position.y = lerp(this.roofHome.y, out.y, ease(p)) + Math.sin(Math.PI * p) * 2;
        this.roof.position.z = lerp(this.roofHome.z, out.z, ease(p));
        this.roof.position.x = this.roofHome.x + (Math.random() - 0.5) * 0.1 * p;
        if (p >= 1) this.go('roofSlide');
        break;
      }

      case 'roofSlide': // se desliza hacia la nave como un trineo
        if (!this.roofAlive) { this.go('idle', 0.8); break; }
        this.roof.position.z += this.pick([0, 14, 17]) * dt;
        if (this.roof.getWorldPosition(new THREE.Vector3()).z > PLAYER_Z + 4) {
          this.roofStart = this.roof.position.clone();
          this.go('roofBack', 0.7);
        }
        break;

      case 'roofBack': // vuelve volando a su lugar sobre la casa
        if (!this.roofAlive) { this.go('idle', 0.8); break; }
        this.roof.position.lerpVectors(this.roofStart, this.roofHome, ease(p));
        this.roof.position.y += Math.sin(Math.PI * p) * 4;
        if (p >= 1) { this.roof.position.copy(this.roofHome); this.go('idle', this.pick([1.4, 1.1, 0.8])); }
        break;

      default:
        break;
    }
  }

  nextAttack() {
    this.count += 1;
    const phase = this.phase;
    if (phase >= 2 && this.roofAlive && this.count % 2 === 0) { this.throwRoof(); return; }
    if (phase === 3) this.queue = 2; // tres saltos seguidos
    this.aimJump();
  }

  /** Marca dónde va a caer (donde está la nave ahora) y se agacha para saltar. */
  aimJump() {
    const { width, front, back } = this.size;
    const x = clamp(this.playerX, -6.5, 6.5);
    const crouchTime = this.pick([1.0, 0.85, 0.7]);
    // La casa queda centrada sobre la nave
    this.target = { x, z: PLAYER_Z - (front - back) / 2 };
    const depth = front + back;
    this.zone = this.game.addHazard(dangerStrip(
      { x, z: PLAYER_Z - depth / 2 }, { x, z: PLAYER_Z + depth / 2 }, width + 0.3, crouchTime + 1,
    ));
    this.go('crouch', crouchTime);
  }

  throwRoof() {
    const roofWorld = this.roof.getWorldPosition(new THREE.Vector3());
    const throwTime = this.pick([0.9, 0.9, 0.7]);
    this.game.addHazard(dangerStrip(
      { x: roofWorld.x, z: this.group.position.z + this.size.front },
      { x: roofWorld.x, z: PLAYER_Z + 3 },
      this.roof.scale.x + 0.3,
      throwTime + 1.1,
    ));
    this.go('roofThrow', throwTime);
  }

  hurtBoxes() {
    const boxes = super.hurtBoxes();
    if (this.roofAlive && this.state === 'roofSlide') boxes.push(new THREE.Box3().setFromObject(this.roof));
    return boxes;
  }
}

// ---------- 🚀 Cohete: vuela acostado, dispara misiles y embiste ----------

const FLY_Y = 1.15;            // altura del eje del cohete (vuela un poco sobre el tablero)
const ROCKET_HOME_Z = ENEMY_Z - 0.5;
const UP = new THREE.Vector3(0, 1, 0);
// Pose "acostado": primero gira sobre su eje (la ventana queda arriba), luego se acuesta con la punta hacia +Z
const LYING = new THREE.Quaternion()
  .setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
  .multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.PI));

class RocketBoss extends Boss {
  constructor(game) {
    super(game, 'Cohete kamikaze', 5);
    const g = this.group;
    // El eje del cohete es el cilindro más grande (el cuerpo). Se mueven las piezas para que ese eje pase por el
    // centro del grupo: así gira y apunta desde su centro, como un cohete de verdad.
    const body = g.children
      .filter((mesh) => mesh.userData.type === 'cylinder')
      .sort((a, b) => b.scale.x * b.scale.y - a.scale.x * a.scale.y)[0] ?? g.children[0];
    this.length = this.measure().height;
    const shift = new THREE.Vector3(-body.position.x, -this.length / 2, -body.position.z);
    for (const mesh of g.children) mesh.position.add(shift);

    // Fuego del motor: va aparte (no es una pieza del jefe, no tiene vida)
    this.flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.6, 1.6, 16),
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.9 }),
    );
    game.root.add(this.flame);

    this.heading = 0;   // hacia dónde apunta la punta (0 = hacia la nave, de frente)
    this.flamePower = 0.5;
    this.shotTimer = 1.4;
    this.shots = 0;
    this.queue = 0;
    g.position.set(0, FLY_Y, ROCKET_HOME_Z);
    this.pose();
    this.go('hover');
  }

  /** Dirección de la punta sobre el suelo {x, z}. */
  get dir() { return { x: Math.sin(this.heading), z: Math.cos(this.heading) }; }

  /** Punto en el eje del cohete: t = +0.5 punta, -0.5 cola. */
  along(t) {
    const p = this.group.position;
    const d = this.dir;
    return new THREE.Vector3(p.x + d.x * this.length * t, p.y, p.z + d.z * this.length * t);
  }

  /** Aplica el giro (acostado + hacia dónde apunta) y mueve el fuego a la cola. */
  pose() {
    this.group.quaternion.setFromAxisAngle(UP, this.heading).multiply(LYING);
    const tail = this.along(-0.5);
    const d = this.dir;
    const back = 0.7 * this.flamePower; // el fuego sale de la cola hacia atrás
    this.flame.position.set(tail.x - d.x * back, tail.y, tail.z - d.z * back);
    this.flame.quaternion.copy(this.group.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI));
    const flicker = 0.85 + Math.random() * 0.3;
    this.flame.scale.set(this.flamePower * flicker, this.flamePower * (1 + Math.random() * 0.4), this.flamePower * flicker);
    this.flame.visible = this.group.children.length > 0;
  }

  update(dt, now) {
    const g = this.group;
    this.t += dt;
    const p = this.progress;
    switch (this.state) {
      case 'hover': { // flota acostado, te sigue de lado a lado y te apunta mientras dispara
        this.dangerous = false;
        g.position.x = lerp(g.position.x, clamp(this.playerX * 0.6 + Math.sin(now / 700) * 1.5, -6, 6), Math.min(1, dt * 1.2));
        g.position.z = lerp(g.position.z, ROCKET_HOME_Z, Math.min(1, dt * 3));
        g.position.y = FLY_Y + Math.sin(now / 400) * 0.25;
        const aim = clamp(Math.atan2(this.playerX - g.position.x, PLAYER_Z - g.position.z), -0.45, 0.45);
        this.heading = lerp(this.heading, aim, Math.min(1, dt * 4));
        this.flamePower = lerp(this.flamePower, 0.5, Math.min(1, dt * 4));
        // La embestida espera a que no queden misiles en el aire (dos peligros a la vez sería injusto)
        if (this.ramPending) {
          if (!this.game.hazards.some((h) => h.shootable)) { this.ramPending = false; this.prepareRam(); }
          break;
        }
        this.shotTimer -= dt;
        if (this.shotTimer <= 0) {
          this.fire();
          this.shotTimer = this.pick([1.6, 1.3, 1.0]);
          this.shots += 1;
          if (this.shots >= this.pick([3, 3, 2])) { this.shots = 0; this.ramPending = true; }
        }
        break;
      }

      case 'aim': { // se pone en línea, apunta y tiembla mientras el motor se enciende cada vez más
        const k = Math.min(1, dt * 5);
        this.base.x = lerp(this.base.x, this.from.x, k);
        this.base.z = lerp(this.base.z, this.from.z, k);
        this.heading = lerp(this.heading, this.ramHeading, k);
        const shake = 0.04 + 0.14 * p;
        g.position.set(this.base.x + (Math.random() - 0.5) * shake, FLY_Y + (Math.random() - 0.5) * shake, this.base.z);
        this.flamePower = lerp(0.6, 1.6, p);
        if (p >= 1) {
          g.position.set(this.from.x, FLY_Y, this.from.z);
          this.heading = this.ramHeading;
          this.vx = 0;
          this.go('charge');
        }
        break;
      }

      case 'charge': { // ¡sale disparado de punta! Se tuerce un poquito hacia ti, solo al principio
        this.dangerous = true;
        const d = this.ramDir;
        const nose = this.along(0.5);
        const ahead = (PLAYER_Z - nose.z) * Math.sign(d.z); // cuánto le falta a la punta para llegar a tu fila
        if (ahead > 3) this.vx = lerp(this.vx, clamp((this.playerX - nose.x) * 1.2, -1.8, 1.8), Math.min(1, dt * 2));
        else this.vx = lerp(this.vx, 0, Math.min(1, dt * 4));
        g.position.x += (d.x * this.speed + this.vx) * dt;
        g.position.z += d.z * this.speed * dt;
        this.heading = Math.atan2(d.x * this.speed + this.vx, d.z * this.speed);
        this.flamePower = 1.8;
        if (d.z < 0 && g.position.z < ROCKET_HOME_Z) g.position.y += 10 * dt; // de vuelta: se eleva y sale por arriba
        if ((g.position.z - this.to.z) * Math.sign(d.z) >= 0) { // llegó al final del recorrido (fuera de la pantalla)
          this.dangerous = false;
          if (this.queue > 0) { this.queue -= 1; this.prepareRam({ fromBehind: true }); }
          else this.comeBack();
        }
        break;
      }

      case 'return': // vuelve a entrar desde el fondo y baja a su lugar (no hace daño)
        this.dangerous = false;
        g.position.lerpVectors(this.returnFrom, this.returnTo, ease(p));
        this.heading = 0;
        this.flamePower = 1 - 0.5 * p;
        if (p >= 1) { this.shotTimer = this.pick([1.2, 1.0, 0.8]); this.go('hover'); }
        break;

      default:
        break;
    }
    this.pose();
  }

  /** Dispara un misil desde la punta (fase 3: dos a la vez). */
  fire() {
    const nose = this.along(0.5);
    const speed = this.pick([6, 6.8, 7.6]);
    const offsets = this.phase === 3 ? [-1.3, 1.3] : [0];
    for (const offset of offsets) {
      this.game.addHazard(missile(this.game, nose.x + offset, FLY_Y, nose.z + 0.6, speed));
    }
  }

  /**
   * Elige por dónde va a embestir (recto o en diagonal; en fase 3 también desde atrás), muestra el aviso y apunta.
   * El recorrido es del CENTRO del cohete; la zona roja marca por dónde pasa la punta.
   */
  prepareRam({ fromBehind = false } = {}) {
    const phase = this.phase;
    const px = clamp(this.playerX, -7, 7);
    const half = this.length / 2;
    let from;
    let dir;
    if (fromBehind) {
      // Fase 3: dio la vuelta por detrás de ti y vuelve a embestir hacia el fondo
      from = { x: px, z: PLAYER_Z + 6 + half };
      dir = { x: 0, z: -1 };
    } else if (phase >= 2 && Math.random() < 0.55) {
      // Diagonal: sale de un costado y la línea pasa justo por donde está la nave
      from = { x: (px >= 0 ? -1 : 1) * 6, z: ROCKET_HOME_Z };
      const dx = px - from.x;
      const dz = PLAYER_Z - from.z;
      const length = Math.hypot(dx, dz);
      dir = { x: dx / length, z: dz / length };
    } else {
      from = { x: px, z: ROCKET_HOME_Z };
      dir = { x: 0, z: 1 };
    }
    // Final del recorrido: bien lejos, fuera de la pantalla
    const travel = fromBehind ? (from.z - (ENEMY_Z - 24)) : (PLAYER_Z + 10 + half - from.z) / dir.z;
    this.from = from;
    this.ramDir = dir;
    this.to = { x: from.x + dir.x * travel, z: from.z + dir.z * travel };
    this.ramHeading = Math.atan2(dir.x, dir.z);
    this.speed = this.pick([18, 21, 24]);
    if (phase === 3 && !fromBehind) this.queue = 1; // fase 3: luego vuelve desde atrás

    const aimTime = fromBehind ? 0.9 : this.pick([1.1, 0.95, 0.8]);
    const noseStart = { x: from.x + dir.x * half, z: from.z + dir.z * half };
    const stripEnd = fromBehind
      ? { x: from.x, z: ENEMY_Z }
      : { x: from.x + dir.x * ((PLAYER_Z + 3 - noseStart.z) / dir.z + half), z: PLAYER_Z + 3 };
    this.game.addHazard(dangerStrip(
      fromBehind ? { x: from.x, z: PLAYER_Z + 3 } : noseStart,
      stripEnd,
      2.6,
      aimTime + travel / this.speed,
    ));
    this.base = fromBehind ? new THREE.Vector3(from.x, FLY_Y, from.z) : this.group.position.clone();
    if (fromBehind) { this.group.position.copy(this.base); this.heading = this.ramHeading; }
    this.go('aim', aimTime);
  }

  /** Termina la embestida fuera de la pantalla: reaparece arriba al fondo y baja a su lugar. */
  comeBack() {
    this.queue = 0;
    this.returnFrom = new THREE.Vector3((Math.random() - 0.5) * 8, 10, ENEMY_Z - 26);
    this.returnTo = new THREE.Vector3(clamp(this.playerX * 0.6, -6, 6), FLY_Y, ROCKET_HOME_Z);
    this.group.position.copy(this.returnFrom);
    this.go('return', 1.3);
  }

  /** Solo el cuerpo hace daño (cajas a lo largo del eje), no las aletas: así es justo esquivarlo por la zona roja. */
  hurtBoxes() {
    if (!this.dangerous || !this.group.children.length) return [];
    const r = 0.95;
    return [-0.45, -0.22, 0, 0.22, 0.45].map((t) => {
      const c = this.along(t);
      return new THREE.Box3(new THREE.Vector3(c.x - r, c.y - r, c.z - r), new THREE.Vector3(c.x + r, c.y + r, c.z + r));
    });
  }
}

const BOSSES = { truck: TruckBoss, house: HouseBoss, rocket: RocketBoss };

/** Crea el jefe del reto (o null si la creación no viene de un reto: entonces se juega el modo normal). */
export function createBoss(id, game) {
  const BossClass = BOSSES[id];
  return BossClass ? new BossClass(game) : null;
}
