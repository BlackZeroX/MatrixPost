/**
 * MatrixPost — Popups Personalizados (Confirm, Prompt y Alert estilo Matrix)
 * Autor: Ortega Avila, Miguel Angel
 */

function createDialog({
  title = 'MatrixPost',
  message = '',
  mode = 'confirm',
  defaultValue = '',
  placeholder = '',
  confirmText = 'Aceptar',
  cancelText = 'Cancelar',
  danger = false
} = {}) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    const box = document.createElement('div');
    box.className = `dialog-box${danger ? ' dialog-danger' : ''}`;

    const header = document.createElement('div');
    header.className = 'dialog-header';

    const titleEl = document.createElement('span');
    titleEl.className = 'dialog-title';
    titleEl.textContent = `> ${title}`;

    const btnX = document.createElement('button');
    btnX.type = 'button';
    btnX.className = 'btn btn-xs btn-danger';
    btnX.textContent = 'X';

    header.append(titleEl, btnX);

    const body = document.createElement('div');
    body.className = 'dialog-body';

    const msgEl = document.createElement('p');
    msgEl.className = 'dialog-message';
    msgEl.textContent = message;
    body.appendChild(msgEl);

    let inputEl = null;
    if (mode === 'prompt') {
      inputEl = document.createElement('input');
      inputEl.type = 'text';
      inputEl.className = 'input-text dialog-input';
      inputEl.value = defaultValue ?? '';
      inputEl.placeholder = placeholder || '';
      body.appendChild(inputEl);
    }

    const footer = document.createElement('div');
    footer.className = 'dialog-footer';

    const finish = (result) => {
      window.removeEventListener('keydown', onKeyDown, true);
      overlay.remove();
      resolve(result);
    };

    const cancelVal = mode === 'prompt' ? null : (mode === 'confirm' ? false : undefined);
    const confirmAction = () => {
      if (mode === 'prompt') finish(inputEl.value);
      else if (mode === 'confirm') finish(true);
      else finish();
    };

    if (mode !== 'alert') {
      const btnCancel = document.createElement('button');
      btnCancel.type = 'button';
      btnCancel.className = 'btn btn-sm';
      btnCancel.textContent = cancelText;
      btnCancel.addEventListener('click', () => finish(cancelVal));
      footer.appendChild(btnCancel);
    }

    const btnOk = document.createElement('button');
    btnOk.type = 'button';
    btnOk.className = `btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`;
    btnOk.textContent = confirmText;
    btnOk.addEventListener('click', confirmAction);
    footer.appendChild(btnOk);

    btnX.addEventListener('click', () => finish(cancelVal));
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) finish(cancelVal);
    });

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(cancelVal);
      } else if (e.key === 'Enter' && (mode === 'prompt' || document.activeElement === btnOk || document.activeElement === document.body)) {
        e.preventDefault();
        e.stopPropagation();
        confirmAction();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    box.append(header, body, footer);
    overlay.appendChild(box);
    document.body.appendChild(overlay);

    requestAnimationFrame(() => {
      if (inputEl) {
        inputEl.focus();
        inputEl.select();
      } else {
        btnOk.focus();
      }
    });
  });
}

export function matrixConfirm(message, options = {}) {
  return createDialog({
    title: options.title || 'Confirmación',
    message,
    mode: 'confirm',
    confirmText: options.confirmText || (options.danger ? 'Eliminar' : 'Confirmar'),
    cancelText: options.cancelText || 'Cancelar',
    danger: Boolean(options.danger)
  });
}

export function matrixPrompt(message, defaultValue = '', options = {}) {
  return createDialog({
    title: options.title || 'Ingresar valor',
    message,
    mode: 'prompt',
    defaultValue,
    placeholder: options.placeholder || '',
    confirmText: options.confirmText || 'Aceptar',
    cancelText: options.cancelText || 'Cancelar',
    danger: false
  });
}

export function matrixAlert(message, options = {}) {
  return createDialog({
    title: options.title || 'Aviso',
    message,
    mode: 'alert',
    confirmText: options.confirmText || 'Entendido',
    danger: Boolean(options.danger)
  });
}