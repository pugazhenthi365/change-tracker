import { html } from '../vendor.js';
import { fmtDate, timeAgo } from '../lib.js';
import { Icon, Select, TypeBadge } from '../ui.js';

// Solution / person / text filters used on Changes, Commit and Deployments
export function FilterBar({ ctx, sol, setSol, who, setWho, q, setQ, children }) {
  const { m, members, nameOf } = ctx;
  return html`<div class="filters">
    <span class="filter-ic">${Icon('filter', 16)}</span>
    <${Select} className="inline" ariaLabel="Solution filter" value=${sol} onChange=${setSol}
      options=${[{ value: '', label: 'All solutions' }, ...m.sols.map((s) => ({ value: s.id, label: s.name }))]} />
    <${Select} className="inline" ariaLabel="Person filter" value=${who} onChange=${setWho}
      options=${[{ value: '', label: 'Everyone' }, ...members.map((x) => ({ value: x.email, label: nameOf(x.email) }))]} />
    ${setQ && html`<input class="search" type="search" placeholder="Search component or details…" value=${q} onInput=${(e) => setQ(e.target.value)} />`}
    ${children}
  </div>`;
}

export const matchChange = (m, { sol, who, q }) => (c) => {
  const t = (q || '').trim().toLowerCase();
  return (!sol || c.solution_id === sol) && (!who || c.author_email === who) &&
    (!t || `${c.component} ${c.details} ${m.catName(c.category_id)}`.toLowerCase().includes(t));
};

// Table of changes. Pass `select` ({ isOn, toggle, setAll }) to show checkboxes.
export function ChangesTable({ rows, ctx, select, compact }) {
  const { m, nameOf } = ctx;
  const allOn = select && rows.length > 0 && rows.every((r) => select.isOn(r.id));
  return html`<div class="table-wrap"><table class=${'tbl' + (compact ? ' compact' : '')}>
    <thead><tr>
      ${select && html`<th class="chk"><input type="checkbox" checked=${allOn} aria-label="Select all" onChange=${() => select.setAll(rows.map((r) => r.id), !allOn)} /></th>`}
      <th>When</th><th>Solution</th><th>Category</th><th>Component</th><th>Type</th><th>By</th>
    </tr></thead>
    <tbody>${rows.map((c) => {
      const on = select ? select.isOn(c.id) : true;
      return html`<tr key=${c.id} class=${(select ? 'clickable' : '') + (on ? '' : ' off')} onClick=${select ? () => select.toggle(c.id) : undefined}>
        ${select && html`<td class="chk"><input type="checkbox" checked=${on} onClick=${(e) => e.stopPropagation()} onChange=${() => select.toggle(c.id)} aria-label=${'Select ' + c.component} /></td>`}
        <td class="nowrap muted" title=${fmtDate(c.created_at)}>${timeAgo(c.created_at)}</td>
        <td class="nowrap strong">${m.solName(c.solution_id)}</td>
        <td class="nowrap">${m.catName(c.category_id)}</td>
        <td><div class="strong">${c.component}</div>${c.details && html`<div class="muted sm pre">${c.details}</div>`}</td>
        <td><${TypeBadge} type=${c.change_type} /></td>
        <td class="nowrap">${nameOf(c.author_email)}</td>
      </tr>`;
    })}</tbody>
  </table></div>`;
}
