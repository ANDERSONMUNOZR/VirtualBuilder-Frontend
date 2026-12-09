// Ventanas (modales de Bootstrap) para "Guardar" y "Mis creaciones". Las usan el taller y el modo bloques:
// cada página le dice CÓMO obtener sus datos (getData) y CÓMO volver a armarlos (loadData).
//
// Los nombres que escribe el usuario se muestran con textContent (nunca con innerHTML): así, si alguien escribe
// algo como "<b>hola</b>", se ve tal cual y no se convierte en HTML.

import { captureThumbnail } from './creations.js';

const $html = (markup) => {
  const template = document.createElement('template');
  template.innerHTML = markup.trim();
  return template.content.firstElementChild;
};

/**
 * @param {object} options
 *   store        CreationStore de esta página
 *   noun         'figuras' o 'bloques' (para los mensajes)
 *   saveButton / openButton   botones de la página
 *   watch        objeto que emite 'change' cuando la creación cambia (workshop o world)
 *   isEmpty()    ¿no hay nada que guardar?
 *   getData()    datos para guardar (se convertirán a JSON)
 *   loadData(d)  vuelve a armar una creación guardada; devuelve cuántas piezas cargó
 *   summarize()  texto corto, por ejemplo "8 figuras · 30 u³"
 *   stage        { renderer, scene, camera } para la miniatura
 *   toast(msg)   aviso
 */
export function initCreations({ store, noun, saveButton, openButton, watch, isEmpty, getData, loadData, summarize, stage, toast }) {
  const saveModal = $html(`
    <div class="modal fade" tabindex="-1" aria-labelledby="save-modal-title" aria-hidden="true">
      <div class="modal-dialog modal-dialog-centered">
        <form class="modal-content vb-modal" novalidate>
          <div class="modal-header">
            <h2 class="modal-title fs-5" id="save-modal-title"><i class="bi bi-floppy"></i> Guardar creación</h2>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
          </div>
          <div class="modal-body">
            <label for="save-name" class="form-label">Nombre</label>
            <input id="save-name" class="form-control" maxlength="40" autocomplete="off" required>
            <div class="invalid-feedback">Escribe un nombre.</div>
            <p class="vb-muted small mt-2 mb-0" data-role="hint"></p>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
            <button type="submit" class="vb-btn vb-btn-sm"><i class="bi bi-floppy"></i> Guardar</button>
          </div>
        </form>
      </div>
    </div>`);

  const listModal = $html(`
    <div class="modal fade" tabindex="-1" aria-labelledby="list-modal-title" aria-hidden="true">
      <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg">
        <div class="modal-content vb-modal">
          <div class="modal-header">
            <h2 class="modal-title fs-5" id="list-modal-title"><i class="bi bi-folder2-open"></i> Mis creaciones</h2>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
          </div>
          <div class="modal-body">
            <p class="vb-muted small" data-role="info">Se guardan en este navegador (localStorage): siguen aquí aunque recargues la página o cierres Chrome.</p>
            <div class="vb-creations" data-role="grid"></div>
            <p class="vb-creations-empty" data-role="empty" hidden>
              <i class="bi bi-inbox"></i><br>Aún no has guardado nada. Arma algo y pulsa <strong>Guardar</strong>.
            </p>
          </div>
        </div>
      </div>
    </div>`);

  document.body.append(saveModal, listModal);
  const Modal = window.bootstrap.Modal;
  const form = saveModal.querySelector('form');
  const nameInput = saveModal.querySelector('#save-name');
  const hint = saveModal.querySelector('[data-role="hint"]');
  const grid = listModal.querySelector('[data-role="grid"]');
  const emptyMessage = listModal.querySelector('[data-role="empty"]');

  // ---------- Guardar ----------
  const updateHint = () => {
    const existing = nameInput.value.trim() && store.findByName(nameInput.value);
    hint.textContent = existing
      ? `Ya tienes una creación llamada "${existing.name}": se reemplazará.`
      : `Se guardará: ${summarize()}.`;
  };

  function openSave() {
    if (isEmpty()) { toast(`No hay ${noun} para guardar.`); return; }
    nameInput.value = `Mi creación ${store.list().length + 1}`;
    nameInput.classList.remove('is-invalid');
    updateHint();
    Modal.getOrCreateInstance(saveModal).show();
  }

  saveModal.addEventListener('shown.bs.modal', () => nameInput.select());
  nameInput.addEventListener('input', () => { nameInput.classList.remove('is-invalid'); updateHint(); });

  form.addEventListener('submit', (event) => {
    event.preventDefault(); // un formulario recargaría la página: aquí solo guardamos
    const name = nameInput.value.trim();
    if (!name) { nameInput.classList.add('is-invalid'); nameInput.focus(); return; }
    try {
      const { replaced } = store.save({ name, data: getData(), summary: summarize(), thumb: captureThumbnail(stage) });
      Modal.getOrCreateInstance(saveModal).hide();
      toast(replaced ? `Se actualizó "${name}".` : `Guardado "${name}". Lo encuentras en Mis creaciones.`);
    } catch {
      toast('No hay espacio en el navegador para guardar. Borra alguna creación vieja e inténtalo otra vez.');
    }
  });

  // ---------- Mis creaciones ----------
  function renderList() {
    const creations = store.list();
    grid.replaceChildren();
    emptyMessage.hidden = creations.length > 0;
    for (const creation of creations) grid.append(card(creation));
  }

  function card(creation) {
    const item = $html(`
      <article class="vb-creation">
        <div class="vb-creation-thumb"></div>
        <div class="vb-creation-body">
          <strong data-role="name"></strong>
          <small class="vb-muted" data-role="summary"></small>
          <small class="vb-muted" data-role="date"></small>
        </div>
        <div class="vb-creation-actions">
          <button type="button" class="vb-btn vb-btn-sm" data-role="open"><i class="bi bi-box-arrow-up-right"></i> Abrir</button>
          <button type="button" class="btn btn-outline-danger btn-sm" data-role="delete" title="Borrar" aria-label="Borrar ${noun}">
            <i class="bi bi-trash3"></i>
          </button>
        </div>
      </article>`);
    const thumb = item.querySelector('.vb-creation-thumb');
    if (creation.thumb) {
      const img = document.createElement('img');
      img.src = creation.thumb;
      img.alt = '';
      thumb.append(img);
    } else {
      thumb.innerHTML = '<i class="bi bi-image"></i>';
    }
    item.querySelector('[data-role="name"]').textContent = creation.name;
    item.querySelector('[data-role="summary"]').textContent = creation.summary ?? '';
    item.querySelector('[data-role="date"]').textContent = new Date(creation.savedAt)
      .toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' });

    item.querySelector('[data-role="open"]').addEventListener('click', () => {
      const loaded = loadData(store.get(creation.id)?.data ?? []);
      Modal.getOrCreateInstance(listModal).hide();
      toast(`Se abrió "${creation.name}" (${loaded} ${noun}). Si querías lo anterior, usa Deshacer (Ctrl+Z).`);
    });

    // Borrar pide confirmación con un segundo clic (el botón cambia a "¿Borrar?")
    const deleteButton = item.querySelector('[data-role="delete"]');
    deleteButton.addEventListener('click', () => {
      if (!deleteButton.dataset.confirm) {
        deleteButton.dataset.confirm = '1';
        deleteButton.innerHTML = '¿Borrar?';
        setTimeout(() => { delete deleteButton.dataset.confirm; deleteButton.innerHTML = '<i class="bi bi-trash3"></i>'; }, 3000);
        return;
      }
      store.remove(creation.id);
      renderList();
      toast(`Se borró "${creation.name}".`);
    });
    return item;
  }

  function openList() {
    renderList();
    Modal.getOrCreateInstance(listModal).show();
  }

  // ---------- Botones y atajo ----------
  saveButton.addEventListener('click', openSave);
  openButton.addEventListener('click', openList);
  const syncButtons = () => { saveButton.disabled = isEmpty(); };
  watch.addEventListener('change', syncButtons);
  syncButtons();

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault(); // si no, Chrome intentaría guardar la página web
      if (!document.querySelector('.modal.show')) openSave();
    }
  });

  return { openSave, openList };
}
