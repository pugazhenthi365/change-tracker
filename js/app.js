import { html, render, useState, useEffect, useMemo, useCallback } from './vendor.js';
import { db, auth, configured } from './lib.js';
import { APP_NAME } from './config.js';
import { buildModel } from './model.js';
import { Toasts, ConfirmHost, Icon, toastError, useBusy } from './ui.js';
import { Dashboard } from './views/dashboard.js';
import { Changes } from './views/changes.js';
import { CommitView } from './views/commit.js';
import { Deployments } from './views/deployments.js';
import { Settings } from './views/settings.js';

document.title = APP_NAME;

// ---------------- Routing (#/page?key=value) ----------------
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [page, qs] = h.split('?');
  return { page: page || 'dashboard', params: Object.fromEntries(new URLSearchParams(qs || '')) };
}
export function go(page, params) {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  location.hash = `#/${page}${qs}`;
}
function useRoute() {
  const [r, setR] = useState(parseHash());
  useEffect(() => {
    const on = () => { setR(parseHash()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

const NAV = [
  ['dashboard', 'Dashboard'],
  ['changes', 'Changes'],
  ['commit', 'Commit'],
  ['deploy', 'Deployments'],
  ['settings', 'Settings'],
];

// ---------------- Root ----------------
function App() {
  const [session, setSession] = useState(undefined);
  useEffect(() => {
    if (!configured) return;
    auth.getSession().then(setSession);
    return auth.onChange(setSession);
  }, []);

  if (!configured) return html`<${SetupNeeded} />`;
  if (session === undefined) return html`<div class="boot">Loading…</div>`;
  if (!session) return html`<${Login} />`;
  return html`<${Workspace} email=${session.user.email.toLowerCase()} />`;
}

function SetupNeeded() {
  return html`<div class="auth-wrap"><div class="auth-card">
    <div class="brand-lg">${Icon('commit', 26)} ${APP_NAME}</div>
    <h2>Almost there</h2>
    <p class="muted">Open <code>js/config.js</code> and paste your Supabase Project URL and anon key, then reload this page. The README has the full steps.</p>
  </div></div>`;
}

function Login() {
  const [mode, setMode] = useState('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, run] = useBusy();
  const submit = (e) => {
    e.preventDefault();
    setMsg('');
    run(async () => {
      if (mode === 'in') await auth.signIn(email.trim(), pw);
      else {
        const r = await auth.signUp(email.trim(), pw);
        if (r.needsConfirm) setMsg('Account created. Check your inbox to confirm your email, then sign in. (Your admin can turn email confirmation off in Supabase.)');
      }
    });
  };
  return html`<div class="auth-wrap"><form class="auth-card" onSubmit=${submit}>
    <div class="brand-lg">${Icon('commit', 26)} ${APP_NAME}</div>
    <p class="muted">Track every Power Platform change until it is committed and deployed.</p>
    <div class="seg full">
      <button type="button" class=${mode === 'in' ? 'on' : ''} onClick=${() => setMode('in')}>Sign in</button>
      <button type="button" class=${mode === 'up' ? 'on' : ''} onClick=${() => setMode('up')}>Create account</button>
    </div>
    <label>Work email<input type="email" required autocomplete="email" value=${email} onInput=${(e) => setEmail(e.target.value)} /></label>
    <label>Password<input type="password" required minlength="6" autocomplete=${mode === 'in' ? 'current-password' : 'new-password'} value=${pw} onInput=${(e) => setPw(e.target.value)} /></label>
    <button class="btn primary full" disabled=${busy}>${busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
    ${mode === 'up' && html`<p class="hint">Use the email your admin added to the team list.</p>`}
    ${msg && html`<p class="note">${msg}</p>`}
  </form></div>`;
}

function NotOnTeam({ email }) {
  return html`<div class="auth-wrap"><div class="auth-card">
    <div class="brand-lg">${Icon('commit', 26)} ${APP_NAME}</div>
    <h2>Not on the team list yet</h2>
    <p class="muted">You're signed in as <strong>${email}</strong>, but this email hasn't been added to the team. Ask your admin to add it in Settings → Team members, then reload.</p>
    <div class="row gap"><button class="btn primary" onClick=${() => location.reload()}>Reload</button>
    <button class="btn ghost" onClick=${() => auth.signOut()}>Sign out</button></div>
  </div></div>`;
}

// ---------------- Signed-in workspace ----------------
function Workspace({ email }) {
  const route = useRoute();
  const [members, setMembers] = useState(null);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState(localStorage.getItem('ct.project') || '');
  const [raw, setRaw] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadBase = useCallback(async () => {
    try {
      await db.rpc('bootstrap_admin', {}); // first user on an empty team becomes admin
      const [mem, projs] = await Promise.all([
        db.list('members', { order: ['added_at', true] }),
        db.list('projects', { order: ['created_at', true] }),
      ]);
      setMembers(mem);
      setProjects(projs);
    } catch (e) { toastError(e); setMembers((m) => m || []); }
  }, []);

  const project = projects.find((p) => p.id === projectId) || projects[0] || null;
  const pid = project?.id;

  const loadProject = useCallback(async () => {
    if (!pid) { setRaw(null); return; }
    setLoading(true);
    try {
      const eq = { project_id: pid };
      const [envs, sols, commits, changes, deps] = await Promise.all([
        db.list('environments', { eq, order: ['sort_order', true] }),
        db.list('solutions', { eq, order: ['sort_order', true] }),
        db.list('commits', { eq, order: ['seq', false] }),
        db.list('changes', { eq, order: ['created_at', false] }),
        db.list('deployments', { eq, order: ['deployed_at', false] }),
      ]);
      const cats = sols.length ? await db.list('categories', { inn: { solution_id: sols.map((s) => s.id) }, order: ['sort_order', true] }) : [];
      setRaw({ pid, envs, sols, cats, commits, changes, deps });
    } catch (e) { toastError(e); }
    finally { setLoading(false); }
  }, [pid]);

  useEffect(() => { loadBase(); }, [loadBase]);
  useEffect(() => { loadProject(); }, [loadProject]);

  // keep everyone's screen fresh: reload when the tab gets focus and every minute
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') { loadBase(); loadProject(); } };
    window.addEventListener('focus', refresh);
    const t = setInterval(refresh, 60000);
    return () => { window.removeEventListener('focus', refresh); clearInterval(t); };
  }, [loadBase, loadProject]);

  const m = useMemo(() => (raw && raw.pid === pid ? buildModel(raw) : null), [raw, pid]);

  if (members === null) return html`<div class="boot">Loading…</div>`;
  const me = members.find((x) => x.email === email);
  if (!me) return html`<${NotOnTeam} email=${email} />`;

  const nameOf = (em) => {
    const mm = members.find((x) => x.email === em);
    return (mm && mm.display_name) || (em ? em.split('@')[0] : '—');
  };
  const selectProject = (id) => { localStorage.setItem('ct.project', id); setProjectId(id); };
  const reload = async () => { await Promise.all([loadBase(), loadProject()]); };

  const ctx = { me, isAdmin: me.role === 'admin', members, projects, project, m, nameOf, reload, selectProject, go, params: route.params };

  let body;
  if (!project) {
    body = route.page === 'settings' || ctx.isAdmin
      ? html`<${Settings} ctx=${ctx} firstRun=${true} />`
      : html`<div class="card"><h2>No projects yet</h2><p class="muted">Ask your admin to create the first project.</p></div>`;
  } else if (!m) {
    body = html`<div class="boot inline">Loading ${project.name}…</div>`;
  } else {
    const View = { dashboard: Dashboard, changes: Changes, commit: CommitView, deploy: Deployments, settings: Settings }[route.page] || Dashboard;
    body = html`<${View} ctx=${ctx} key=${route.page + pid} />`;
  }

  const waiting = m ? m.uncommitted.length : 0;
  return html`<div class="shell">
    <header class="top">
      <div class="top-inner">
        <a class="brand" href="#/dashboard">${Icon('commit', 22)} <span>${APP_NAME}</span></a>
        ${projects.length > 0 && html`<select class="proj-select" aria-label="Project" value=${project?.id} onChange=${(e) => selectProject(e.target.value)}>
          ${projects.map((p) => html`<option value=${p.id}>${p.name}</option>`)}
        </select>`}
        <nav class="nav">
          ${NAV.map(([k, label]) => html`<a href=${'#/' + k} class=${route.page === k || (k === 'dashboard' && !NAV.some(([n]) => n === route.page)) ? 'on' : ''}>
            ${label}${k === 'commit' && waiting > 0 ? html`<span class="count">${waiting}</span>` : ''}
          </a>`)}
        </nav>
        <div class="who">
          <button class="icon-btn light" title="Refresh" aria-label="Refresh" onClick=${reload}><span class=${loading ? 'spin' : ''}>${Icon('refresh')}</span></button>
          <span class="avatar" title=${me.email}>${nameOf(me.email).slice(0, 1).toUpperCase()}</span>
          <span class="who-name">${nameOf(me.email)}</span>
          <button class="icon-btn light" title="Sign out" aria-label="Sign out" onClick=${() => auth.signOut()}>${Icon('logout')}</button>
        </div>
      </div>
    </header>
    <main class="main">${body}</main>
  </div>`;
}

render(html`<${App} /><${Toasts} /><${ConfirmHost} />`, document.getElementById('app'));
