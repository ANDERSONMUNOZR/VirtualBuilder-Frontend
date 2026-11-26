// Portada: barra de navegación que se oscurece al bajar, aparición de secciones al hacer scroll
// y escena 3D de fondo.

import { createHero } from './hero.js';

const root = document.documentElement;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// --- Navegación: transparente arriba, oscura al bajar ---
const navbar = document.querySelector('.vb-navbar-overlay');
const updateNavbar = () => navbar.classList.toggle('is-scrolled', window.scrollY > 40);
window.addEventListener('scroll', updateNavbar, { passive: true });
updateNavbar();

// --- Secciones que aparecen al entrar en pantalla ---
root.classList.add('js-reveal');
const revealables = [...document.querySelectorAll('.vb-reveal')];
const reveal = (element) => {
  element.classList.add('is-visible');
  revealObserver.unobserve(element);
};
const revealObserver = new IntersectionObserver(
  (entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    // Mostrar lo que entró en pantalla y también lo que quedó arriba (por si se saltó con la tecla Fin).
    for (const element of revealables) {
      if (element.getBoundingClientRect().top < window.innerHeight) reveal(element);
    }
  },
  { threshold: 0.15 },
);
revealables.forEach((element) => revealObserver.observe(element));

// --- Escena 3D ---
let hero = null;
try {
  hero = createHero(document.getElementById('hero-canvas'), { reducedMotion });
} catch (error) {
  // Sin WebGL la portada sigue funcionando: solo queda el fondo negro.
  console.warn('No se pudo iniciar la escena 3D de la portada:', error);
}

// --- Cuando termina la pantalla de carga: entra el texto y se arman los bloques ---
function start() {
  document.body.classList.add('vb-ready');
  hero?.play();
}
if (window.VBLoader?.finished) start();
else window.addEventListener('vb:loaded', start, { once: true });
