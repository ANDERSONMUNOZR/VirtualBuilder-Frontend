// Punto de entrada del Taller de figuras.
//
//   Workshop (lista de figuras) ──'change'──► ShapeRenderer (3D)
//        │                          ├──────► ShapeHistory (deshacer)
//        │                          └──────► UI (inspector y estadísticas)
//        ▲
//   ShapeEditor (acciones) ◄── WorkshopMouse  (y en la Etapa 3: gestos de MediaPipe)

import { createWorkshopStage } from './stage.js';
import { Workshop } from './workshop.js';
import { ShapeHistory } from './history.js';
import { ShapeEditor } from './editor.js';
import { ShapeRenderer } from './renderer.js';
import { WorkshopMouse } from './mouseController.js';
import { initWorkshopUI } from './ui.js';
import { WorkshopGestures } from './gestureController.js';
import { ShapeCarousel } from './carousel.js';
import { SHAPES, fmt, paramsOf, volumeOf } from './shapes.js';
import { ChallengeMode } from './challengeMode.js';
import { CHALLENGES } from './challenges.js';
import { ShapeGame } from './game.js';
import { HandTracker } from '../gestures/handTracker.js';
import { HandOverlay } from '../gestures/handOverlay.js';
import { MinecraftLink, bindLinkButton } from '../minecraft/minecraftLink.js';
import { voxelizeShapes } from '../minecraft/voxelize.js';
import { CreationStore } from '../storage/creations.js';
import { initCreations } from '../storage/creationsUI.js';

const stage = createWorkshopStage(document.getElementById('viewport'));
const workshop = new Workshop();
const history = new ShapeHistory(workshop);
const editor = new ShapeEditor(workshop);
const renderer = new ShapeRenderer(stage.scene, workshop);
const mouse = new WorkshopMouse({ stage, renderer, workshop, history, editor });

editor.addEventListener('selectionchange', () => renderer.setSelected(editor.selectedId));

function toast(message) {
  document.getElementById('vb-toast-body').textContent = message;
  window.bootstrap.Toast.getOrCreateInstance(document.getElementById('vb-toast')).show();
}

initWorkshopUI({ workshop, history, editor, toast });

// ---------- Control con gestos (cámara + MediaPipe) ----------
const overlay = new HandOverlay();
const carouselElement = document.getElementById('shape-carousel');
const trash = document.getElementById('trash-zone');
const carousel = new ShapeCarousel(carouselElement, editor);
const gestures = new WorkshopGestures({ stage, workshop, history, editor, mouse, overlay, carousel, trash, toast });
const tracker = new HandTracker(document.getElementById('cam-video'));
// Las manos controlan el taller… o la nave, si el modo juego está activo.
tracker.addEventListener('frame', (event) => {
  if (game.active) game.handleFrame(event.detail);
  else gestures.handleFrame(event.detail);
});

const gestureButton = document.getElementById('btn-gestures');
const camPanel = document.getElementById('cam-panel');
const camStatus = document.getElementById('cam-status');
const camDebug = document.getElementById('cam-debug');
const camDot = document.getElementById('cam-dot');
const stageElement = document.querySelector('.vb-stage');
let gesturesOn = false;

gestures.addEventListener('status', ({ detail }) => {
  camStatus.textContent = detail.hands === 0 ? 'Muestra tu mano' : `${detail.hands} mano${detail.hands > 1 ? 's' : ''} · ${detail.gesture}`;
  camDebug.textContent = detail.debug;
});

// ---------- Pantalla amplia (oculta menú y paneles) ----------
const focusButton = document.getElementById('btn-focus');
const focusInfo = document.getElementById('focus-info');

function setFocus(on) {
  document.body.classList.toggle('vb-focus', on);
  focusButton.classList.toggle('active', on);
  focusButton.setAttribute('aria-pressed', String(on));
  focusButton.querySelector('i').className = on ? 'bi bi-fullscreen-exit' : 'bi bi-arrows-fullscreen';
  updateFocusInfo();
}
focusButton.addEventListener('click', () => setFocus(!document.body.classList.contains('vb-focus')));
document.addEventListener('keydown', (event) => {
  if (event.target.closest?.('input, textarea, select') || event.ctrlKey || event.metaKey) return;
  if (event.key.toLowerCase() === 'f') setFocus(!document.body.classList.contains('vb-focus'));
});

// Con los paneles ocultos, un recuadro pequeño muestra la figura seleccionada y su volumen.
function updateFocusInfo() {
  const shape = editor.selected;
  const show = document.body.classList.contains('vb-focus') && Boolean(shape);
  focusInfo.hidden = !show;
  if (!show) return;
  const def = SHAPES[shape.type];
  focusInfo.innerHTML = `<strong>${def.name}</strong>${def.formula(paramsOf(shape))}<br>= ${fmt(volumeOf(shape))} u³`;
}
editor.addEventListener('statechange', updateFocusInfo);

function setGesturesUI(on) {
  gesturesOn = on;
  challenge.screenSnap = on; // con la mano, en los retos basta acercar la pieza "en pantalla" a su hueco
  gestureButton.classList.toggle('active', on);
  gestureButton.setAttribute('aria-pressed', String(on));
  camPanel.hidden = !on;
  carouselElement.hidden = !on;
  trash.hidden = !on;
  stageElement.classList.toggle('gestures-on', on);
  setFocus(on); // con gestos, el tablero ocupa toda la pantalla para apuntar con más precisión
  // Con gestos, el 3D se dibuja a resolución normal (no "retina"): en pantallas grandes la PC
  // tiene que dibujar 3D y reconocer manos a la vez, y así no se traba.
  stage.renderer.setPixelRatio(on ? 1 : Math.min(window.devicePixelRatio, 2));
}

gestureButton.addEventListener('click', async () => {
  if (gesturesOn) {
    tracker.stop();
    gestures.reset();
    setGesturesUI(false);
    return;
  }
  setGesturesUI(true);
  camDot.className = 'vb-cam-dot';
  camStatus.textContent = tracker.landmarker ? 'Abriendo cámara…' : 'Cargando MediaPipe…';
  gestureButton.disabled = true;
  try {
    await tracker.start();
    camDot.classList.add('is-live');
    camStatus.textContent = 'Muestra tu mano';
  } catch (error) {
    console.error(error);
    camDot.classList.add('is-error');
    const denied = error?.name === 'NotAllowedError';
    const noCamera = error?.name === 'NotFoundError';
    camStatus.textContent = denied ? 'Permiso de cámara negado' : noCamera ? 'No se encontró cámara' : 'No se pudo iniciar';
    toast(denied
      ? 'Permite el uso de la cámara en el navegador para usar los gestos.'
      : noCamera ? 'No se encontró ninguna cámara conectada.' : 'No se pudo iniciar MediaPipe. Revisa tu conexión a internet.');
    tracker.stop();
    setTimeout(() => { if (!tracker.running) setGesturesUI(false); }, 2500);
  } finally {
    gestureButton.disabled = false;
  }
});

// ---------- Retos guiados ----------
const $ = (id) => document.getElementById(id);
const challenge = new ChallengeMode({
  stage, workshop, history, editor, toast,
  hud: {
    root: $('challenge-hud'), title: $('challenge-title'), count: $('challenge-count'),
    bar: $('challenge-bar'), play: $('challenge-play'),
  },
});
for (const item of CHALLENGES) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'vb-btn vb-btn-ghost vb-btn-sm w-100';
  button.innerHTML = `<i class="bi ${item.icon}"></i> ${item.name}`;
  button.addEventListener('click', () => challenge.start(item));
  $('challenge-list').appendChild(button);
}
$('challenge-exit').addEventListener('click', () => challenge.exit());
// El ejemplo del camión reemplaza el tablero: si hay un reto en curso, primero se sale de él.
$('btn-example-truck').addEventListener('click', () => challenge.exit(), { capture: true });

// ---------- Modo juego: destruir lo construido ----------
const game = new ShapeGame({
  stage, renderer, overlay,
  hud: {
    root: $('game-hud'), score: $('game-score'), lives: $('game-lives'), left: $('game-left'),
    best: $('game-best'), exit: $('game-exit'), message: $('game-message'), popups: $('game-popups'),
    boss: $('game-boss'), bossName: $('game-boss-name'), bossBar: $('game-boss-bar'), bossPhase: $('game-boss-phase'),
  },
});
let focusBeforeGame = false;

function startGame() {
  const shapes = workshop.all();
  if (!shapes.length) return;
  focusBeforeGame = document.body.classList.contains('vb-focus');
  editor.setPlacing(null);
  editor.select(null);
  gestures.reset();
  mouse.enabled = false;
  challenge.ghosts.visible = false;
  document.body.classList.add('vb-gaming');
  setFocus(true);
  // Reto completado -> su objeto se vuelve un jefe. Cualquier otra creación -> juego normal (bombas).
  const info = challenge.complete ? challenge.challenge : { id: 'libre', name: 'Tu creación' };
  game.start(shapes, info);
}
game.addEventListener('exit', () => {
  mouse.enabled = true;
  challenge.ghosts.visible = true;
  document.body.classList.remove('vb-gaming');
  setFocus(focusBeforeGame || gesturesOn);
});

const playButton = $('btn-play');
playButton.addEventListener('click', startGame);
$('challenge-play').addEventListener('click', startGame);
const syncPlayButton = () => { playButton.disabled = workshop.count === 0; };
workshop.addEventListener('change', syncPlayButton);
syncPlayButton();

// ---------- DLC Minecraft: construir las figuras en Minecraft ----------
const minecraft = new MinecraftLink({ client: 'taller' });
bindLinkButton($('btn-minecraft'), minecraft, { toast });
const sendButton = $('btn-mc-send');
const syncSendButton = () => {
  sendButton.hidden = !minecraft.online;
  sendButton.disabled = workshop.count === 0;
};
minecraft.addEventListener('statechange', syncSendButton);
workshop.addEventListener('change', syncSendButton);
sendButton.addEventListener('click', () => {
  if (!minecraft.zoneReady) {
    toast('Primero, en Minecraft escribe /vb zona para elegir dónde construir.');
    return;
  }
  // Cada figura se convierte en bloques ("voxelizar") y la zona de Minecraft se reemplaza por ellos.
  const blocks = voxelizeShapes(workshop.all(), { size: minecraft.status.size });
  minecraft.send({ type: 'replace', blocks });
  toast(`Enviando ${workshop.count} figuras a Minecraft (${blocks.length} bloques)…`);
});
minecraft.addEventListener('done', ({ detail }) => {
  if (detail.action === 'replace') toast(`¡Listo! Minecraft construyó ${detail.count} bloques. En el juego usa /vb ir para verlo.`);
});
syncSendButton();

// ---------- Guardar y abrir creaciones (localStorage) ----------
const creations = new CreationStore('taller');
initCreations({
  store: creations,
  noun: 'figuras',
  saveButton: $('btn-save'),
  openButton: $('btn-open'),
  watch: workshop,
  isEmpty: () => workshop.count === 0,
  // Se guardan las figuras sin su id ni su "candado" de reto: al abrirlas reciben ids nuevos.
  getData: () => workshop.all().map(({ id, locked, ...shape }) => shape),
  loadData(shapes) {
    challenge.exit(); // abrir una creación termina el reto en curso
    const valid = shapes.filter((shape) => SHAPES[shape?.type]);
    // Todo entra como UN solo paso: un Ctrl+Z devuelve lo que había antes.
    const changes = workshop.all().map((s) => ({ id: s.id, shape: null }));
    for (const shape of valid) changes.push({ id: workshop.createId(), shape });
    workshop.apply(changes);
    editor.select(null);
    return valid.length;
  },
  summarize: () => {
    const shapes = workshop.all();
    const volume = shapes.reduce((sum, s) => sum + volumeOf(s), 0);
    return `${shapes.length} ${shapes.length === 1 ? 'figura' : 'figuras'} · ${fmt(volume)} u³`;
  },
  stage,
  toast,
});

// Acceso desde la consola del navegador para depurar y hacer pruebas.
window.VirtualBuilderTaller = {
  stage, workshop, history, editor, renderer, mouse, gestures, tracker, carousel, setGesturesUI, challenge, game, minecraft,
  creations,
};

// Primer fotograma dibujado: se cierra la pantalla de carga.
let firstFrame = true;
stage.onFrame(() => {
  if (!firstFrame) return;
  firstFrame = false;
  window.VBLoader?.done();
});
