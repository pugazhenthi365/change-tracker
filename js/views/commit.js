import { html, useState, useMemo } from '../vendor.js';
import { db, copyText, fmtDate, timeAgo, plural } from '../lib.js';
import { groupChanges, summaryText } from '../model.js';
import { Icon, Empty, TypeBadge, ask, toast, toastError, useBusy } from '../ui.js';

export function GroupedChanges({ groups, nameOf, selectable, excluded, toggle, toggleMany }) {
  return html`<div class="grouped">${groups.map((g) => {
    const ids = g.cats.flatMap((c) => c.items.map((i) => i.id));
    const allOn = selectable && ids.every((id) => !excluded.has(id));
    return html`<div class="g-sol" key=${g.solId}>
      <div class="g-sol-head">
        ${selectable && html`<input type="checkbox" checked=${allOn} onChange=${() => toggleMany(ids, allOn)} aria-label=${'Select all in ' + g.solName} />`}
        <span class="strong">${g.solName}</span><span class="count dark">${g.count}</span>
      </div>
      ${g.cats.map((c) => html`<div class="g-cat">
        <div class="g-cat-name">${c.catName}</div>
        ${c.items.map((ch) => html`<label class=${'g-item' + (selectable && excluded.has(ch.id) ? ' off' : '')} key=${ch.id}>
          ${selectable && html`<input type="checkbox" checked=${!excluded.has(ch.id)} onChange=${() => toggle(ch.id)} />`}
          <${TypeBadge} type=${ch.change_type} />
          <span class="g-comp">${ch.component}${ch.details && html`<span class="muted"> · ${ch.details}</span>`}</span>
          <span class="muted sm nowrap">${nameOf(ch.author_email)} · ${timeAgo(ch.created_at)}</span>
        </label>`)}
      </div>`)}
    </div>`;
  })}</div>`;
}

export function CommitView({ ctx }) {
  const { m, project, nameOf } = ctx;
  const [excluded, setExcluded] = useState(new Set());
  const [message, setMessage] = useState('');
  const [hash, setHash] = useState('');
  const [busy, run] = useBusy();
  const [open, setOpen] = useState(null);

  const groups = useMemo(() => groupChanges(m.uncommitted, m), [m]);
  const chosen = m.uncommitted.filter((c) => !excluded.has(c.id));
  const chosenGroups = groupChanges(chosen, m);
  const autoMsg = chosenGroups.map((g) => `${g.solName} (${g.count})`).join(', ');

  const toggle = (id) => setExcluded((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleMany = (ids, allOn) => setExcluded((s) => { const n = new Set(s); ids.forEach((id) => (allOn ? n.add(id) : n.delete(id))); return n; });

  const copy = async () => {
    const title = message.trim() || autoMsg;
    (await copyText(summaryText(chosenGroups, nameOf, title))) ? toast('Copied. Paste it as your git commit message.') : toast('Copy failed', 'err');
  };

  const record = () => run(async () => {
    if (!chosen.length) throw new Error('Select at least one change');
    const c = await db.rpc('create_commit', {
      p_project: project.id, p_message: message.trim() || autoMsg, p_git_hash: hash.trim(), p_change_ids: chosen.map((x) => x.id),
    });
    toast(`Commit #${c.seq} recorded with ${plural(chosen.length, 'change')}`);
    setMessage(''); setHash(''); setExcluded(new Set());
    await ctx.reload();
  });

  return html`<div class="page">
    <div class="page-head"><div><h1>Commit</h1>
      <p class="muted">Before you push to git, check this list so nothing is left out. Then record the commit here.</p></div></div>

    <section class="card">
      <div class="card-head"><h2>Ready to commit <span class="count dark">${chosen.length}${chosen.length !== m.uncommitted.length ? ` / ${m.uncommitted.length}` : ''}</span></h2>
        ${m.uncommitted.length > 0 && html`<button class="btn ghost sm" onClick=${copy}>${Icon('copy', 15)} Copy as commit message</button>`}</div>
      ${m.uncommitted.length === 0 ? html`<${Empty} title="Nothing to commit">All logged changes are already in a commit.<//>` : html`
        <${GroupedChanges} groups=${groups} nameOf=${nameOf} selectable excluded=${excluded} toggle=${toggle} toggleMany=${toggleMany} />
        <div class="commit-bar">
          <label class="grow">Commit message<input value=${message} onInput=${(e) => setMessage(e.target.value)} placeholder=${autoMsg || 'Describe this commit'} /></label>
          <label><span>Git commit hash <span class="hint-inline">optional</span></span><input value=${hash} onInput=${(e) => setHash(e.target.value)} placeholder="e.g. 3f9a2c1" class="mono" /></label>
          <button class="btn primary" disabled=${busy || !chosen.length} onClick=${record}>${Icon('check')} ${busy ? 'Saving…' : `Record commit (${chosen.length})`}</button>
        </div>`}
    </section>

    <section class="card">
      <div class="card-head"><h2>Commit history</h2><span class="muted sm">${plural(m.commits.length, 'commit')}</span></div>
      ${m.commits.length === 0 ? html`<${Empty} title="No commits yet" />` : html`<div class="commit-list">
        ${m.commits.map((c) => html`<${CommitRow} key=${c.id} c=${c} ctx=${ctx} open=${open === c.id} onToggle=${() => setOpen(open === c.id ? null : c.id)} />`)}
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

  const undo = async (e) => {
    e.stopPropagation();
    if (!(await ask({ title: `Undo commit #${c.seq}?`, body: 'Its changes go back to "Not committed". Use this if the commit was recorded by mistake.', ok: 'Undo commit', danger: true }))) return;
    try { await db.rpc('undo_commit', { p_commit: c.id }); toast(`Commit #${c.seq} undone`); ctx.reload(); } catch (err) { toastError(err); }
  };
  const copy = async (e) => {
    e.stopPropagation();
    const list = m.changes.filter((x) => x.commit_id === c.id);
    await copyText(summaryText(groupChanges(list, m), nameOf, `#${c.seq} ${c.message}`));
    toast('Copied');
  };

  return html`<div class=${'commit-row' + (open ? ' open' : '')}>
    <button class="commit-main" onClick=${onToggle} aria-expanded=${open}>
      <span class="seq">#${c.seq}</span>
      <span class="commit-msg"><span class="strong">${c.message || 'No message'}</span>
        <span class="muted sm">${nameOf(c.author_email)} · ${fmtDate(c.committed_at)} · ${plural(m.changeCount.get(c.id) || 0, 'change')}${c.git_hash && html` · <span class="mono">${c.git_hash.slice(0, 10)}</span>`}</span></span>
      <span class="env-pills">${m.envs.map((e) => html`<span class=${'pill sm ' + (envs.includes(e) ? 'green' : 'gray')} title=${envs.includes(e) ? 'Deployed' : 'Not deployed yet'}>${e.name}</span>`)}</span>
      <span class="chev">${Icon('chevron', 16)}</span>
    </button>
    ${open && html`<div class="commit-body">
      <${GroupedChanges} groups=${groupChanges(items, m)} nameOf=${nameOf} />
      <div class="row end gap">
        <button class="btn ghost sm" onClick=${copy}>${Icon('copy', 15)} Copy list</button>
        ${canUndo && html`<button class="btn ghost sm danger-text" onClick=${undo}>Undo commit</button>`}
      </div>
    </div>`}
  </div>`;
}
