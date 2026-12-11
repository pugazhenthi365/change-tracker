import { html, useState, useMemo } from '../vendor.js';
import { db, fmtDate, timeAgo } from '../lib.js';
import { Icon, Empty, Modal, TypeBadge, Select, Combo, ask, toast, useBusy } from '../ui.js';
import { FilterBar, matchChange } from './shared.js';

const TYPES = ['Added', 'Modified', 'Deleted'];

// Find the category by name in this solution, or create it (the "just type it" option)
async function resolveCategory(ctx, solId, text) {
  const name = text.trim();
  if (!name) return null;
  const found = (ctx.m.catsBySol.get(solId) || []).find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (found) return found.id;
  const max = Math.max(0, ...(ctx.m.catsBySol.get(solId) || []).map((c) => c.sort_order));
  const row = await db.insert('categories', { solution_id: solId, name, sort_order: max + 10 });
  return row.id;
}

export function ChangeForm({ ctx, initial, onDone, compact }) {
  const { m, project, me } = ctx;
  const memoKey = `ct.last.${project.id}`;
  const last = JSON.parse(localStorage.getItem(memoKey) || '{}');
  const startSol = initial?.solution_id || (m.solById.has(last.sol) ? last.sol : m.sols[0]?.id) || '';
  const [sol, setSol] = useState(startSol);
  const [cat, setCat] = useState(initial ? (initial.category_id ? m.catName(initial.category_id) : '') : (last.sol === startSol && last.cat) || '');
  const [component, setComponent] = useState(initial?.component || '');
  const [type, setType] = useState(initial?.change_type || 'Modified');
  const [details, setDetails] = useState(initial?.details || '');
  const [busy, run] = useBusy();
  const cats = m.catsBySol.get(sol) || [];

  if (!m.sols.length) return html`<${Empty} title="Add a solution first">${ctx.isAdmin ? html`Go to <a href="#/settings">Settings</a> to add solutions like Application, Flows and Portal.` : 'Ask your admin to add solutions in Settings.'}<//>`;

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (!component.trim()) throw new Error('Enter the component name');
      const category_id = await resolveCategory(ctx, sol, cat);
      const row = { solution_id: sol, category_id, component: component.trim(), change_type: type, details: details.trim() };
      if (initial) {
        await db.update('changes', { id: initial.id }, row);
        toast('Change updated');
      } else {
        await db.insert('changes', { ...row, project_id: project.id, author_email: me.email });
        localStorage.setItem(memoKey, JSON.stringify({ sol, cat }));
        toast('Change logged');
        setComponent(''); setDetails(''); setType('Modified');
      }
      await ctx.reload();
      onDone && onDone();
    });
  };

  return html`<form class=${'change-form' + (compact ? ' compact' : '')} onSubmit=${submit}>
    <div class="form-grid">
      <div class="field"><span class="field-label">Solution</span>
        <${Select} ariaLabel="Solution" value=${sol} onChange=${(v) => { setSol(v); setCat(''); }} options=${m.sols.map((s) => ({ value: s.id, label: s.name }))} />
      </div>
      <div class="field"><span class="field-label">Category <span class="hint-inline">pick one or type a new one</span></span>
        <${Combo} value=${cat} onChange=${setCat} options=${cats.map((c) => c.name)} placeholder="e.g. Tables, Forms, Site Settings" />
      </div>
      <div class="field"><span class="field-label">Type</span>
        <div class="seg">${TYPES.map((t) => html`<button type="button" class=${type === t ? 'on' : ''} onClick=${() => setType(t)}>${t}</button>`)}</div>
      </div>
      <label class="span3">Component
        <input value=${component} onInput=${(e) => setComponent(e.target.value)} placeholder="e.g. account.new_region (column), Send Approval Email (flow)" required />
      </label>
      <label class="span3"><span>Details <span class="hint-inline">optional</span></span>
        <textarea rows="2" value=${details} onInput=${(e) => setDetails(e.target.value)} placeholder="What changed and why. Mention dependencies (e.g. flow uses the new column)."></textarea>
      </label>
    </div>
    <div class="row end gap">
      ${onDone && initial && html`<button type="button" class="btn ghost" onClick=${onDone}>Cancel</button>`}
      <button class="btn primary" disabled=${busy}>${busy ? 'Saving…' : initial ? 'Save changes' : html`${Icon('plus')} Log change`}</button>
    </div>
  </form>`;
}

export function Changes({ ctx }) {
  const { m, me, isAdmin, nameOf } = ctx;
  const [status, setStatus] = useState('all');
  const [sol, setSol] = useState('');
  const [who, setWho] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const [limit, setLimit] = useState(100);

  const list = useMemo(() => m.changes.filter((c) =>
    (status === 'all' || (status === 'open' ? !c.commit_id : !!c.commit_id)) && matchChange(m, { sol, who, q })(c)),
  [m, status, sol, who, q]);

  const remove = async (c) => {
    if (!(await ask({ title: 'Delete this change?', body: c.component, ok: 'Delete', danger: true }))) return;
    try { await db.remove('changes', { id: c.id }); toast('Change deleted'); ctx.reload(); } catch (e) { toast(e.message, 'err'); }
  };

  return html`<div class="page">
    <div class="page-head"><div><h1>Changes</h1><p class="muted">Log each change as you make it. It stays here until it's in a commit.</p></div></div>

    <section class="card"><div class="card-head"><h2>Log a change</h2></div><${ChangeForm} ctx=${ctx} /></section>

    <section class="card">
      <${FilterBar} ctx=${ctx} sol=${sol} setSol=${setSol} who=${who} setWho=${setWho} q=${q} setQ=${setQ}>
        <div class="seg">
          ${[['all', 'All'], ['open', 'Not committed'], ['done', 'Committed']].map(([k, l]) => html`<button class=${status === k ? 'on' : ''} onClick=${() => setStatus(k)}>${l}</button>`)}
        </div>
      <//>
      ${list.length === 0 ? html`<${Empty} title="No changes match" />` : html`
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>When</th><th>Solution</th><th>Category</th><th>Component</th><th>Type</th><th>By</th><th>Status</th><th></th></tr></thead>
        <tbody>${list.slice(0, limit).map((c) => {
          const seq = m.seqOf(c);
          const mine = c.author_email === me.email;
          return html`<tr key=${c.id}>
            <td class="nowrap muted" title=${fmtDate(c.created_at)}>${timeAgo(c.created_at)}</td>
            <td class="nowrap strong">${m.solName(c.solution_id)}</td>
            <td class="nowrap">${m.catName(c.category_id)}</td>
            <td><div class="strong">${c.component}</div>${c.details && html`<div class="muted sm pre">${c.details}</div>`}</td>
            <td><${TypeBadge} type=${c.change_type} /></td>
            <td class="nowrap">${nameOf(c.author_email)}</td>
            <td>${seq == null ? html`<span class="pill amber">Not committed</span>` : html`
              <span class="pill blue">#${seq}</span>
              ${m.envsWith(seq).map((e) => html` <span class="pill green sm">${e.name}</span>`)}`}</td>
            <td class="nowrap actions">${!c.commit_id && (mine || isAdmin) && html`
              <button class="icon-btn" title="Edit" aria-label="Edit" onClick=${() => setEditing(c)}>${Icon('edit', 16)}</button>
              <button class="icon-btn" title="Delete" aria-label="Delete" onClick=${() => remove(c)}>${Icon('trash', 16)}</button>`}</td>
          </tr>`;
        })}</tbody>
      </table></div>
      ${list.length > limit && html`<div class="row center"><button class="btn ghost" onClick=${() => setLimit(limit + 200)}>Show more</button></div>`}`}
    </section>
    ${editing && html`<${Modal} title="Edit change" wide onClose=${() => setEditing(null)}>
      <${ChangeForm} ctx=${ctx} initial=${editing} onDone=${() => setEditing(null)} compact />
    <//>`}
  </div>`;
}
