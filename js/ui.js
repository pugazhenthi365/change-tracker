import { html, useState, useEffect, useRef } from './vendor.js';

// close a popup when clicking outside it
function useOutside(ref, cb, active) {
  useEffect(() => {
    if (!active) return;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) cb(); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [active]);
}

// ---------------- Custom select ----------------
// options: [{ value, label }]
export function Select({ value, onChange, options, placeholder = 'Select…', className = '', ariaLabel }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false), open);
  const cur = options.find((o) => o.value === value);
  const pick = (v) => { onChange(v); setOpen(false); };
  const openMenu = () => { setHi(Math.max(0, options.findIndex((o) => o.value === value))); setOpen(true); };
  const onKey = (e) => {
    if (e.key === 'Escape') { setOpen(false); return; }
    if (!open && ['ArrowDown', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openMenu(); return; }
    if (!open) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, options.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    if ((e.key === 'Enter' || e.key === ' ') && options[hi]) { e.preventDefault(); pick(options[hi].value); }
  };
  return html`<div class=${'dd ' + className} ref=${ref}>
    <button type="button" class=${'dd-btn' + (open ? ' open' : '')} aria-haspopup="listbox" aria-expanded=${open} aria-label=${ariaLabel}
      onClick=${() => (open ? setOpen(false) : openMenu())} onKeyDown=${onKey}>
      <span class=${cur ? 'dd-val' : 'dd-ph'}>${cur ? cur.label : placeholder}</span>${Icon('caret', 16)}
    </button>
    ${open && html`<ul class="dd-menu" role="listbox">${options.map((o, i) => html`
      <li role="option" aria-selected=${o.value === value} class=${'dd-opt' + (i === hi ? ' hi' : '') + (o.value === value ? ' sel' : '')}
        onMouseEnter=${() => setHi(i)} onMouseDown=${(e) => { e.preventDefault(); pick(o.value); }}>
        <span>${o.label}</span>${o.value === value ? Icon('check', 14) : ''}
      </li>`)}</ul>`}
  </div>`;
}

// ---------------- Type-or-pick combo (used for categories) ----------------
export function Combo({ value, onChange, options, placeholder, createLabel = (v) => `Add "${v}" as a new category` }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const [hi, setHi] = useState(0);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false), open);
  const q = value.trim();
  const ql = q.toLowerCase();
  const list = typed && q ? options.filter((o) => o.toLowerCase().includes(ql)) : options;
  const exact = options.some((o) => o.toLowerCase() === ql);
  const items = [...list.map((o) => ({ v: o, label: o })), ...(q && !exact ? [{ v: q, label: createLabel(q), create: true }] : [])];
  const pick = (it) => { onChange(it.v); setOpen(false); setTyped(false); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) { setOpen(true); setHi(0); } else setHi((h) => Math.min(h + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && open && items[hi]) { e.preventDefault(); pick(items[hi]); }
    else if (e.key === 'Escape') setOpen(false);
  };
  return html`<div class="dd combo" ref=${ref}>
    <input value=${value} placeholder=${placeholder} autocomplete="off" role="combobox" aria-expanded=${open}
      onFocus=${() => { setOpen(true); setTyped(false); setHi(0); }}
      onInput=${(e) => { onChange(e.target.value); setTyped(true); setOpen(true); setHi(0); }}
      onKeyDown=${onKey} />
    <button type="button" class="combo-caret" tabindex="-1" aria-label="Show categories"
      onMouseDown=${(e) => { e.preventDefault(); setTyped(false); setOpen(!open); }}>${Icon('caret', 16)}</button>
    ${open && items.length > 0 && html`<ul class="dd-menu" role="listbox">${items.map((it, i) => html`
      <li role="option" class=${'dd-opt' + (i === hi ? ' hi' : '') + (it.create ? ' create' : '') + (!it.create && it.v === value ? ' sel' : '')}
        onMouseEnter=${() => setHi(i)} onMouseDown=${(e) => { e.preventDefault(); pick(it); }}>
        ${it.create ? Icon('plus', 14) : ''}<span>${it.label}</span>${!it.create && it.v === value ? Icon('check', 14) : ''}
      </li>`)}</ul>`}
  </div>`;
}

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
  caret: 'M6 9l6 6 6-6',
  filter: 'M4 5h16l-6 7v6l-4 2v-8L4 5z',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6',
  layers: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
  folder: 'M3 6h6l2 2h10v11H3z',
  server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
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
