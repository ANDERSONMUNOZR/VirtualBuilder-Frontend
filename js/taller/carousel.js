// Menú de figuras para los gestos: un botón pequeño en la esquina superior izquierda que se despliega.
// Cerrado ocupa muy poco y no estorba al mover las manos por el tablero.
//   Mano quieta sobre el botón "Figuras" -> se abre
//   Mano quieta sobre una figura          -> se agrega al tablero y el menú se cierra
//   La mano se va del menú un rato        -> se cierra solo
// Con el mouse: clic en "Figuras" abre/cierra y clic en una figura la agrega.
// ✌️ Deslizar dos dedos sigue cambiando la figura elegida (opcional).

import { SHAPES } from './shapes.js';

const CHOOSING_MS = 4000; // tiempo para colocar la figura con pinza después de deslizar

export class ShapeCarousel {
  constructor(element, editor) {
    this.element = element;
    this.editor = editor;
    this.types = Object.keys(SHAPES);
    this.index = 0;
    this.choosingUntil = 0;
    this.isOpen = false;

    this.toggle = document.createElement('button');
    this.toggle.type = 'button';
    this.toggle.className = 'vb-menu-toggle';
    this.toggle.setAttribute('aria-expanded', 'false');
    this.toggle.addEventListener('click', () => (this.isOpen ? this.close() : this.open()));

    this.panel = document.createElement('div');
    this.panel.className = 'vb-menu-panel';
    this.track = document.createElement('div');
    this.track.className = 'vb-carousel-track';
    this.items = this.types.map((type, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'vb-carousel-item';
      button.title = `Agregar ${SHAPES[type].name.toLowerCase()}`;
      button.setAttribute('aria-label', button.title);
      button.innerHTML = SHAPES[type].icon;
      button.addEventListener('click', () => this.add(i));
      this.track.appendChild(button);
      return button;
    });
    this.label = document.createElement('div');
    this.label.className = 'vb-carousel-label';
    this.panel.append(this.track, this.label);
    element.append(this.toggle, this.panel);
    this.render(0);
  }

  get type() {
    return this.types[this.index];
  }

  open() {
    this.isOpen = true;
    this.render(performance.now());
  }

  close() {
    this.isOpen = false;
    this.choosingUntil = 0;
    this.render(0);
  }

  /** Agrega la figura número i al tablero y cierra el menú. */
  add(index) {
    this.select(index);
    this.editor.addShape(this.type);
    this.close();
  }

  select(index) {
    this.index = (index + this.types.length) % this.types.length;
    this.render(performance.now());
  }

  /** Paso del deslizamiento con dos dedos: +1 siguiente, -1 anterior. */
  step(direction, now) {
    this.choosingUntil = now + CHOOSING_MS;
    this.select(this.index + direction);
  }

  isChoosing(now) {
    return now < this.choosingUntil;
  }

  indexOf(element) {
    return this.items.indexOf(element);
  }

  render(now) {
    const name = SHAPES[this.type].name;
    this.element.classList.toggle('is-open', this.isOpen);
    this.element.classList.toggle('is-choosing', this.isChoosing(now));
    this.toggle.setAttribute('aria-expanded', String(this.isOpen));
    this.toggle.title = this.isOpen ? 'Cerrar el menú de figuras' : 'Abrir el menú de figuras';
    this.toggle.innerHTML = this.isOpen
      ? '<i class="bi bi-x-lg"></i><span>Cerrar</span>'
      : `${SHAPES[this.type].icon}<span>Figuras</span>`;
    this.items.forEach((item, i) => item.classList.toggle('is-current', i === this.index));
    this.label.innerHTML = this.isChoosing(now)
      ? `<strong>${name}</strong>Haz pinza en el tablero para colocarla`
      : '<strong>Elige una figura</strong>Deja la mano quieta sobre ella';
  }

  /** Se llama en cada fotograma para cerrar el modo "elegir" cuando se acaba el tiempo. */
  tick(now) {
    if (this.isChoosing(now) !== this.element.classList.contains('is-choosing')) this.render(now);
  }
}
