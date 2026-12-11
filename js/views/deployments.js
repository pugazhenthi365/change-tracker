import { html, useState } from '../vendor.js';
import { db, fmtDate, timeAgo, plural } from '../lib.js';
import { Icon, Empty, Modal, Select, ask, toast, toastError, useBusy } from '../ui.js';
import { ChangesTable } from './shared.js';

export function Deployments({ ctx }) {
  const { m, me, isAdmin, nameOf } = ctx;
  const [deployTo, setDeployTo] = useState(null);
  const [envFilter, setEnvFilter] = useState('');

  if (!m.envs.length) return html`<div class="page"><h1>Deployments</h1><section class="card"><${Empty} title="No environments yet">${isAdmin ? html`Add Dev, UAT, Stage, Prod… in <a href="#/settings">Settings</a>.` : 'Ask your admin to add environments.'}<//></section></div>`;

  const remove = async (d) => {
    if (!(await ask({ title: 'Delete this deployment record?', body: 'The environment status will be worked out again from the remaining records.', ok: 'Delete', danger: true }))) return;
    try { await db.remove('deployments', { id: d.id }); toast('Deleted'); ctx.reload(); } catch (e) { toastError(e); }
  };
  const history = m.deps.filter((d) => !envFilter || d.environment_id === envFilter);

  return html`<div class="page">
    <div class="page-head"><div><h1>Deployments</h1>
      <p class="muted">After the pipeline runs, mark which commit each environment is on.</p></div></div>

    <section class="card">
      <div class="card-head"><h2>Environments</h2></div>
      <div class="table-wrap"><table class="tbl mid">
        <thead><tr><th>Environment</th><th>On commit</th><th>Last deployed</th><th>Status</th><th></th></tr></thead>
        <tbody>${m.envStatus.map((s) => html`<tr key=${s.env.id}>
          <td class="strong">${s.env.name}</td>
          <td>${s.lastOk ? html`<span class="pill blue">#${s.seq}</span>` : html`<span class="muted">—</span>`}</td>
          <td class="muted">${s.lastOk ? html`${timeAgo(s.lastOk.deployed_at)} · ${nameOf(s.lastOk.deployed_by)}` : 'Never'}</td>
          <td>
            ${!s.lastOk ? html`<span class="pill gray">Not deployed</span>`
              : s.behind.length === 0 ? html`<span class="pill green">${Icon('check', 13)} Up to date</span>`
              : html`<span class="pill amber">${plural(s.behind.length, 'commit')} behind · ${plural(s.pending.length, 'change')}</span>`}
            ${s.lastFailed && html` <span class="pill red">Last attempt failed</span>`}
          </td>
          <td class="actions"><button class="btn sm" disabled=${!m.commits.length} onClick=${() => setDeployTo(s.env.id)}>${Icon('rocket', 15)} Mark deployed</button></td>
        </tr>`)}</tbody>
      </table></div>
      ${!m.commits.length && html`<p class="hint">Record a commit first, then you can mark it deployed.</p>`}
    </section>

    <section class="card">
      <div class="card-head"><h2>History</h2>
        <${Select} className="inline" ariaLabel="Environment filter" value=${envFilter} onChange=${setEnvFilter}
          options=${[{ value: '', label: 'All environments' }, ...m.envs.map((e) => ({ value: e.id, label: e.name }))]} />
      </div>
      ${history.length === 0 ? html`<${Empty} title="No deployments recorded" />` : html`<div class="table-wrap"><table class="tbl mid">
        <thead><tr><th>When</th><th>Environment</th><th>Commit</th><th>Result</th><th>By</th><th>Notes</th><th></th></tr></thead>
        <tbody>${history.map((d) => {
          const c = m.commitById.get(d.commit_id);
          return html`<tr key=${d.id}>
            <td class="nowrap">${fmtDate(d.deployed_at)}</td>
            <td class="strong">${m.envById.get(d.environment_id)?.name}</td>
            <td><span class="pill blue">#${c?.seq}</span></td>
            <td>${d.status === 'Succeeded' ? html`<span class="pill green">Succeeded</span>` : html`<span class="pill red">Failed</span>`}</td>
            <td class="nowrap">${nameOf(d.deployed_by)}</td>
            <td class="muted sm">${d.notes}</td>
            <td class="actions">${(isAdmin || d.deployed_by === me.email) && html`<button class="icon-btn" title="Delete" aria-label="Delete" onClick=${() => remove(d)}>${Icon('trash', 16)}</button>`}</td>
          </tr>`;
        })}</tbody></table></div>`}
    </section>
    ${deployTo && html`<${DeployModal} ctx=${ctx} envId=${deployTo} onClose=${() => setDeployTo(null)} />`}
  </div>`;
}

function DeployModal({ ctx, envId, onClose }) {
  const { m, project, me } = ctx;
  const st = m.envStatus.find((s) => s.env.id === envId);
  const [commitId, setCommitId] = useState(m.commits[0]?.id || '');
  const [status, setStatus] = useState('Succeeded');
  const [notes, setNotes] = useState('');
  const [show, setShow] = useState(false);
  const [busy, run] = useBusy();

  const target = m.commitById.get(commitId);
  const inScope = target ? m.changes.filter((ch) => { const s = m.seqOf(ch); return s != null && s > st.seq && s <= target.seq; }) : [];
  const commits = target ? m.commits.filter((c) => c.seq > st.seq && c.seq <= target.seq).length : 0;

  const save = () => run(async () => {
    await db.insert('deployments', { project_id: project.id, environment_id: envId, commit_id: target.id, status, notes: notes.trim(), deployed_by: me.email });
    toast(status === 'Succeeded' ? `${st.env.name} is now on #${target.seq}` : `Failed deployment to ${st.env.name} recorded`);
    await ctx.reload();
    onClose();
  });

  return html`<${Modal} title=${`Mark ${st.env.name} as deployed`} wide=${show} onClose=${onClose}>
    <div class="field"><span class="field-label">Deployed up to commit</span>
      <${Select} ariaLabel="Commit" value=${commitId} onChange=${setCommitId}
        options=${m.commits.map((c) => ({ value: c.id, label: `#${c.seq} · ${fmtDate(c.committed_at, false)} · ${c.message || 'Commit'}` }))} />
    </div>
    <div class="field"><span class="field-label">Result</span>
      <div class="seg">${['Succeeded', 'Failed'].map((s) => html`<button type="button" class=${status === s ? 'on' + (s === 'Failed' ? ' red' : '') : ''} onClick=${() => setStatus(s)}>${s}</button>`)}</div>
    </div>
    <label>Notes <input value=${notes} onInput=${(e) => setNotes(e.target.value)} placeholder="Optional: pipeline run, issues" /></label>
    <div class="scope-line">
      ${target && target.seq <= st.seq
        ? html`<span>${st.env.name} already has #${target.seq}. This is a redeploy or rollback.</span>`
        : html`<span>Includes <b>${plural(commits, 'commit')}</b> and <b>${plural(inScope.length, 'change')}</b></span>
               ${inScope.length > 0 && html`<button class="link-btn" onClick=${() => setShow(!show)}>${show ? 'Hide changes' : 'Show changes'}</button>`}`}
    </div>
    ${show && inScope.length > 0 && html`<${ChangesTable} rows=${inScope} ctx=${ctx} compact />`}
    ${m.uncommitted.length > 0 && html`<p class="hint">${plural(m.uncommitted.length, 'change')} not committed yet, so they're not part of this.</p>`}
    <div class="row end gap">
      <button class="btn ghost" onClick=${onClose}>Cancel</button>
      <button class=${'btn ' + (status === 'Failed' ? 'danger' : 'primary')} disabled=${busy || !target} onClick=${save}>${busy ? 'Saving…' : 'Save'}</button>
    </div>
  <//>`;
}
