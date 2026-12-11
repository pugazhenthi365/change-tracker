// Turns the raw rows of one project into everything the screens need.
const bySort = (a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name);

export function buildModel(raw) {
  const envs = [...raw.envs].sort(bySort);
  const sols = [...raw.sols].sort(bySort);
  const cats = [...raw.cats].sort(bySort);
  const commits = [...raw.commits].sort((a, b) => b.seq - a.seq);
  const changes = [...raw.changes].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const deps = [...raw.deps].sort((a, b) => b.deployed_at.localeCompare(a.deployed_at));

  const commitById = new Map(commits.map((c) => [c.id, c]));
  const solById = new Map(sols.map((s) => [s.id, s]));
  const catById = new Map(cats.map((c) => [c.id, c]));
  const envById = new Map(envs.map((e) => [e.id, e]));
  const catsBySol = new Map(sols.map((s) => [s.id, cats.filter((c) => c.solution_id === s.id)]));

  const seqOf = (ch) => (ch.commit_id ? commitById.get(ch.commit_id)?.seq ?? null : null);
  const uncommitted = changes.filter((c) => !c.commit_id);
  const changeCount = new Map();
  for (const ch of changes) if (ch.commit_id) changeCount.set(ch.commit_id, (changeCount.get(ch.commit_id) || 0) + 1);

  const envStatus = envs.map((env) => {
    const envDeps = deps.filter((d) => d.environment_id === env.id);
    const lastOk = envDeps.find((d) => d.status === 'Succeeded') || null;
    const lastAttempt = envDeps[0] || null;
    const seq = lastOk ? commitById.get(lastOk.commit_id)?.seq ?? 0 : 0;
    const behind = commits.filter((c) => c.seq > seq);
    const pending = changes.filter((ch) => { const s = seqOf(ch); return s != null && s > seq; });
    const lastFailed = lastAttempt && lastAttempt.status === 'Failed' ? lastAttempt : null;
    return { env, lastOk, lastAttempt, lastFailed, seq, behind, pending };
  });
  const envSeq = new Map(envStatus.map((s) => [s.env.id, s.seq]));

  return {
    envs, sols, cats, commits, changes, deps, uncommitted,
    commitById, solById, catById, envById, catsBySol, changeCount, envStatus, envSeq, seqOf,
    lastCommit: commits[0] || null,
    lastDeploy: deps.find((d) => d.status === 'Succeeded') || null,
    solName: (id) => solById.get(id)?.name || 'Unknown solution',
    catName: (id) => (id ? catById.get(id)?.name || '—' : '—'),
    // environments where a given commit is live
    envsWith: (seq) => envStatus.filter((s) => s.seq >= seq).map((s) => s.env),
  };
}

// Group changes as Solution → Category → items, in the configured order.
export function groupChanges(list, m) {
  const out = [];
  const solOrder = [...m.sols.map((s) => s.id)];
  const bySol = new Map();
  for (const ch of list) {
    if (!bySol.has(ch.solution_id)) bySol.set(ch.solution_id, []);
    bySol.get(ch.solution_id).push(ch);
  }
  const solIds = [...bySol.keys()].sort((a, b) => solOrder.indexOf(a) - solOrder.indexOf(b));
  for (const sid of solIds) {
    const items = bySol.get(sid);
    const catOrder = (m.catsBySol.get(sid) || []).map((c) => c.id);
    const byCat = new Map();
    for (const ch of items) {
      const k = ch.category_id || '';
      if (!byCat.has(k)) byCat.set(k, []);
      byCat.get(k).push(ch);
    }
    const catIds = [...byCat.keys()].sort((a, b) => {
      const ia = a ? catOrder.indexOf(a) : 9999, ib = b ? catOrder.indexOf(b) : 9999;
      return ia - ib;
    });
    out.push({
      solId: sid, solName: m.solName(sid), count: items.length,
      cats: catIds.map((cid) => ({
        catId: cid || null,
        catName: cid ? m.catName(cid) : 'Other',
        items: byCat.get(cid).sort((a, b) => a.created_at.localeCompare(b.created_at)),
      })),
    });
  }
  return out;
}

// Plain-text list, handy as a git commit body or a deployment checklist.
export function summaryText(groups, nameOf, title = '') {
  const lines = [];
  if (title) lines.push(title, '');
  for (const g of groups) {
    lines.push(`${g.solName} (${g.count})`);
    for (const c of g.cats) {
      for (const ch of c.items) {
        const extra = ch.details ? ` - ${ch.details.replace(/\s+/g, ' ').trim()}` : '';
        lines.push(`  - [${ch.change_type}] ${c.catName}: ${ch.component}${extra} (${nameOf(ch.author_email)})`);
      }
    }
    lines.push('');
  }
  return lines.join('\n').trim() + '\n';
}
