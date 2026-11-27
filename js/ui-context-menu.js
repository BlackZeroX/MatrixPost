/**
 * MatrixPost — Menú Contextual (Clic Secundario)
 * Autor: Ortega Avila, Miguel Angel
 */

let menuEl = null;

function ensureMenu() {
  if (menuEl) return menuEl;
  menuEl = document.createElement('div');
  menuEl.className = 'ctx-menu hidden';
  menuEl.setAttribute('role', 'menu');
  document.body.appendChild(menuEl);

  document.addEventListener('click', (e) => {
    if (!menuEl.contains(e.target)) hideContextMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideContextMenu();
  });
  window.addEventListener('resize', hideContextMenu);
  window.addEventListener('blur', hideContextMenu);
  return menuEl;
}

export function hideContextMenu() {
  if (menuEl) menuEl.classList.add('hidden');
}

/**
 * Muestra el menú contextual ajustado a los bordes de la ventana.
 * items: [{ label, shortcut?, danger?, disabled?, separator?, onClick }]
 */
export function showContextMenu(event, items = []) {
  event.preventDefault();
  event.stopPropagation();

  const validItems = items.filter(Boolean);
  if (!validItems.length) return;

  const menu = ensureMenu();
  menu.innerHTML = '';

  validItems.forEach((item) => {
    if (item.separator) {
      const sep = document.createElement('div');
      sep.className = 'ctx-sep';
      menu.appendChild(sep);
      return;
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ctx-item${item.danger ? ' ctx-danger' : ''}`;
    btn.disabled = Boolean(item.disabled);

    const lbl = document.createElement('span');
    lbl.textContent = item.label;
    btn.appendChild(lbl);

    if (item.shortcut) {
      const sc = document.createElement('span');
      sc.className = 'ctx-shortcut';
      sc.textContent = item.shortcut;
      btn.appendChild(sc);
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      hideContextMenu();
      item.onClick?.();
    });

    menu.appendChild(btn);
  });

  menu.classList.remove('hidden');
  menu.style.left = '0px';
  menu.style.top = '0px';

  const rect = menu.getBoundingClientRect();
  const x = Math.min(event.clientX, window.innerWidth - rect.width - 8);
  const y = Math.min(event.clientY, window.innerHeight - rect.height - 8);

  menu.style.left = `${Math.max(8, x)}px`;
  menu.style.top = `${Math.max(8, y)}px`;
}