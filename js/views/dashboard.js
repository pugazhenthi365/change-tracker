import { html } from '../vendor.js';
import { Icon, Empty } from '../ui.js';
import { daysSince, timeAgo, fmtDate, dayKey, dayLabel, plural, DAY } from '../lib.js';
import { groupChanges } from '../model.js';

export function Dashboard({ ctx }) {
  const { m, project, nameOf, go } = ctx;
  const stale = project.stale_days;

  const oldest = m.uncommitted.length ? m.uncommitted[m.uncommitted.length - 1] : null;
  const oldestAge = oldest ? daysSince(oldest.created_at) : 0;
  const sinceCommit = m.lastCommit ? daysSince(m.lastCommit.committed_at) : null;
  let level = 'ok';
  if (m.uncommitted.length) level = oldestAge >= stale ? 'danger' : oldestAge >= Math.max(1, stale - 1) ? 'warn' : 'info';

  const weekChanges = m.changes.filter((c) => daysSince(c.created_at) < 7).length;
  const waitingGroups = groupChanges(m.uncommitted, m);

  return html`<div class="page">
    <div class="page-head">
      <div><h1>${project.name}</h1>${project.description && html`<p class="muted">${project.description}</p>`}</div>
      <div class="row gap">
        <button class="btn ghost" onClick=${() => go('changes')}>${Icon('plus')} Log a change</button>
        <button class="btn primary" onClick=${() => go('commit')}>${Icon('commit')} Review & commit</button>
      </div>
    </div>

    ${level === 'danger' && html`<div class="banner danger">${Icon('warn')}
      <div><strong>${plural(m.uncommitted.length, 'change')} waiting ${Math.floor(oldestAge)} days without a commit.</strong>${' '}Commit now before things get missed in the next deployment.</div>
      <button class="btn danger sm" onClick=${() => go('commit')}>Commit now</button></div>`}
    ${level === 'warn' && html`<div class="banner warn">${Icon('warn')}
      <div><strong>The oldest uncommitted change is ${Math.floor(oldestAge)} day${Math.floor(oldestAge) === 1 ? '' : 's'} old.</strong> Plan a commit today (limit: ${stale} days).</div>
      <button class="btn sm" onClick=${() => go('commit')}>Review</button></div>`}

    <div class="stats">
      <div class=${'stat ' + (sinceCommit !== null && sinceCommit >= stale && m.uncommitted.length ? 'bad' : '')}>
        <div class="stat-label">Last commit</div>
        ${m.lastCommit ? html`
          <div class="stat-value">${timeAgo(m.lastCommit.committed_at)}</div>
          <div class="stat-sub">#${m.lastCommit.seq} · ${nameOf(m.lastCommit.author_email)} · ${fmtDate(m.lastCommit.committed_at)}</div>`
        : html`<div class="stat-value">None yet</div><div class="stat-sub">Record your first commit</div>`}
      </div>
      <div class=${'stat ' + (level === 'danger' ? 'bad' : level === 'warn' ? 'warnc' : '')}>
        <div class="stat-label">Waiting to commit</div>
        <div class="stat-value">${m.uncommitted.length}</div>
        <div class="stat-sub">${oldest ? `oldest ${timeAgo(oldest.created_at)}` : 'All changes committed'}</div>
      </div>
      <div class="stat">
        <div class="stat-label">Last deployment</div>
        ${m.lastDeploy ? html`
          <div class="stat-value">${timeAgo(m.lastDeploy.deployed_at)}</div>
          <div class="stat-sub">#${m.commitById.get(m.lastDeploy.commit_id)?.seq} → ${m.envById.get(m.lastDeploy.environment_id)?.name} · ${nameOf(m.lastDeploy.deployed_by)}</div>`
        : html`<div class="stat-value">None yet</div><div class="stat-sub">No deployments recorded</div>`}
      </div>
      <div class="stat">
        <div class="stat-label">Changes this week</div>
        <div class="stat-value">${weekChanges}</div>
        <div class="stat-sub">${plural(m.commits.filter((c) => daysSince(c.committed_at) < 7).length, 'commit')} in the last 7 days</div>
      </div>
    </div>

    <section class="card">
      <div class="card-head"><h2>Environments</h2><a class="link" href="#/deploy">Record deployment ${Icon('chevron', 14)}</a></div>
      ${m.envs.length === 0 ? html`<${Empty} title="No environments yet">Add them in Settings (e.g. Dev, UAT, Stage, Prod).<//>` : html`
      <div class="pipeline">
        ${m.envStatus.map((s, i) => html`
          ${i > 0 && html`<div class="pipe-arrow">${Icon('arrow', 16)}</div>`}
          <button class="env-card" onClick=${() => go('deploy')}>
            <div class="env-name">${s.env.name}</div>
            ${!s.lastOk ? html`<span class="pill gray">Not deployed</span>`
              : s.behind.length === 0 ? html`<span class="pill green">${Icon('check', 13)} Up to date</span>`
              : html`<span class="pill amber">${plural(s.behind.length, 'commit')} behind</span>`}
            <div class="env-meta">${s.lastOk ? html`On <strong>#${s.seq}</strong> · ${timeAgo(s.lastOk.deployed_at)}` : 'Nothing deployed yet'}</div>
            ${s.pending.length > 0 && html`<div class="env-meta">${plural(s.pending.length, 'change')} to deploy</div>`}
            ${s.lastFailed && html`<div class="env-fail">${Icon('warn', 13)} Last attempt failed ${timeAgo(s.lastFailed.deployed_at)}</div>`}
          </button>`)}
      </div>`}
    </section>

    <div class="grid2">
      <section class="card">
        <div class="card-head"><h2>Waiting to commit</h2><a class="link" href="#/commit">Open commit ${Icon('chevron', 14)}</a></div>
        ${waitingGroups.length === 0 ? html`<${Empty} title="Nothing waiting">Every logged change is in a commit.<//>` : html`
          <div class="sol-list">${waitingGroups.map((g) => html`
            <button class="sol-row" title=${'Open ' + g.solName + ' changes in Commit'} onClick=${() => go('commit', { sol: g.solId })}>
              <div class="sol-name">${g.solName}<span class="count dark">${g.count}</span><span class="sol-go">${Icon('chevron', 14)}</span></div>
              <div class="chips">${g.cats.map((c) => html`<span class="chip">${c.catName} <b>${c.items.length}</b></span>`)}</div>
            </button>`)}
          </div>`}
      </section>
      <section class="card">
        <div class="card-head"><h2>Activity</h2><span class="muted sm">Last 14 days</span></div>
        <${Activity} ctx=${ctx} />
      </section>
    </div>
  </div>`;
}

function Activity({ ctx }) {
  const { m, nameOf } = ctx;
  const since = Date.now() - 14 * DAY;
  const events = [];
  // changes: one line per day + person + solution
  const bucket = new Map();
  for (const ch of m.changes) {
    if (new Date(ch.created_at).getTime() < since) continue;
    const k = `${dayKey(ch.created_at)}|${ch.author_email}|${ch.solution_id}`;
    if (!bucket.has(k)) bucket.set(k, []);
    bucket.get(k).push(ch);
  }
  for (const [k, list] of bucket) {
    const [day, who, sol] = k.split('|');
    const cats = [...new Set(list.map((c) => m.catName(c.category_id)).filter((x) => x !== '—'))];
    events.push({ day, at: list[0].created_at, kind: 'change',
      text: html`<b>${nameOf(who)}</b> logged ${plural(list.length, 'change')} in <b>${m.solName(sol)}</b>${cats.length ? html`<span class="muted"> · ${cats.slice(0, 3).join(', ')}${cats.length > 3 ? '…' : ''}</span>` : ''}` });
  }
  for (const c of m.commits) {
    if (new Date(c.committed_at).getTime() < since) continue;
    events.push({ day: dayKey(c.committed_at), at: c.committed_at, kind: 'commit',
      text: html`<b>${nameOf(c.author_email)}</b> committed <b>#${c.seq}</b> (${plural(m.changeCount.get(c.id) || 0, 'change')})${c.message && html`<span class="muted"> · ${c.message}</span>`}` });
  }
  for (const d of m.deps) {
    if (new Date(d.deployed_at).getTime() < since) continue;
    events.push({ day: dayKey(d.deployed_at), at: d.deployed_at, kind: d.status === 'Failed' ? 'fail' : 'deploy',
      text: html`<b>${nameOf(d.deployed_by)}</b> deployed <b>#${m.commitById.get(d.commit_id)?.seq}</b> to <b>${m.envById.get(d.environment_id)?.name}</b>${d.status === 'Failed' ? html` <span class="pill red sm">Failed</span>` : ''}` });
  }
  if (!events.length) return html`<${Empty} title="No activity in the last 14 days" />`;
  events.sort((a, b) => b.at.localeCompare(a.at));
  const days = [...new Set(events.map((e) => e.day))];
  const icon = { change: 'edit', commit: 'commit', deploy: 'rocket', fail: 'warn' };
  return html`<div class="timeline">${days.map((d) => html`
    <div class="tl-day">${dayLabel(d)}</div>
    ${events.filter((e) => e.day === d).map((e) => html`
      <div class="tl-item"><span class=${'tl-dot k-' + e.kind}>${Icon(icon[e.kind], 13)}</span>
        <div class="tl-text">${e.text}</div>
        <span class="tl-time">${new Date(e.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span></div>`)}
  `)}</div>`;
}
