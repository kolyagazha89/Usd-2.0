/* Explicit server flag only. Neither arbitrary failures nor an unavailable
 * network can create a planned-update state. No cookies, storage or tokens. */
(() => {
  'use strict';
  const page = document.body.hasAttribute('data-usd-maintenance-page');
  const excluded = () => window.__USD_VENUE_MODE__ === true ||
    /^\/(?:offline-event|venue\/live)(?:\/|$)/.test(window.location.pathname);
  if (!page && excluded()) return;
  let active = page, busy = false, timer, dialog = null, notice = null;
  let focusBefore = null;
  const interval = 10000;
  async function get(path) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5500);
    try {
      return await fetch(path, {method:'GET', credentials:'omit', cache:'no-store', redirect:'error', signal:controller.signal});
    } finally { clearTimeout(timeout); }
  }
  async function state() {
    const response = await get('/usd-maintenance-status');
    const flag = response.headers.get('X-USD-Maintenance');
    if (response.status === 503 && flag === 'planned') {
      const data = await response.json();
      return data && data.state === 'updating' && Object.keys(data).length === 1 ? 'planned' : 'unknown';
    }
    return response.status === 204 && flag === 'idle' ? 'idle' : 'unknown';
  }
  function show() {
    if (page || dialog || excluded()) return;
    if (notice) { notice.remove(); notice = null; }
    focusBefore = document.activeElement;
    dialog = document.createElement('dialog');
    dialog.className = 'usd-maintenance-dialog';
    dialog.setAttribute('aria-labelledby','usd-maintenance-title');
    dialog.setAttribute('aria-describedby','usd-maintenance-description');
    dialog.addEventListener('cancel',event => event.preventDefault());
    // Static trusted markup only; no server or URL data inserted.
    dialog.innerHTML = '<div class="usd-maintenance-panel"><img class="usd-maintenance-logo" src="/usd/usd-emblem.webp" alt="USD" width="72" height="66"><p class="usd-maintenance-kicker"><span aria-hidden="true"></span> USD · ОБНОВЛЕНИЕ</p><h1 id="usd-maintenance-title" tabindex="-1">Идёт обновление</h1><p id="usd-maintenance-description" class="usd-maintenance-description">Пожалуйста, подождите. Мы устанавливаем новую версию платформы.</p><div class="usd-maintenance-indicator" aria-hidden="true"><span></span></div><p class="usd-maintenance-status" role="status" aria-live="polite">Доступность сайта проверяется автоматически.</p></div>';
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector('h1').focus();
  }
  function copy(mode) {
    const panel = page ? document.querySelector('.usd-maintenance-panel') : dialog;
    if (!panel) return;
    const title = panel.querySelector('h1'), description = panel.querySelector('.usd-maintenance-description');
    const planned = mode === 'planned';
    title.textContent = planned ? 'Идёт обновление' : 'Проверяем доступность';
    description.textContent = planned ? 'Пожалуйста, подождите. Мы устанавливаем новую версию платформы.' : 'Пожалуйста, подождите. Проверяем, восстановилось ли соединение с сервисом.';
  }
  function recover() {
    active = false;
    if (page) { window.location.reload(); return; }
    if (dialog) { dialog.close(); dialog.remove(); dialog = null; }
    if (focusBefore instanceof HTMLElement && focusBefore.isConnected) focusBefore.focus();
    // Never force-reload an existing SPA; an editor or checkout may hold an
    // unsaved draft. Restore the interactive view automatically, offer reload.
    if (!notice && !excluded()) {
      notice = document.createElement('div'); notice.className = 'usd-maintenance-recovered';
      notice.setAttribute('role','status');
      const text = document.createElement('div'); text.textContent = 'Обновление завершено. Сайт снова доступен.';
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Обновить страницу';
      button.addEventListener('click',() => window.location.reload());
      notice.append(text,button);document.body.append(notice);
      const currentNotice = notice;
      setTimeout(() => { if (notice === currentNotice && document.activeElement !== button) { notice.remove(); notice = null; } },20000);
    }
    window.dispatchEvent(new Event('usd:maintenance-recovered'));
  }
  async function check() {
    if (busy) return;
    clearTimeout(timer);
    // Installed offline desk and local event TV remain autonomous even if a
    // user navigates there inside the SPA after the online monitor began.
    if (!page && excluded()) {
      if (dialog) { dialog.close(); dialog.remove(); dialog = null; }
      active = false;
      timer = setTimeout(check,interval); return;
    }
    busy = true;
    try {
      const current = await state();
      if (current === 'planned') { active = true; show(); copy('planned'); }
      else if (current === 'idle' && active) {
        copy('checking');
        const ready = await get('/usd-maintenance-ready');
        // Double-check idle after DB readiness: a new window could have begun
        // while the first readiness request was in flight.
        if (ready.status === 204 && await state() === 'idle') recover();
      } else if (active) copy('checking');
    } catch { /* Unknown network or endpoint state never becomes planned. */ if (active) copy('checking'); }
    finally { busy = false; timer = setTimeout(check,interval); }
  }
  window.addEventListener('online',check);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) void check(); });
  void check();
})();
