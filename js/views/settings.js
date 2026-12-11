import { html, useState, useEffect } from '../vendor.js';
import { db, downloadJson, POWER_PLATFORM_TEMPLATE, fmtDate } from '../lib.js';
import { Icon, Empty, ask, toast, toastError, useBusy } from '../ui.js';

export function Settings({ ctx, firstRun }) {
  const { isAdmin, project, m } = ctx;
  return html`<div class="page">
    <div class="page-head"><div><h1>${firstRun ? 'Welcome! Create your first project' : 'Settings'}</h1>
      ${!isAdmin && html`<p class="muted">Only admins can change settings. You can still export data.</p>`}</div></div>
    ${isAdmin && html`<${Projects} ctx=${ctx} firstRun=${firstRun} />`}
    ${project && m && isAdmin && html`
      <${ProjectDetails} ctx=${ctx} key=${'pd' + project.id} />
      <div class="grid2">
        <${Environments} ctx=${ctx} />
        <${Solutions} ctx=${ctx} />
      </div>`}
    ${!firstRun && html`<${Members} ctx=${ctx} />`}
    ${project && m && html`<${Export} ctx=${ctx} />`}
  </div>`;
}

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

  return html`<section class="card">
    <div class="card-head"><h2>Projects</h2></div>
    ${projects.length > 0 && html`<div class="proj-list">${projects.map((p) => html`
      <button class=${'proj-item' + (p.id === project?.id ? ' on' : '')} onClick=${() => ctx.selectProject(p.id)}>
        <span class="strong">${p.name}</span><span class="muted sm">created ${fmtDate(p.created_at, false)}</span>
      </button>`)}</div>`}
    <form class="inline-form" onSubmit=${create}>
      <input placeholder=${firstRun ? 'Project name, e.g. Customer Portal' : 'New project name'} value=${name} onInput=${(e) => setName(e.target.value)} />
      <label class="check"><input type="checkbox" checked=${tpl} onChange=${(e) => setTpl(e.target.checked)} /> Start with the Power Platform template</label>
      <button class="btn primary" disabled=${busy}>${Icon('plus')} Create project</button>
    </form>
    ${tpl && html`<p class="hint">Template adds environments Dev → UAT → Stage → Prod, and solutions Application, Flows and Portal with common categories (Tables, Forms, Power Automate Flows, Site Settings, Web Templates…). You can change everything afterwards.</p>`}
  </section>`;
}

function ProjectDetails({ ctx }) {
  const { project } = ctx;
  const [name, setName] = useState(project.name);
  const [desc, setDesc] = useState(project.description);
  const [stale, setStale] = useState(project.stale_days);
  const [busy, run] = useBusy();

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

  return html`<section class="card">
    <div class="card-head"><h2>Project: ${project.name}</h2></div>
    <form onSubmit=${save}>
      <div class="form-grid">
        <label>Name<input value=${name} onInput=${(e) => setName(e.target.value)} /></label>
        <label>Commit reminder after (days)<input type="number" min="1" max="60" value=${stale} onInput=${(e) => setStale(e.target.value)} /></label>
        <div></div>
        <label class="span3">Description<input value=${desc} onInput=${(e) => setDesc(e.target.value)} placeholder="Optional" /></label>
      </div>
      <div class="row between"><button type="button" class="btn ghost danger-text" onClick=${del}>Delete project</button>
        <button class="btn primary" disabled=${busy}>Save</button></div>
    </form>
  </section>`;
}

function NameRow({ item, table, list, index, ctx, extra }) {
  const [name, setName] = useState(item.name);
  useEffect(() => setName(item.name), [item.name]);
  const save = async () => {
    const v = name.trim();
    if (!v || v === item.name) { setName(item.name); return; }
    try { await db.update(table, { id: item.id }, { name: v }); toast('Renamed'); ctx.reload(); } catch (e) { toastError(e); setName(item.name); }
  };
  return html`<div class="name-row">
    <input class="name-input" value=${name} onInput=${(e) => setName(e.target.value)} onBlur=${save} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} aria-label="Name" />
    <button class="icon-btn" title="Move up" aria-label="Move up" disabled=${index === 0} onClick=${() => move(table, list, index, -1, ctx.reload)}>${Icon('up', 16)}</button>
    <button class="icon-btn" title="Move down" aria-label="Move down" disabled=${index === list.length - 1} onClick=${() => move(table, list, index, 1, ctx.reload)}>${Icon('down', 16)}</button>
    <button class="icon-btn" title="Delete" aria-label="Delete" onClick=${extra.onDelete}>${Icon('trash', 16)}</button>
  </div>`;
}

function AddRow({ placeholder, onAdd }) {
  const [v, setV] = useState('');
  const [busy, run] = useBusy();
  const submit = (e) => { e.preventDefault(); if (!v.trim()) return; run(async () => { await onAdd(v.trim()); setV(''); }); };
  return html`<form class="add-row" onSubmit=${submit}><input placeholder=${placeholder} value=${v} onInput=${(e) => setV(e.target.value)} />
    <button class="btn sm" disabled=${busy}>${Icon('plus', 15)} Add</button></form>`;
}

const nextOrder = (list) => Math.max(0, ...list.map((x) => x.sort_order)) + 10;

function Environments({ ctx }) {
  const { m, project } = ctx;
  const del = (env) => async () => {
    const n = m.deps.filter((d) => d.environment_id === env.id).length;
    if (!(await ask({ title: `Delete environment "${env.name}"?`, body: n ? `Its ${n} deployment record(s) will be deleted too.` : '', ok: 'Delete', danger: true }))) return;
    try { await db.remove('environments', { id: env.id }); toast('Environment deleted'); ctx.reload(); } catch (e) { toastError(e); }
  };
  return html`<section class="card">
    <div class="card-head"><h2>Environments</h2><span class="muted sm">in deployment order</span></div>
    ${m.envs.length === 0 && html`<${Empty} title="No environments" />`}
    ${m.envs.map((e, i) => html`<${NameRow} key=${e.id} item=${e} table="environments" list=${m.envs} index=${i} ctx=${ctx} extra=${{ onDelete: del(e) }} />`)}
    <${AddRow} placeholder="e.g. UAT" onAdd=${async (name) => { await db.insert('environments', { project_id: project.id, name, sort_order: nextOrder(m.envs) }); toast('Environment added'); await ctx.reload(); }} />
  </section>`;
}

function Solutions({ ctx }) {
  const { m, project } = ctx;
  const delSol = (s) => async () => {
    const n = m.changes.filter((c) => c.solution_id === s.id).length;
    if (!(await ask({ title: `Delete solution "${s.name}"?`, body: n ? `Its ${n} logged change(s) will be deleted too.` : 'Its categories will be removed.', ok: 'Delete', danger: true }))) return;
    try { await db.remove('solutions', { id: s.id }); toast('Solution deleted'); ctx.reload(); } catch (e) { toastError(e); }
  };
  const delCat = async (c) => {
    if (!(await ask({ title: `Remove category "${c.name}"?`, body: 'Changes in it stay, but show as "—".', ok: 'Remove', danger: true }))) return;
    try { await db.remove('categories', { id: c.id }); ctx.reload(); } catch (e) { toastError(e); }
  };
  return html`<section class="card">
    <div class="card-head"><h2>Solutions & categories</h2></div>
    ${m.sols.length === 0 && html`<${Empty} title="No solutions" />`}
    ${m.sols.map((s, i) => {
      const cats = m.catsBySol.get(s.id) || [];
      return html`<div class="sol-block" key=${s.id}>
        <${NameRow} item=${s} table="solutions" list=${m.sols} index=${i} ctx=${ctx} extra=${{ onDelete: delSol(s) }} />
        <div class="chips edit">
          ${cats.map((c) => html`<span class="chip">${c.name}<button class="chip-x" title="Remove" aria-label=${'Remove ' + c.name} onClick=${() => delCat(c)}>${Icon('x', 12)}</button></span>`)}
          <${AddRow} placeholder="Add category" onAdd=${async (name) => { await db.insert('categories', { solution_id: s.id, name, sort_order: nextOrder(cats) }); await ctx.reload(); }} />
        </div>
      </div>`;
    })}
    <${AddRow} placeholder="New solution, e.g. Flows" onAdd=${async (name) => { await db.insert('solutions', { project_id: project.id, name, sort_order: nextOrder(m.sols) }); toast('Solution added'); await ctx.reload(); }} />
  </section>`;
}

function Members({ ctx }) {
  const { members, me, isAdmin } = ctx;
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
    if (!(await ask({ title: `Remove ${mm.email}?`, body: 'They will lose access. Their logged changes stay.', ok: 'Remove', danger: true }))) return;
    try { await db.remove('members', { email: mm.email }); toast('Removed'); ctx.reload(); } catch (e) { toastError(e); }
  };

  return html`<section class="card">
    <div class="card-head"><h2>Team members</h2><span class="muted sm">Only these emails can see the data</span></div>
    <div class="table-wrap"><table class="tbl mid">
      <thead><tr><th>Email</th><th>Display name</th><th>Role</th><th></th></tr></thead>
      <tbody>${members.map((mm) => html`<tr key=${mm.email}>
        <td>${mm.email}${mm.email === me.email && html` <span class="pill blue sm">you</span>`}</td>
        <td>${isAdmin ? html`<input class="name-input" value=${mm.display_name} onChange=${(e) => update(mm, { display_name: e.target.value.trim() })} aria-label="Display name" />` : mm.display_name}</td>
        <td>${isAdmin && mm.email !== me.email ? html`<select value=${mm.role} onChange=${(e) => update(mm, { role: e.target.value })} aria-label="Role"><option value="member">Member</option><option value="admin">Admin</option></select>` : html`<span class="pill gray">${mm.role === 'admin' ? 'Admin' : 'Member'}</span>`}</td>
        <td class="actions">${isAdmin && mm.email !== me.email && html`<button class="icon-btn" title="Remove" aria-label="Remove" onClick=${() => remove(mm)}>${Icon('trash', 16)}</button>`}</td>
      </tr>`)}</tbody>
    </table></div>
    ${isAdmin && html`<form class="inline-form" onSubmit=${add}>
      <input type="email" placeholder="teammate@company.com" value=${email} onInput=${(e) => setEmail(e.target.value)} />
      <input placeholder="Display name" value=${name} onInput=${(e) => setName(e.target.value)} />
      <select value=${role} onChange=${(e) => setRole(e.target.value)} aria-label="Role"><option value="member">Member</option><option value="admin">Admin</option></select>
      <button class="btn primary" disabled=${busy}>${Icon('plus')} Add member</button>
    </form>
    <p class="hint">After adding them, send the app link. They choose "Create account" with this same email and set their own password.</p>`}
  </section>`;
}

function Export({ ctx }) {
  const { project, m, members } = ctx;
  const exp = () => {
    downloadJson(`${project.name.replace(/[^\w-]+/g, '_')}_${new Date().toISOString().slice(0, 10)}.json`, {
      exported_at: new Date().toISOString(), project, members,
      environments: m.envs, solutions: m.sols, categories: m.cats, commits: m.commits, changes: m.changes, deployments: m.deps,
    });
  };
  return html`<section class="card"><div class="card-head"><h2>Backup</h2></div>
    <div class="row between wrap gap"><p class="muted">Download everything in this project as a JSON file.</p>
    <button class="btn ghost" onClick=${exp}>${Icon('download')} Export JSON</button></div></section>`;
}
