// Guardar y recuperar creaciones con localStorage (funcionalidad 4 del proyecto).
//
// ¿Qué es localStorage? Un pequeño "cajón" del navegador que guarda datos en esta computadora y en este sitio
// (http://localhost:8080). Los datos NO se borran al recargar la página ni al cerrar Chrome.
// Solo guarda TEXTO: por eso cada lista se convierte a texto JSON con JSON.stringify() al guardar y se vuelve
// a convertir en objetos con JSON.parse() al leer.
//
// Cada modo tiene su propio cajón (clave):
//   'vb-creaciones-taller'   -> figuras del taller
//   'vb-creaciones-bloques'  -> bloques del constructor
// Y cada creación es: { id, name, savedAt, summary, thumb (miniatura), data (las figuras o los bloques) }

const PREFIX = 'vb-creaciones-';

export class CreationStore {
  constructor(mode) {
    this.key = PREFIX + mode;
  }

  /** Todas las creaciones guardadas, la más reciente primero. */
  list() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.key) ?? '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return []; // si el texto guardado está dañado, se empieza con la lista vacía
    }
  }

  get(id) {
    return this.list().find((creation) => creation.id === id) ?? null;
  }

  /** ¿Ya hay una creación con este nombre? (sin importar mayúsculas) */
  findByName(name) {
    const wanted = name.trim().toLowerCase();
    return this.list().find((creation) => creation.name.toLowerCase() === wanted) ?? null;
  }

  /**
   * Guarda una creación. Si ya existe una con el mismo nombre, la reemplaza.
   * Devuelve { creation, replaced }. Si el navegador no tiene espacio, lanza un error.
   */
  save({ name, data, summary, thumb = null }) {
    const list = this.list();
    const existing = this.findByName(name);
    const creation = {
      id: existing?.id ?? `c${Date.now()}`,
      name: name.trim(),
      savedAt: new Date().toISOString(),
      summary,
      thumb,
      data,
    };
    const updated = [creation, ...list.filter((item) => item.id !== creation.id)];
    try {
      this.write(updated);
    } catch (error) {
      // localStorage tiene un límite (unos 5 MB). Si no alcanza, se intenta guardar sin la miniatura.
      if (!thumb) throw error;
      creation.thumb = null;
      this.write(updated);
    }
    return { creation, replaced: Boolean(existing) };
  }

  remove(id) {
    this.write(this.list().filter((creation) => creation.id !== id));
  }

  write(list) {
    localStorage.setItem(this.key, JSON.stringify(list));
  }
}

/**
 * Foto pequeña de la escena 3D para la lista de "Mis creaciones".
 * Se dibuja un fotograma y se copia en un lienzo de 240×150 como imagen JPG (texto "data:image/jpeg;base64,...").
 */
export function captureThumbnail({ renderer, scene, camera }, width = 240, height = 150) {
  try {
    renderer.render(scene, camera); // dibujar justo antes de copiar (si no, el lienzo podría estar vacío)
    const source = renderer.domElement;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    // Recortar al centro para mantener la proporción 240:150
    const scale = Math.min(source.width / width, source.height / height);
    const sw = width * scale;
    const sh = height * scale;
    context.drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.75);
  } catch {
    return null; // sin miniatura no pasa nada
  }
}
