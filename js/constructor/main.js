// Punto de entrada del constructor: crea cada módulo y los conecta entre sí.
//
//   World (datos) ──'change'──► VoxelRenderer (3D)
//        │                 ├──► History (deshacer)
//        │                 ├──► HUD (estadísticas)
//        │                 └──► (Etapa 7) sincronización con Minecraft
//        ▲
//   Editor (herramientas) ◄── MouseController  (y en la Etapa 3: control por gestos)

import { createStage } from './scene.js';
import { World } from './world.js';
import { History } from './history.js';
import { Editor } from './editor.js';
import { VoxelRenderer } from './voxelRenderer.js';
import { BlockCursor } from './cursor.js';
import { MouseController } from './mouseController.js';
import { initLibrary } from './library.js';
import { initHud } from './hud.js';
import { MinecraftLink, bindLinkButton } from '../minecraft/minecraftLink.js';
import { syncConstructor } from '../minecraft/constructorSync.js';
import { BLOCKS } from './materials.js';
import { CreationStore } from '../storage/creations.js';
import { initCreations } from '../storage/creationsUI.js';

const stage = createStage(document.getElementById('viewport'));
const world = new World();
const history = new History(world);
const editor = new Editor(world);
const voxels = new VoxelRenderer(stage.scene, world);
const cursor = new BlockCursor(stage.scene);
const mouse = new MouseController({ stage, voxels, editor, world, cursor });

function toast(message) {
  document.getElementById('vb-toast-body').textContent = message;
  window.bootstrap.Toast.getOrCreateInstance(document.getElementById('vb-toast')).show();
}

initLibrary({
  editor,
  container: document.getElementById('block-library'),
  searchInput: document.getElementById('library-search'),
  emptyMessage: document.getElementById('library-empty'),
});
initHud({ world, history, editor, mouse, toast });

// ---------- DLC Minecraft: sincronización en vivo con el mundo de Minecraft ----------
const minecraft = new MinecraftLink({ client: 'constructor' });
bindLinkButton(document.getElementById('btn-minecraft'), minecraft, { toast });
syncConstructor({ world, link: minecraft, toast });

// ---------- Guardar y abrir construcciones (localStorage) ----------
const knownBlocks = new Set(BLOCKS.map((block) => block.id));
const creations = new CreationStore('bloques');
initCreations({
  store: creations,
  noun: 'bloques',
  saveButton: document.getElementById('btn-save'),
  openButton: document.getElementById('btn-open'),
  watch: world,
  isEmpty: () => world.count === 0,
  // Cada bloque se guarda como [x, y, z, material]: es más corto que un objeto (ocupa menos espacio).
  getData() {
    const blocks = [];
    world.forEach((x, y, z, block) => blocks.push([x, y, z, block]));
    return blocks;
  },
  loadData(blocks) {
    // Un solo cambio: quitar lo que sobra y poner lo guardado (así un Ctrl+Z lo deshace todo junto).
    const target = new Map();
    for (const [x, y, z, block] of blocks) {
      if (knownBlocks.has(block) && world.inBounds(x, y, z)) target.set(`${x},${y},${z}`, { x, y, z, block });
    }
    const changes = [];
    world.forEach((x, y, z) => { if (!target.has(`${x},${y},${z}`)) changes.push({ x, y, z, block: null }); });
    changes.push(...target.values());
    world.apply(changes);
    return target.size;
  },
  summarize: () => `${world.count} ${world.count === 1 ? 'bloque' : 'bloques'}`,
  stage,
  toast,
});

// Acceso desde la consola del navegador para depurar y hacer pruebas.
window.VirtualBuilder = { stage, world, history, editor, voxels, mouse, minecraft, creations };

// El mundo 3D ya se dibujó: se puede cerrar la pantalla de carga.
let firstFrame = true;
stage.onFrame(() => {
  if (!firstFrame) return;
  firstFrame = false;
  window.VBLoader?.done();
});
