// Sincronización EN VIVO entre el modo bloques (constructor) y Minecraft, en los dos sentidos.
//
//   Web -> Minecraft:  cada cambio del mundo (evento 'change') se manda como {"type":"set", ...}
//   Minecraft -> Web:  cada bloque que un jugador pone o rompe en la zona llega como {"type":"block", ...}
//                      y se aplica con source 'minecraft'.
//
// ¿Cómo se evita el "eco infinito"? Si un cambio vino de Minecraft (source === 'minecraft') NO se reenvía.
// Y Minecraft solo avisa de lo que hacen los jugadores, no de los bloques que pone la web.
//
// El tablero de la web (32×32×32) queda centrado dentro de la zona de Minecraft (48×40×48).

import { BLOCKS } from '../constructor/materials.js';

const FALLBACK = 'stone'; // bloque de la web para lo que se ponga en Minecraft y no exista en la biblioteca

export function syncConstructor({ world, link, toast }) {
  const toMinecraft = new Map(BLOCKS.map((b) => [b.id, b.mc]));
  const fromMinecraft = new Map(BLOCKS.map((b) => [b.mc, b.id]));
  let offset = null;    // desplazamiento web -> zona (null = sin zona o sin conexión)
  let zoneId = null;    // si cambia (el jugador usó /vb zona otra vez), se reenvía todo

  const mcBlock = (id) => toMinecraft.get(id) ?? 'minecraft:stone';

  /** Manda TODA la construcción (al conectarse o al cambiar de zona): la web manda. */
  function sendAll() {
    const blocks = [];
    world.forEach((x, y, z, id) => blocks.push([x + offset.x, y + offset.y, z + offset.z, mcBlock(id)]));
    link.send({ type: 'replace', blocks });
    toast?.(blocks.length
      ? `Enviando tu construcción a Minecraft (${blocks.length} bloques)…`
      : 'Conectado: lo que construyas aparecerá en Minecraft, y lo que hagas allá aparecerá aquí.');
  }

  link.addEventListener('status', ({ detail }) => {
    if (!detail.zone) { offset = null; zoneId = null; return; }
    offset = {
      x: Math.floor((detail.size[0] - world.size.x) / 2),
      y: 0,
      z: Math.floor((detail.size[2] - world.size.z) / 2),
    };
    if (detail.zoneId !== zoneId) {
      zoneId = detail.zoneId;
      sendAll();
    }
  });
  link.addEventListener('statechange', () => {
    if (!link.online) { offset = null; zoneId = null; }
  });

  // Web -> Minecraft
  world.addEventListener('change', ({ detail }) => {
    if (!offset || detail.source === 'minecraft') return; // lo que vino de Minecraft no se devuelve (sin eco)
    link.send({
      type: 'set',
      blocks: detail.diff.map((d) => [d.x + offset.x, d.y + offset.y, d.z + offset.z, d.after ? mcBlock(d.after) : null]),
    });
  });

  // Minecraft -> Web
  link.addEventListener('block', ({ detail }) => {
    if (!offset) return;
    const x = detail.x - offset.x;
    const y = detail.y - offset.y;
    const z = detail.z - offset.z;
    if (!world.inBounds(x, y, z)) return; // fuera del tablero de la web (en el borde de la zona)
    const id = detail.block ? (fromMinecraft.get(detail.block) ?? FALLBACK) : null;
    world.apply([{ x, y, z, block: id }], { source: 'minecraft', recordable: false });
  });
}
