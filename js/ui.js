import { html, useState, useEffect } from './vendor.js';

// ---------------- Toasts ----------------
export function toast(message, kind = 'ok') {
  window.dispatchEvent(new CustomEvent('ct-toast', { detail: { message, kind, id: Math.random() } }));
}
export const toastError = (e) => toast(e?.message || String(e), 'err');

export function Toasts() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const on = (e) => {
      const t = e.detail;
      setItems((x) => [...x, t]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== t.id)), t.kind === 'err' ? 6000 : 2800);
    };
    window.addEventListener('ct-toast', on);
    return () => window.removeEventListener('ct-toast', on);
  }, []);
  return html`<div class="toasts">${items.map((t) => html`<div class=${'toast ' + t.kind} key=${t.id}>${t.message}</div>`)}</div>`;
}

// ---------------- Confirm dialog (promise based) ----------------
export function ask({ title, body = '', ok = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent('ct-ask', { detail: { title, body, ok, danger, resolve } }));
  });
}

export function ConfirmHost() {
  const [q, setQ] = useState(null);
  useEffect(() => {
    const on = (e) => setQ(e.detail);
    window.addEventListener('ct-ask', on);
    return () => window.removeEventListener('ct-ask', on);
  }, []);
  if (!q) return null;
  const done = (v) => { q.resolve(v); setQ(null); };
  return html`<${Modal} title=${q.title} onClose=${() => done(false)}>
    ${q.body && html`<p class="muted">${q.body}</p>`}
    <div class="row end gap">
      <button class="btn ghost" onClick=${() => done(false)}>Cancel</button>
      <button class=${'btn ' + (q.danger ? 'danger' : 'primary')} onClick=${() => done(true)}>${q.ok}</button>
    </div>
  <//>`;
}

// ---------------- Modal ----------------
export function Modal({ title, onClose, wide, children }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return html`<div class="overlay" onMouseDown=${(e) => e.target === e.currentTarget && onClose()}>
    <div class=${'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true">
      <div class="modal-head"><h3>${title}</h3><button class="icon-btn" aria-label="Close" onClick=${onClose}>${Icon('x')}</button></div>
      ${children}
    </div>
  </div>`;
}

// ---------------- Small pieces ----------------
const PATHS = {
  x: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16v4z',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6',
  commit: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM3 12h5M16 12h5',
  rocket: 'M12 15l-3-3c1.5-5 5-8 10-9-1 5-4 8.5-9 10zM9 12l-4 1 2-4h4M12 15l-1 4 4-2v-4',
  warn: 'M12 4l9 16H3L12 4zM12 10v4M12 17.5v.5',
  chevron: 'M9 6l6 6-6 6',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
};
export const Icon = (name, size = 18) => html`<svg class="ic" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${PATHS[name]} /></svg>`;

export const TypeBadge = ({ type }) => html`<span class=${'tbadge t-' + type.toLowerCase()}>${type}</span>`;

export const Empty = ({ title, children }) => html`<div class="empty"><strong>${title}</strong>${children && html`<div class="muted">${children}</div>`}</div>`;

export function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try { return await fn(); } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return [busy, run];
}
