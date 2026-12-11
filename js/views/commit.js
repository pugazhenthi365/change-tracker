import { html, useState, useMemo } from '../vendor.js';
import { db, fmtDate, plural } from '../lib.js';
import { groupChanges } from '../model.js';
import { Icon, Empty, ask, toast, toastError, useBusy } from '../ui.js';
import { FilterBar, ChangesTable, matchChange } from './shared.js';

export function CommitView({ ctx }) {
  const { m, project, params } = ctx;
  const [sol, setSol] = useState(m.solById.has(params.sol) ? params.sol : '');
  const [who, setWho] = useState('');
  const [q, setQ] = useState('');
  const [excluded, setExcluded] = useState(new Set());
  const [busy, run] = useBusy();
  const [open, setOpen] = useState(null);

  const rows = useMemo(() => m.uncommitted.filter(matchChange(m, { sol, who, q })), [m, sol, who, q]);
  const chosen = rows.filter((c) => !excluded.has(c.id));
  const select = {
    isOn: (id) => !excluded.has(id),
    toggle: (id) => setExcluded((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; }),
    setAll: (ids, on) => setExcluded((s) => { const n = new Set(s); ids.forEach((id) => (on ? n.delete(id) : n.add(id))); return n; }),
  };

  // commits that touch the filtered solution / person
  const history = useMemo(() => m.commits.filter((c) => {
    if (!sol && !who) return true;
    const items = m.changes.filter((x) => x.commit_id === c.id);
    return (!sol || items.some((x) => x.solution_id === sol)) && (!who || c.author_email === who || items.some((x) => x.author_email === who));
  }), [m, sol, who]);

  const record = () => run(async () => {
    if (!chosen.length) throw new Error('Select at least one change');
    const message = groupChanges(chosen, m).map((g) => `${g.solName} (${g.count})`).join(', ');
    const c = await db.rpc('create_commit', { p_project: project.id, p_message: message, p_git_hash: '', p_change_ids: chosen.map((x) => x.id) });
    toast(`Commit #${c.seq} recorded with ${plural(chosen.length, 'change')}`);
    setExcluded(new Set());
    await ctx.reload();
  });

  const filtered = sol || who || q;
  return html`<div class="page">
    <div class="page-head"><div><h1>Commit</h1>
      <p class="muted">Check everything that's waiting before you push to git, then record the commit here.</p></div></div>

    <${FilterBar} ctx=${ctx} sol=${sol} setSol=${setSol} who=${who} setWho=${setWho} q=${q} setQ=${setQ}>
      ${filtered && html`<button class="btn ghost sm" onClick=${() => { setSol(''); setWho(''); setQ(''); }}>Clear</button>`}
    <//>

    <section class="card">
      <div class="card-head">
        <h2>Waiting to commit <span class="count dark">${rows.length}</span>
          ${filtered && m.uncommitted.length !== rows.length && html`<span class="muted sm normal"> of ${m.uncommitted.length}</span>`}</h2>
        ${rows.length > 0 && html`<button class="btn primary" disabled=${busy || !chosen.length} onClick=${record}>
          ${Icon('check')} ${busy ? 'Saving…' : `Record commit (${chosen.length})`}</button>`}
      </div>
      ${rows.length === 0
        ? html`<${Empty} title=${filtered ? 'Nothing waiting for this filter' : 'Nothing to commit'}>${filtered ? '' : 'All logged changes are already in a commit.'}<//>`
        : html`<${ChangesTable} rows=${rows} ctx=${ctx} select=${select} />
               <p class="hint">Untick anything that isn't ready. It stays here for the next commit.</p>`}
    </section>

    <section class="card">
      <div class="card-head"><h2>Commit history</h2><span class="muted sm">${plural(history.length, 'commit')}</span></div>
      ${history.length === 0 ? html`<${Empty} title="No commits yet" />` : html`<div class="commit-list">
        ${history.map((c) => html`<${CommitRow} key=${c.id} c=${c} ctx=${ctx} open=${open === c.id} onToggle=${() => setOpen(open === c.id ? null : c.id)} />`)}
      </div>`}
    </section>
  </div>`;
}

function CommitRow({ c, ctx, open, onToggle }) {
  const { m, nameOf, me, isAdmin } = ctx;
  const envs = m.envsWith(c.seq);
  const items = open ? m.changes.filter((x) => x.commit_id === c.id) : [];
  const deployed = m.deps.some((d) => d.commit_id === c.id);
  const canUndo = !deployed && (isAdmin || c.author_email === me.email);

  const undo = async () => {
    if (!(await ask({ title: `Undo commit #${c.seq}?`, body: 'Its changes go back to "Waiting to commit". Use this if the commit was recorded by mistake.', ok: 'Undo commit', danger: true }))) return;
    try { await db.rpc('undo_commit', { p_commit: c.id }); toast(`Commit #${c.seq} undone`); ctx.reload(); } catch (err) { toastError(err); }
  };

  return html`<div class=${'commit-row' + (open ? ' open' : '')}>
    <button class="commit-main" onClick=${onToggle} aria-expanded=${open}>
      <span class="seq">#${c.seq}</span>
      <span class="commit-msg"><span class="strong">${c.message || 'Commit'}</span>
        <span class="muted sm">${nameOf(c.author_email)} · ${fmtDate(c.committed_at)} · ${plural(m.changeCount.get(c.id) || 0, 'change')}</span></span>
      <span class="env-pills">${m.envs.map((e) => html`<span class=${'pill sm ' + (envs.includes(e) ? 'green' : 'gray')} title=${envs.includes(e) ? 'Deployed' : 'Not deployed yet'}>${e.name}</span>`)}</span>
      <span class="chev">${Icon('chevron', 16)}</span>
    </button>
    ${open && html`<div class="commit-body">
      <${ChangesTable} rows=${items} ctx=${ctx} compact />
      ${canUndo && html`<div class="row end"><button class="btn ghost sm danger-text" onClick=${undo}>Undo commit</button></div>`}
    </div>`}
  </div>`;
}
