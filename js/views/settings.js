import { html, useState, useEffect } from '../vendor.js';
import { db, downloadJson, POWER_PLATFORM_TEMPLATE, fmtDate } from '../lib.js';
import { Icon, Empty, Select, ask, toast, toastError, useBusy } from '../ui.js';

const TABS = [
  ['project', 'Project', 'edit', true],
  ['environments', 'Environments', 'server', true],
  ['solutions', 'Solutions & categories', 'layers', true],
  ['team', 'Team members', 'users', false],
  ['projects', 'All projects', 'folder', true],
  ['backup', 'Backup', 'download', false],
];

export function Settings({ ctx, firstRun }) {
  const { isAdmin, project, m } = ctx;
  const tabs = TABS.filter(([, , , adminOnly]) => isAdmin || !adminOnly);
  const [tab, setTab] = useState(isAdmin ? 'project' : 'team');

  if (firstRun) return html`<div class="page">
    <div class="page-head"><div><h1>Welcome! Create your first project</h1>
      <p class="muted">A project holds its own environments, solutions, changes, commits and deployments.</p></div></div>
    <${Projects} ctx=${ctx} firstRun />
  </div>`;

  const Panel = { project: ProjectDetails, environments: Environments, solutions: Solutions, team: Members, projects: Projects, backup: Backup }[tab];
  return html`<div class="page">
    <div class="page-head"><div><h1>Settings</h1>
      <p class="muted">${isAdmin ? html`Setup for <b>${project.name}</b>` : 'Only admins can change setup. You can see the team and export data.'}</p></div></div>
    <div class="settings">
      <nav class="set-nav">${tabs.map(([k, label, ic]) => html`
        <button class=${tab === k ? 'on' : ''} onClick=${() => setTab(k)}>${Icon(ic, 17)}<span>${label}</span></button>`)}
      </nav>
      <div class="set-body">${m && html`<${Panel} ctx=${ctx} key=${tab + project.id} />`}</div>
    </div>
  </div>`;
}

const Section = ({ title, desc, children, right }) => html`<section class="card">
  <div class="set-head"><div><h2>${title}</h2>${desc && html`<p class="muted sm">${desc}</p>`}</div>${right}</div>
  ${children}
</section>`;

// renumber sort_order after moving an item up/down
async function move(table, list, index, dir, reload) {
  const j = index + dir;
  if (j < 0 || j >= list.length) return;
  const arr = [...list];
  [arr[index], arr[j]] = [arr[j], arr[index]];
  try {
    await Promise.all(arr.map((x, i) => (x.sort_order !== (i + 1) * 10 ? db.update(table, { id: x.id }, { sort_order: (i + 1) * 10 }) : null)));
    await reload();
  } catch (e) { toastError(e); }
}
const nextOrder = (list) => Math.max(0, ...list.map((x) => x.sort_order)) + 10;

// ---------------- Project ----------------
function ProjectDetails({ ctx }) {
  const { project } = ctx;
  const [name, setName] = useState(project.name);
  const [desc, setDesc] = useState(project.description);
  const [stale, setStale] = useState(project.stale_days);
  const [busy, run] = useBusy();
  const dirty = name !== project.name || desc !== project.description || Number(stale) !== project.stale_days;

  const save = (e) => {
    e.preventDefault();
    run(async () => {
      await db.update('projects', { id: project.id }, { name: name.trim() || project.name, description: desc.trim(), stale_days: Math.min(60, Math.max(1, Number(stale) || 3)) });
      toast('Project saved'); await ctx.reload();
    });
  };
  const del = async () => {
    if (!(await ask({ title: `Delete project "${project.name}"?`, body: 'This permanently deletes all its environments, solutions, changes, commits and deployments. Export a backup first if you need one.', ok: 'Delete project', danger: true }))) return;
    try { await db.remove('projects', { id: project.id }); localStorage.removeItem('ct.project'); toast('Project deleted'); ctx.selectProject(''); await ctx.reload(); } catch (e) { toastError(e); }
  };

  return html`
    <${Section} title="Project details" desc="Name and description shown on the dashboard.">
      <form onSubmit=${save} class="stack">
        <div class="form-grid two">
          <label>Project name<input value=${name} onInput=${(e) => setName(e.target.value)} /></label>
          <label><span>Commit reminder <span class="hint-inline">days before the dashboard warns</span></span>
            <input type="number" min="1" max="60" value=${stale} onInput=${(e) => setStale(e.target.value)} /></label>
          <label class="span3">Description<input value=${desc} onInput=${(e) => setDesc(e.target.value)} placeholder="Optional" /></label>
        </div>
        <div class="row end"><button class="btn primary" disabled=${busy || !dirty}>Save changes</button></div>
      </form>
    <//>
    <section class="card danger-zone">
      <div><h3>Delete this project</h3><p class="muted sm">Removes everything in it for the whole team. This can't be undone.</p></div>
      <button class="btn ghost danger-text" onClick=${del}>${Icon('trash', 15)} Delete project</button>
    </section>`;
}

// ---------------- Rows ----------------
function ItemRow({ item, table, list, index, ctx, onDelete, badge }) {
  const [name, setName] = useState(item.name);
  useEffect(() => setName(item.name), [item.name]);
  const save = async () => {
    const v = name.trim();
    if (!v || v === item.name) { setName(item.name); return; }
    try { await db.update(table, { id: item.id }, { name: v }); toast('Renamed'); ctx.reload(); } catch (e) { toastError(e); setName(item.name); }
  };
  return html`<div class="item-row">
    ${badge}
    <input class="item-name" value=${name} title="Click to rename" onInput=${(e) => setName(e.target.value)} onBlur=${save} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} aria-label="Name" />
    <div class="item-actions">
      <button class="icon-btn" title="Move up" aria-label="Move up" disabled=${index === 0} onClick=${() => move(table, list, index, -1, ctx.reload)}>${Icon('up', 16)}</button>
      <button class="icon-btn" title="Move down" aria-label="Move down" disabled=${index === list.length - 1} onClick=${() => move(table, list, index, 1, ctx.reload)}>${Icon('down', 16)}</button>
      <button class="icon-btn del" title="Delete" aria-label="Delete" onClick=${onDelete}>${Icon('trash', 16)}</button>
    </div>
  </div>`;
}

function AddRow({ placeholder, onAdd, label = 'Add', small }) {
  const [v, setV] = useState('');
  const [busy, run] = useBusy();
  const submit = (e) => { e.preventDefault(); if (!v.trim()) return; run(async () => { await onAdd(v.trim()); setV(''); }); };
  return html`<form class=${'add-row' + (small ? ' small' : '')} onSubmit=${submit}>
    <input placeholder=${placeholder} value=${v} onInput=${(e) => setV(e.target.value)} />
    <button class=${'btn ' + (small ? 'sm' : 'primary')} disabled=${busy || !v.trim()}>${Icon('plus', 15)} ${label}</button></form>`;
}

// ---------------- Environments ----------------
function Environments({ ctx }) {
  const { m, project } = ctx;
  const del = (env) => async () => {
    const n = m.deps.filter((d) => d.environment_id === env.id).length;
    if (!(await ask({ title: `Delete environment "${env.name}"?`, body: n ? `Its ${n} deployment record(s) will be deleted too.` : '', ok: 'Delete', danger: true }))) return;
    try { await db.remove('environments', { id: env.id }); toast('Environment deleted'); ctx.reload(); } catch (e) { toastError(e); }
  };
  return html`<${Section} title="Environments" desc="In deployment order. Click a name to rename it.">
    ${m.envs.length > 0 && html`<div class="path">${m.envs.map((e, i) => html`${i > 0 && html`<span class="path-arrow">${Icon('arrow', 14)}</span>`}<span class="path-step">${e.name}</span>`)}</div>`}
    <div class="item-list">
      ${m.envs.length === 0 && html`<${Empty} title="No environments yet" />`}
      ${m.envs.map((e, i) => html`<${ItemRow} key=${e.id} item=${e} table="environments" list=${m.envs} index=${i} ctx=${ctx} onDelete=${del(e)} badge=${html`<span class="num">${i + 1}</span>`} />`)}
    </div>
    <${AddRow} placeholder="New environment, e.g. SIT" label="Add environment" onAdd=${async (name) => { await db.insert('environments', { project_id: project.id, name, sort_order: nextOrder(m.envs) }); toast('Environment added'); await ctx.reload(); }} />
  <//>`;
}

// ---------------- Solutions ----------------
function Solutions({ ctx }) {
  const { m, project } = ctx;
  const delSol = (s) => async () => {
    const n = m.changes.filter((c) => c.solution_id === s.id).length;
    if (!(await ask({ title: `Delete solution "${s.name}"?`, body: n ? `Its ${n} logged change(s) will be deleted too.` : 'Its categories will be removed.', ok: 'Delete', danger: true }))) return;
    try { await db.remove('solutions', { id: s.id }); toast('Solution deleted'); ctx.reload(); } catch (e) { toastError(e); }
  };
  const delCat = async (c) => {
    if (!(await ask({ title: `Remove category "${c.name}"?`, body: 'Changes already logged in it stay, but show "—" as category.', ok: 'Remove', danger: true }))) return;
    try { await db.remove('categories', { id: c.id }); ctx.reload(); } catch (e) { toastError(e); }
  };
  return html`<${Section} title="Solutions & categories" desc="Each solution is exported separately. Categories are what people pick when logging a change.">
    ${m.sols.length === 0 && html`<${Empty} title="No solutions yet" />`}
    <div class="sol-cards">
      ${m.sols.map((s, i) => {
        const cats = m.catsBySol.get(s.id) || [];
        const used = m.changes.filter((c) => c.solution_id === s.id).length;
        return html`<div class="sol-card" key=${s.id}>
          <${ItemRow} item=${s} table="solutions" list=${m.sols} index=${i} ctx=${ctx} onDelete=${delSol(s)}
            badge=${html`<span class="sol-ic">${Icon('layers', 16)}</span>`} />
          <div class="sol-meta muted sm">${cats.length} categories · ${used} changes logged</div>
          <div class="chips edit">
            ${cats.map((c) => html`<span class="chip">${c.name}<button class="chip-x" title="Remove" aria-label=${'Remove ' + c.name} onClick=${() => delCat(c)}>${Icon('x', 12)}</button></span>`)}
          </div>
          <${AddRow} small placeholder="New category" label="Add" onAdd=${async (name) => { await db.insert('categories', { solution_id: s.id, name, sort_order: nextOrder(cats) }); await ctx.reload(); }} />
        </div>`;
      })}
    </div>
    <div class="divider"></div>
    <${AddRow} placeholder="New solution, e.g. Plugins" label="Add solution" onAdd=${async (name) => { await db.insert('solutions', { project_id: project.id, name, sort_order: nextOrder(m.sols) }); toast('Solution added'); await ctx.reload(); }} />
  <//>`;
}

// ---------------- Team ----------------
function Members({ ctx }) {
  const { members, me, isAdmin, nameOf } = ctx;
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('member');
  const [busy, run] = useBusy();

  const add = (e) => {
    e.preventDefault();
    run(async () => {
      const em = email.trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(em)) throw new Error('Enter a valid email');
      await db.insert('members', { email: em, display_name: name.trim() || em.split('@')[0], role });
      toast(`${em} added`); setEmail(''); setName(''); setRole('member');
      await ctx.reload();
    });
  };
  const update = async (mm, patch) => { try { await db.update('members', { email: mm.email }, patch); toast('Saved'); ctx.reload(); } catch (e) { toastError(e); ctx.reload(); } };
  const remove = async (mm) => {
    if (!(await ask({ title: `Remove ${mm.email}?`, body: 'They lose access. Changes they logged stay.', ok: 'Remove', danger: true }))) return;
    try { await db.remove('members', { email: mm.email }); toast('Removed'); ctx.reload(); } catch (e) { toastError(e); }
  };
  const ROLES = [{ value: 'member', label: 'Member' }, { value: 'admin', label: 'Admin' }];

  return html`<${Section} title="Team members" desc="Only these emails can see the data. Members log changes, commit and deploy; admins also manage setup.">
    <div class="member-list">${members.map((mm) => html`<div class="member" key=${mm.email}>
      <span class="avatar dark">${nameOf(mm.email).slice(0, 1).toUpperCase()}</span>
      <div class="member-main">
        ${isAdmin ? html`<input class="item-name" value=${mm.display_name} title="Click to rename" onChange=${(e) => update(mm, { display_name: e.target.value.trim() })} aria-label="Display name" />`
          : html`<div class="strong">${mm.display_name}</div>`}
        <div class="muted sm">${mm.email}${mm.email === me.email ? ' · you' : ''}</div>
      </div>
      ${isAdmin && mm.email !== me.email
        ? html`<${Select} className="inline sm" ariaLabel="Role" value=${mm.role} onChange=${(v) => update(mm, { role: v })} options=${ROLES} />`
        : html`<span class=${'pill ' + (mm.role === 'admin' ? 'blue' : 'gray')}>${mm.role === 'admin' ? 'Admin' : 'Member'}</span>`}
      <div class="item-actions">${isAdmin && mm.email !== me.email && html`<button class="icon-btn del" title="Remove" aria-label="Remove" onClick=${() => remove(mm)}>${Icon('trash', 16)}</button>`}</div>
    </div>`)}</div>
    ${isAdmin && html`<div class="divider"></div>
    <h3 class="sub">Add a teammate</h3>
    <form class="add-member" onSubmit=${add}>
      <input type="email" placeholder="teammate@company.com" value=${email} onInput=${(e) => setEmail(e.target.value)} aria-label="Email" />
      <input placeholder="Display name" value=${name} onInput=${(e) => setName(e.target.value)} aria-label="Display name" />
      <${Select} className="inline" ariaLabel="Role" value=${role} onChange=${setRole} options=${ROLES} />
      <button class="btn primary" disabled=${busy}>${Icon('plus')} Add</button>
    </form>
    <p class="hint">Then send them the app link. They choose "Create account" with this same email.</p>`}
  <//>`;
}

// ---------------- Projects ----------------
function Projects({ ctx, firstRun }) {
  const { projects, project } = ctx;
  const [name, setName] = useState('');
  const [tpl, setTpl] = useState(true);
  const [busy, run] = useBusy();

  const create = (e) => {
    e.preventDefault();
    run(async () => {
      if (!name.trim()) throw new Error('Enter a project name');
      const p = await db.insert('projects', { name: name.trim() });
      if (tpl) {
        const T = POWER_PLATFORM_TEMPLATE;
        await db.insert('environments', T.environments.map((n, i) => ({ project_id: p.id, name: n, sort_order: (i + 1) * 10 })));
        const sols = await db.insert('solutions', T.solutions.map((s, i) => ({ project_id: p.id, name: s.name, sort_order: (i + 1) * 10 })));
        const cats = [];
        T.solutions.forEach((s) => {
          const sid = sols.find((x) => x.name === s.name).id;
          s.categories.forEach((c, i) => cats.push({ solution_id: sid, name: c, sort_order: (i + 1) * 10 }));
        });
        await db.insert('categories', cats);
      }
      toast(`Project "${p.name}" created`);
      setName('');
      ctx.selectProject(p.id);
      await ctx.reload();
    });
  };

  return html`<${Section} title=${firstRun ? 'New project' : 'All projects'} desc=${firstRun ? '' : 'Switch between projects, or start a new one.'}>
    ${projects.length > 0 && html`<div class="proj-list">${projects.map((p) => html`
      <button class=${'proj-item' + (p.id === project?.id ? ' on' : '')} onClick=${() => ctx.selectProject(p.id)}>
        <span class="strong">${p.name}</span><span class="muted sm">created ${fmtDate(p.created_at, false)}</span>
        ${p.id === project?.id && html`<span class="pill blue sm">Current</span>`}
      </button>`)}</div><div class="divider"></div>`}
    <form class="stack" onSubmit=${create}>
      <label>Project name<input placeholder="e.g. Customer Portal" value=${name} onInput=${(e) => setName(e.target.value)} /></label>
      <label class="check-card">
        <input type="checkbox" checked=${tpl} onChange=${(e) => setTpl(e.target.checked)} />
        <div><div class="strong">Start with the Power Platform template</div>
          <div class="muted sm">Environments Dev → UAT → Stage → Prod, and solutions Application, Flows and Portal with common categories. You can change all of it later.</div></div>
      </label>
      <div class="row end"><button class="btn primary" disabled=${busy}>${Icon('plus')} Create project</button></div>
    </form>
  <//>`;
}

// ---------------- Backup ----------------
function Backup({ ctx }) {
  const { project, m, members } = ctx;
  const exp = () => downloadJson(`${project.name.replace(/[^\w-]+/g, '_')}_${new Date().toISOString().slice(0, 10)}.json`, {
    exported_at: new Date().toISOString(), project, members,
    environments: m.envs, solutions: m.sols, categories: m.cats, commits: m.commits, changes: m.changes, deployments: m.deps,
  });
  return html`<${Section} title="Backup" desc="Download everything in this project as a JSON file.">
    <div class="row between wrap gap">
      <span class="muted">${m.changes.length} changes · ${m.commits.length} commits · ${m.deps.length} deployments</span>
      <button class="btn primary" onClick=${exp}>${Icon('download')} Export JSON</button>
    </div>
  <//>`;
}
