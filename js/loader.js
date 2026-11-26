// Pantalla de carga de VirtualBuilder.
// Se incluye en el <head> SIN "defer" para que actúe antes de que se vea la página.
//
// Configuración desde la etiqueta <html>:
//   data-loader="intro"   -> portada: se muestra solo la primera vez por sesión y termina cuando la página cargó.
//   data-loader="manual"  -> constructor: espera a que el código llame a window.VBLoader.done().
//   data-loader-text="…"  -> texto de estado (por ejemplo "Cargando mundo 3D").
//
// Al terminar dispara el evento 'vb:loaded' en window.

(function () {
  const root = document.documentElement;
  const mode = root.dataset.loader || 'intro';
  const statusText = root.dataset.loaderText || 'Cargando';
  const SESSION_KEY = 'vb-intro-seen';
  const MIN_DURATION = mode === 'intro' ? 2300 : 900; // milisegundos
  const FALLBACK_TIMEOUT = 10000; // por si algo falla, nunca quedarse atascado

  let ready = false;
  let finished = false;
  let shown = 0;   // progreso que se dibuja (0 a 1)
  let target = 0;  // progreso informado por la página
  let loader, pctEl, barEl;
  const start = performance.now();

  window.VBLoader = {
    progress(value) { target = Math.max(target, Math.min(0.95, value)); },
    done() { ready = true; },
    get finished() { return finished; },
  };

  // En la portada, la intro se muestra solo una vez por sesión del navegador.
  if (mode === 'intro') {
    let seen = false;
    try { seen = sessionStorage.getItem(SESSION_KEY) === '1'; } catch (error) { /* almacenamiento bloqueado */ }
    if (seen) {
      finished = true;
      window.addEventListener('DOMContentLoaded', () => window.dispatchEvent(new Event('vb:loaded')));
      return;
    }
  }

  root.classList.add('vb-is-loading');

  // --- Cubo isométrico de 3x3x3 bloques, dibujado con SVG ---
  function buildCube() {
    const a = 12;  // mitad del ancho de un bloque
    const h = 14;  // altura de un bloque
    const cubes = [];
    for (let y = 0; y < 3; y++) {
      for (let z = 0; z < 3; z++) {
        for (let x = 0; x < 3; x++) cubes.push({ x, y, z });
      }
    }
    // Orden de dibujo: de abajo hacia arriba y de atrás hacia adelante (los de adelante tapan a los de atrás).
    cubes.sort((p, q) => p.y - q.y || (p.x + p.z) - (q.x + q.z) || p.x - q.x);

    const polygons = cubes.map(({ x, y, z }, i) => {
      const px = (x - z) * a;
      const py = (x + z) * (a / 2) - y * h;
      const pts = (list) => list.map(([dx, dy]) => `${px + dx},${py + dy}`).join(' ');
      return `<g class="vb-vox" style="--i:${i}">
        <polygon class="top" points="${pts([[0, -a / 2], [a, 0], [0, a / 2], [-a, 0]])}"/>
        <polygon class="left" points="${pts([[-a, 0], [0, a / 2], [0, a / 2 + h], [-a, h]])}"/>
        <polygon class="right" points="${pts([[0, a / 2], [a, 0], [a, h], [0, a / 2 + h]])}"/>
      </g>`;
    });
    return `<svg class="vb-loader-cube" viewBox="-38 -36 76 82" aria-hidden="true">${polygons.join('')}</svg>`;
  }

  function mount() {
    const word = 'VIRTUALBUILDER'.split('').map((letter, i) => `<span style="--i:${i}">${letter}</span>`).join('');
    loader = document.createElement('div');
    loader.className = 'vb-loader';
    loader.setAttribute('role', 'status');
    loader.setAttribute('aria-label', `${statusText}…`);
    if (mode === 'manual') loader.style.setProperty('--vb-step', '22ms');
    loader.innerHTML = `
      ${buildCube()}
      <div class="vb-loader-word" aria-hidden="true">${word}</div>
      <div class="vb-loader-meta"><span>${statusText}</span><span class="vb-loader-pct">000</span></div>
      <div class="vb-loader-bar"><span></span></div>
      <button type="button" class="vb-loader-skip">Saltar</button>`;
    document.body.prepend(loader);
    pctEl = loader.querySelector('.vb-loader-pct');
    barEl = loader.querySelector('.vb-loader-bar span');
    loader.querySelector('.vb-loader-skip').addEventListener('click', finish);
    requestAnimationFrame(tick);
  }

  function tick(now) {
    if (finished) return;
    const timeFraction = Math.min(1, (now - start) / MIN_DURATION);
    // Antes de estar listo nunca pasa del 90 %; después avanza hasta el 100 % respetando la duración mínima.
    const goal = ready ? timeFraction : Math.min(0.9, Math.max(target, timeFraction * 0.9));
    shown += (goal - shown) * 0.12;
    if (ready && timeFraction >= 1 && shown > 0.99) shown = 1;

    const percent = Math.round(shown * 100);
    pctEl.textContent = String(percent).padStart(3, '0');
    barEl.style.width = `${percent}%`;

    if (shown >= 1) finish();
    else requestAnimationFrame(tick);
  }

  function finish() {
    if (finished) return;
    finished = true;
    if (pctEl) pctEl.textContent = '100';
    if (barEl) barEl.style.width = '100%';
    if (mode === 'intro') {
      try { sessionStorage.setItem(SESSION_KEY, '1'); } catch (error) { /* sin almacenamiento: no pasa nada */ }
    }
    root.classList.remove('vb-is-loading');
    loader?.classList.add('is-done');
    setTimeout(() => loader?.remove(), 900);
    window.dispatchEvent(new Event('vb:loaded'));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();

  if (mode !== 'manual') window.addEventListener('load', () => window.VBLoader.done());
  setTimeout(() => window.VBLoader.done(), FALLBACK_TIMEOUT);
})();
