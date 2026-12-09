// Interfaz del taller: biblioteca de figuras, colores, barra de acciones, inspector (medidas, fórmula y giro),
// estadísticas, ejemplo y atajos de teclado.

import { SHAPES, COLORS, fmt, paramsOf, volumeOf } from './shapes.js';
import { truck } from './examples.js';

const $ = (selector) => document.querySelector(selector);

export function initWorkshopUI({ workshop, history, editor, toast }) {
  // ---------- Biblioteca de figuras ----------
  const library = $('#shape-library');
  for (const [type, def] of Object.entries(SHAPES)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'vb-shape';
    button.dataset.type = type;
    button.title = `Tomar ${def.name.toLowerCase()}: luego haz clic en el tablero o en la cara de otra figura`;
    button.innerHTML = `${def.icon}<span>${def.name}</span>`;
    // Como en Minecraft: elegir la figura la deja "en la mano"; se coloca con clic donde apuntes.
    button.addEventListener('click', () => editor.setPlacing(type));
    library.appendChild(button);
  }
  const placeHint = $('#place-hint');
  const syncPlacing = () => {
    library.querySelectorAll('.vb-shape').forEach((b) => b.classList.toggle('is-armed', b.dataset.type === editor.placingType));
    placeHint.hidden = !editor.placingType;
    if (editor.placingType) $('#place-hint-name').textContent = SHAPES[editor.placingType].name;
  };

  // ---------- Colores ----------
  const palette = $('#color-palette');
  for (const color of COLORS) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'vb-color';
    swatch.style.background = color.id;
    swatch.title = color.name;
    swatch.setAttribute('role', 'radio');
    swatch.setAttribute('aria-label', color.name);
    swatch.dataset.color = color.id;
    swatch.addEventListener('click', () => editor.setColor(color.id));
    palette.appendChild(swatch);
  }
  const syncPalette = () => {
    const active = editor.selected?.color ?? editor.color;
    palette.querySelectorAll('.vb-color').forEach((s) => s.setAttribute('aria-checked', String(s.dataset.color === active)));
  };

  // ---------- Barra de acciones ----------
  const duplicateButton = $('#btn-duplicate');
  const deleteButton = $('#btn-delete');
  const undoButton = $('#btn-undo');
  const redoButton = $('#btn-redo');
  const snapButton = $('#btn-snap');
  duplicateButton.addEventListener('click', () => editor.duplicate());
  deleteButton.addEventListener('click', () => editor.removeSelected());
  undoButton.addEventListener('click', () => history.undo());
  redoButton.addEventListener('click', () => history.redo());
  snapButton.addEventListener('click', () => editor.setSnap(!editor.snap));
  const stackButton = $('#btn-stack');
  stackButton.addEventListener('click', () => editor.setFaceSnap(!editor.faceSnap));
  // Subir / bajar la figura seleccionada medio cuadro (también: RePág / AvPág o Shift + arrastrar)
  document.querySelectorAll('[data-move]').forEach((button) => {
    button.addEventListener('click', () => editor.nudge(0, button.dataset.move === 'up' ? 0.5 : -0.5, 0));
  });

  const syncHistory = () => {
    undoButton.disabled = !history.canUndo;
    redoButton.disabled = !history.canRedo;
  };
  history.addEventListener('change', syncHistory);

  // ---------- Inspector ----------
  const inspector = $('#inspector');
  const inspectorEmpty = $('#inspector-empty');
  const paramsBox = $('#inspector-params');
  const rotationBox = $('#inspector-rotation');
  let builtFor = null; // id de la figura para la que se construyeron los controles
  let pending = null;  // estado "antes" mientras se mueve un control deslizante

  /** Control deslizante. onInput recibe el valor; el historial guarda un solo paso al soltarlo. */
  function slider({ label, min, max, step, value, unit, onInput }) {
    const wrapper = document.createElement('div');
    wrapper.className = 'vb-param';
    const id = `param-${Math.random().toString(36).slice(2, 8)}`;
    wrapper.innerHTML = `
      <div class="vb-param-head"><label for="${id}">${label}</label><output for="${id}"></output></div>
      <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}">`;
    const input = wrapper.querySelector('input');
    const output = wrapper.querySelector('output');
    const show = (v) => { output.textContent = `${fmt(Number(v))} ${unit}`; };
    show(value);
    input.addEventListener('input', () => {
      if (!pending) pending = editor.selected;
      show(input.value);
      onInput(Number(input.value));
    });
    input.addEventListener('change', () => {
      if (pending) history.record([{ id: pending.id, before: pending, after: workshop.get(pending.id) }]);
      pending = null;
    });
    wrapper.update = (v) => { if (document.activeElement !== input) input.value = v; show(v); };
    return wrapper;
  }

  function buildInspector(shape) {
    builtFor = shape.id;
    const def = SHAPES[shape.type];
    $('#inspector-name').textContent = def.name;
    paramsBox.replaceChildren();
    rotationBox.replaceChildren();
    const params = paramsOf(shape);

    for (const p of def.params) {
      const control = slider({
        label: `${p.label} (${p.symbol})`, min: p.min, max: p.max, step: p.step, value: params[p.key], unit: 'u',
        onInput: (value) => {
          const current = editor.selected;
          workshop.apply([{ id: current.id, shape: editor.shapeWithParam(current, p.key, value) }], { recordable: false });
        },
      });
      control.dataset.key = p.key;
      paramsBox.appendChild(control);
    }
    for (const axis of ['x', 'y', 'z']) {
      const control = slider({
        label: `Eje ${axis.toUpperCase()}`, min: 0, max: 345, step: 15, value: shape.rotation[axis], unit: '°',
        onInput: (value) => {
          const current = editor.selected;
          const rotated = { ...current, rotation: { ...current.rotation, [axis]: value } };
          workshop.apply([{ id: current.id, shape: editor.keepSupported(current, rotated) }], { recordable: false });
        },
      });
      control.dataset.axis = axis;
      rotationBox.appendChild(control);
    }
  }

  function syncInspector() {
    const shape = editor.selected;
    inspector.hidden = !shape;
    inspectorEmpty.hidden = Boolean(shape);
    duplicateButton.disabled = !shape;
    deleteButton.disabled = !shape;
    if (!shape) { builtFor = null; return; }
    if (builtFor !== shape.id) buildInspector(shape);

    const params = paramsOf(shape);
    paramsBox.querySelectorAll('.vb-param').forEach((c) => c.update(params[c.dataset.key]));
    rotationBox.querySelectorAll('.vb-param').forEach((c) => c.update(shape.rotation[c.dataset.axis]));
    const def = SHAPES[shape.type];
    $('#inspector-formula').textContent = def.formula(params);
    $('#inspector-volume').textContent = `= ${fmt(volumeOf(shape))} u³`;
    const p = shape.position;
    $('#inspector-position').textContent = `X ${fmt(p.x)} · Y ${fmt(p.y)} · Z ${fmt(p.z)}`;
  }

  // ---------- Estadísticas ----------
  const syncStats = () => {
    const shapes = workshop.all();
    $('#stat-count').textContent = shapes.length;
    $('#stat-volume').textContent = `${fmt(shapes.reduce((sum, s) => sum + volumeOf(s), 0))} u³`;
    $('#empty-hint').hidden = shapes.length > 0;
    $('#btn-clear').disabled = shapes.length === 0;
  };

  editor.addEventListener('statechange', () => {
    syncInspector();
    syncPalette();
    snapButton.classList.toggle('active', editor.snap);
    snapButton.setAttribute('aria-pressed', String(editor.snap));
    stackButton.classList.toggle('active', editor.faceSnap);
    stackButton.setAttribute('aria-pressed', String(editor.faceSnap));
    syncPlacing();
  });
  workshop.addEventListener('change', syncStats);

  // ---------- Limpiar y ejemplo ----------
  $('#btn-clear-confirm').addEventListener('click', () => {
    const removed = workshop.clear().length;
    toast(`Se quitaron ${removed} figuras. Puedes recuperarlas con Deshacer (Ctrl+Z).`);
  });

  $('#btn-example-truck').addEventListener('click', () => {
    // Todo el ejemplo entra como un solo paso: un Ctrl+Z lo quita completo.
    const changes = workshop.all().map((s) => ({ id: s.id, shape: null }));
    for (const shape of truck()) changes.push({ id: workshop.createId(), shape });
    workshop.apply(changes);
    editor.select(null);
    toast('Camión armado con 10 figuras: 5 prismas, 1 semiesfera y 4 cilindros.');
  });

  // ---------- Teclado ----------
  document.addEventListener('keydown', (event) => {
    if (event.target.closest?.('input, textarea, select, [contenteditable]')) return;
    const key = event.key;
    const ctrl = event.ctrlKey || event.metaKey;
    const lower = key.toLowerCase();

    if (ctrl && lower === 'z') { event.preventDefault(); event.shiftKey ? history.redo() : history.undo(); return; }
    if (ctrl && lower === 'y') { event.preventDefault(); history.redo(); return; }
    if (ctrl && lower === 'd') { event.preventDefault(); editor.duplicate(); return; }
    if (lower === 'g' && !ctrl) { editor.setSnap(!editor.snap); return; }
    if (lower === 'h' && !ctrl) { editor.setFaceSnap(!editor.faceSnap); return; }
    if (key === 'Escape') { editor.setPlacing(null); editor.select(null); return; }
    if (!editor.selected) return;

    const step = event.shiftKey ? 0.25 : 0.5;
    const moves = {
      ArrowLeft: [-step, 0, 0], ArrowRight: [step, 0, 0], ArrowUp: [0, 0, -step], ArrowDown: [0, 0, step],
      PageUp: [0, step, 0], PageDown: [0, -step, 0],
    };
    if (moves[key]) { event.preventDefault(); editor.nudge(...moves[key]); }
    else if (key === 'Delete' || key === 'Backspace') { event.preventDefault(); editor.removeSelected(); }
    else if (lower === 'r') editor.rotate('y', event.shiftKey ? -15 : 15);
    else if (key === '+' || key === '=') editor.scale(1.1);
    else if (key === '-') editor.scale(1 / 1.1);
  });

  syncHistory();
  syncStats();
  syncInspector();
  syncPalette();
}
