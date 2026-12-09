// DLC Minecraft: conexión entre la página y el plugin de Minecraft por WebSocket.
//
//   Página  ──WebSocket──►  plugin VirtualBuilder (servidor Paper 1.20.1, ws://localhost:8765)
//
// Un WebSocket es una conexión que queda abierta en los dos sentidos: la página puede mandar mensajes
// cuando quiera y Minecraft también (por ejemplo, cuando un jugador rompe un bloque).
// Los mensajes son texto JSON con un campo "type" (ver dlc-minecraft/src/virtualbuilder/VirtualBuilderPlugin.java).
//
// Eventos que emite MinecraftLink:
//   'statechange'  cambió el estado: 'off' (apagado) · 'connecting' (buscando) · 'online' (conectado)
//   'status'       info de Minecraft: { zone, zoneId, size: [x, y, z], players, pages }
//   'block'        un jugador puso o rompió un bloque en la zona: { x, y, z, block, player }
//   'done'         Minecraft terminó de construir: { action, count, skipped }
//   'error'        Minecraft avisa de un problema: { message }

const DEFAULT_URL = 'ws://localhost:8765';
const RETRY_MS = 3000; // si Minecraft no está encendido, se reintenta cada 3 s

export class MinecraftLink extends EventTarget {
  constructor({ client, url = DEFAULT_URL }) {
    super();
    this.client = client; // 'constructor' o 'taller': así el plugin sabe quién se conectó
    this.url = url;
    this.socket = null;
    this.state = 'off';
    this.status = null;
    this.wanted = false; // ¿el usuario quiere estar conectado? (para reintentar solo en ese caso)
  }

  get online() { return this.state === 'online'; }
  get zoneReady() { return this.online && Boolean(this.status?.zone); }

  connect() {
    this.wanted = true;
    if (!this.socket) this.open();
  }

  disconnect() {
    this.wanted = false;
    clearTimeout(this.retryTimer);
    const socket = this.socket;
    this.socket = null;
    this.status = null;
    socket?.close();
    this.setState('off');
  }

  /** Envía un mensaje (objeto) como JSON. Devuelve false si no hay conexión. */
  send(message) {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  open() {
    this.setState('connecting');
    const socket = new WebSocket(this.url);
    this.socket = socket;

    socket.addEventListener('open', () => {
      this.setState('online');
      this.send({ type: 'hello', client: this.client });
    });

    socket.addEventListener('message', (event) => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'status') this.status = message;
      this.dispatchEvent(new CustomEvent(message.type, { detail: message }));
    });

    // 'close' llega tanto si se cortó la conexión como si nunca se pudo abrir (Minecraft apagado).
    socket.addEventListener('close', () => {
      if (this.socket !== socket) return; // ya se reemplazó o se desconectó a propósito
      this.socket = null;
      this.status = null;
      if (this.wanted) {
        this.setState('connecting');
        this.retryTimer = setTimeout(() => { if (this.wanted && !this.socket) this.open(); }, RETRY_MS);
      } else {
        this.setState('off');
      }
    });
  }

  setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

/**
 * Conecta un botón de la barra con la conexión: muestra el estado con un punto de color
 * (gris = apagado, amarillo = buscando, naranja = falta la zona, verde = listo) y conecta o desconecta al hacer clic.
 */
export function bindLinkButton(button, link, { toast } = {}) {
  const label = button.querySelector('.vb-mc-label');
  let wasOnline = false;

  const render = () => {
    const state = link.state === 'online' && !link.status?.zone ? 'nozone' : link.state;
    button.dataset.mc = state;
    button.setAttribute('aria-pressed', String(link.state !== 'off'));
    const texts = {
      off: ['Minecraft', 'Conectar con Minecraft (DLC)'],
      connecting: ['Buscando…', 'Buscando el servidor de Minecraft (¿está encendido?). Clic para cancelar.'],
      nozone: ['Sin zona', 'Conectado. En Minecraft escribe /vb zona para elegir dónde construir.'],
      online: ['Minecraft', 'Conectado con Minecraft. Clic para desconectar.'],
    };
    const [text, title] = texts[state];
    label.textContent = text;
    button.title = title;
  };

  button.addEventListener('click', () => {
    if (link.state === 'off') {
      link.connect();
      toast?.('Buscando el servidor de Minecraft… (enciéndelo con iniciar.bat)');
    } else {
      link.disconnect();
    }
  });
  link.addEventListener('statechange', () => {
    if (link.online && !wasOnline) toast?.('¡Conectado con Minecraft!');
    if (!link.online && wasOnline && link.wanted) toast?.('Se perdió la conexión con Minecraft. Reintentando…');
    wasOnline = link.online;
    render();
  });
  link.addEventListener('status', (event) => {
    if (!event.detail.zone) toast?.('En Minecraft escribe /vb zona para elegir dónde aparecerán las construcciones.');
    render();
  });
  link.addEventListener('error', (event) => toast?.(`Minecraft: ${event.detail.message}`));
  render();
}
