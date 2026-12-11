import { html, useState } from '../vendor.js';
import { db, copyText, fmtDate, timeAgo, plural } from '../lib.js';
import { groupChanges, summaryText } from '../model.js';
import { Icon, Empty, ask, toast, toastError, useBusy } from '../ui.js';
import { GroupedChanges } from './commit.js';

export function Deployments({ ctx }) {
  const { m, project, me, isAdmin, nameOf, params } = ctx;
  const [envId, setEnvId] = useState(m.envById.has(params.env) ? params.env : m.envs[0]?.id || '');
  const [commitId, setCommitId] = useState(m.commits[0]?.id || '');
  const [status, setStatus] = useState('Succeeded');
  const [notes, setNotes] = useState('');
  const [busy, run] = useBusy();
  const [envFilter, setEnvFilter] = useState('');

  if (!m.envs.length) return html`<div class="page"><h1>Deployments</h1><section class="card"><${Empty} title="No environments yet">${isAdmin ? html`Add Dev, UAT, Stage, Prod… in <a href="#/settings">Settings</a>.` : 'Ask your admin to add environments.'}<//></section></div>`;

  const st = m.envStatus.find((s) => s.env.id === envId) || m.envStatus[0];
  const target = m.commitById.get(commitId);
  const inScope = target ? m.changes.filter((ch) => { const s = m.seqOf(ch); return s != null && s > st.seq && s <= target.seq; }) : [];
  const groups = groupChanges(inScope, m);
  const commitsInScope = target ? m.commits.filter((c) => c.seq > st.seq && c.seq <= target.seq) : [];

  const copy = async () => {
    const title = `Deploy to ${st.env.name}: #${st.seq + 1}–#${target.seq} (${project.name})`;
    await copyText(summaryText(groups, nameOf, title));
    toast('Checklist copied');
  };

  const record = () => run(async () => {
    if (!target) throw new Error('Pick a commit');
    await db.insert('deployments', { project_id: project.id, environment_id: st.env.id, commit_id: target.id, status, notes: notes.trim(), deployed_by: me.email });
    toast(status === 'Succeeded' ? `${st.env.name} is now on #${target.seq}` : `Failed deployment to ${st.env.name} recorded`);
    setNotes('');
    await ctx.reload();
  });

  const remove = async (d) => {
    if (!(await ask({ title: 'Delete this deployment record?', body: 'The environment status will be recalculated from the remaining records.', ok: 'Delete', danger: true }))) return;
    try { await db.remove('deployments', { id: d.id }); toast('Deleted'); ctx.reload(); } catch (e) { toastError(e); }
  };

  const history = m.deps.filter((d) => !envFilter || d.environment_id === envFilter);

  return html`<div class="page">
    <div class="page-head"><div><h1>Deployments</h1>
      <p class="muted">After the pipeline runs, record which commit each environment is on. Everything up to that commit counts as deployed there.</p></div></div>

    <div class="env-tabs">${m.envStatus.map((s) => html`
      <button class=${'env-tab' + (s.env.id === st.env.id ? ' on' : '')} onClick=${() => setEnvId(s.env.id)}>
        <span class="strong">${s.env.name}</span>
        <span class="sm">${s.lastOk ? `#${s.seq} · ${timeAgo(s.lastOk.deployed_at)}` : 'Not deployed'}</span>
        ${s.behind.length > 0 ? html`<span class="pill amber sm">${s.behind.length} behind</span>` : s.lastOk ? html`<span class="pill green sm">Up to date</span>` : ''}
      </button>`)}
    </div>

    <section class="card">
      <div class="card-head"><h2>Record a deployment to ${st.env.name}</h2></div>
      ${m.commits.length === 0 ? html`<${Empty} title="No commits yet">Record a commit first, then deploy it.<//>` : html`
      <div class="form-grid">
        <label>Environment<select value=${st.env.id} onChange=${(e) => setEnvId(e.target.value)}>${m.envs.map((e) => html`<option value=${e.id}>${e.name}</option>`)}</select></label>
        <label>Deployed up to commit<select value=${commitId} onChange=${(e) => setCommitId(e.target.value)}>
          ${m.commits.map((c) => html`<option value=${c.id}>#${c.seq} · ${c.message.slice(0, 50) || 'No message'} · ${fmtDate(c.committed_at, false)}</option>`)}
        </select></label>
        <div class="field"><span class="field-label">Result</span>
          <div class="seg">${['Succeeded', 'Failed'].map((s) => html`<button type="button" class=${status === s ? 'on' + (s === 'Failed' ? ' red' : '') : ''} onClick=${() => setStatus(s)}>${s}</button>`)}</div></div>
        <label class="span3"><span>Notes <span class="hint-inline">optional — pipeline run, issues, manual steps</span></span><input value=${notes} onInput=${(e) => setNotes(e.target.value)} /></label>
      </div>

      <div class="scope">
        <div class="card-head">
          <h3>${target && target.seq <= st.seq
            ? `${st.env.name} already has #${target.seq} (this would be a redeploy or rollback)`
            : `What goes to ${st.env.name}: ${plural(commitsInScope.length, 'commit')}, ${plural(inScope.length, 'change')}`}</h3>
          ${inScope.length > 0 && html`<button class="btn ghost sm" onClick=${copy}>${Icon('copy', 15)} Copy checklist</button>`}
        </div>
        ${inScope.length > 0 && html`<${GroupedChanges} groups=${groups} nameOf=${nameOf} />`}
        ${m.uncommitted.length > 0 && html`<div class="banner warn sm">${Icon('warn', 16)}<div>${plural(m.uncommitted.length, 'change')} not committed yet — they are <b>not</b> part of this deployment. <a href="#/commit">Review them</a>.</div></div>`}
      </div>
      <div class="row end"><button class=${'btn ' + (status === 'Failed' ? 'danger' : 'primary')} disabled=${busy} onClick=${record}>${Icon('rocket')} ${busy ? 'Saving…' : `Record ${status === 'Failed' ? 'failed ' : ''}deployment`}</button></div>`}
    </section>

    <section class="card">
      <div class="card-head"><h2>Deployment history</h2>
        <select class="sm-select" value=${envFilter} onChange=${(e) => setEnvFilter(e.target.value)} aria-label="Environment filter">
          <option value="">All environments</option>${m.envs.map((e) => html`<option value=${e.id}>${e.name}</option>`)}
        </select></div>
      ${history.length === 0 ? html`<${Empty} title="No deployments recorded" />` : html`<div class="table-wrap"><table class="tbl">
        <thead><tr><th>When</th><th>Environment</th><th>Commit</th><th>Result</th><th>By</th><th>Notes</th><th></th></tr></thead>
        <tbody>${history.map((d) => {
          const c = m.commitById.get(d.commit_id);
          return html`<tr key=${d.id}>
            <td class="nowrap" title=${fmtDate(d.deployed_at)}>${fmtDate(d.deployed_at)}</td>
            <td class="strong">${m.envById.get(d.environment_id)?.name}</td>
            <td><span class="pill blue">#${c?.seq}</span> <span class="muted sm">${c?.message}</span></td>
            <td>${d.status === 'Succeeded' ? html`<span class="pill green">Succeeded</span>` : html`<span class="pill red">Failed</span>`}</td>
            <td class="nowrap">${nameOf(d.deployed_by)}</td>
            <td class="muted sm">${d.notes}</td>
            <td class="actions">${(isAdmin || d.deployed_by === me.email) && html`<button class="icon-btn" title="Delete" aria-label="Delete" onClick=${() => remove(d)}>${Icon('trash', 16)}</button>`}</td>
          </tr>`;
        })}</tbody></table></div>`}
    </section>
  </div>`;
}
