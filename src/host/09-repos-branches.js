
function ghFailureHttpStatus(run) {
  if (!run) return 502
  if (run.code === 401) return 401
  if (run.kind === 'rate_limit') return 429
  if (run.code === 403) return 403
  if (run.code === 404) return 404
  if (run.code === 409) return 409
  if (run.kind === 'timeout') return 504
  return 502
}

function sendGhFailure(res, run, extra) {
  sendJson(res, ghFailureHttpStatus(run), Object.assign({
    ok: false, error: (run && run.error) || 'GitHub 请求失败', kind: run && run.kind, retryAfter: run && run.retryAfter,
  }, extra || {}))
}

async function ghPagedList(firstPath, token, maxPages, ghFn = gh) {
  const all = []
  for (let page = 1; page <= maxPages; page++) {
    const sep = firstPath.includes('?') ? '&' : '?'
    const run = await ghFn(firstPath + sep + 'page=' + page, { token })
    if (run.ok !== true) return { ok: false, run }
    if (!Array.isArray(run.data)) return { ok: false, run: { ok: false, code: 502, kind: 'bad_response', error: 'GitHub 返回了无法识别的列表数据' } }
    all.push(...run.data)
    if (run.data.length < 100) return { ok: true, data: all, truncated: false }
  }
  return { ok: true, data: all, truncated: true }
}

async function handleRepos(res, deps) {
  const d = deps || {}
  const ghFn = typeof d.gh === 'function' ? d.gh : gh
  const readToken = typeof d.readToken === 'function' ? d.readToken : async () => (await readConfig()).token
  const maxPages = Number.isFinite(d.maxPages) && d.maxPages > 0 ? d.maxPages : MAX_REPO_PAGES
  const token = await readToken()
  const paged = await ghPagedList('/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member', token, maxPages, ghFn)
  if (paged.ok !== true) { sendGhFailure(res, paged.run); return }
  const repos = paged.data.filter((row) => row && typeof row === 'object' && typeof row.full_name === 'string').map((row) => ({
    fullName: row.full_name,
    name: typeof row.name === 'string' ? row.name : '',
    owner: row.owner && typeof row.owner.login === 'string' ? row.owner.login : '',
    private: row.private === true,
    defaultBranch: typeof row.default_branch === 'string' ? row.default_branch : '',
    pushedAt: row.pushed_at || null,
    language: row.language || null,
  }))
  sendJson(res, 200, { ok: true, repos, truncated: paged.ok === true ? paged.truncated === true : true })
}

async function handleBranches(url, res, deps) {
  const d = deps || {}
  const ghFn = typeof d.gh === 'function' ? d.gh : gh
  const readToken = typeof d.readToken === 'function' ? d.readToken : async () => (await readConfig()).token
  const maxPages = Number.isFinite(d.maxPages) && d.maxPages > 0 ? d.maxPages : MAX_BRANCH_PAGES
  const owner = url.searchParams.get('owner') || ''
  const repo = url.searchParams.get('repo') || ''
  if (owner === '' || repo === '') { sendJson(res, 400, { ok: false, error: '需要 owner 和 repo' }); return }
  if (!isValidRepoPart(owner) || !isValidRepoPart(repo)) { sendJson(res, 400, { ok: false, error: 'owner 或 repo 名称不合法' }); return }
  const token = await readToken()
  const base = '/repos/' + owner + '/' + repo
  // 仓库信息和第一页分支互不依赖，可并行请求；后续页仅在满 100 条时继续拉取。
  const [info, list] = await Promise.all([
    ghFn(base, { token }),
    ghFn(base + '/branches?per_page=100&page=1', { token }),
  ])
  if (info.ok !== true) { sendGhFailure(res, info); return }
  if (!info.data || typeof info.data !== 'object') { sendJson(res, 502, { ok: false, error: 'GitHub 返回了无法识别的仓库信息' }); return }
  const empty = info.data.size === 0
  if (list.ok !== true && (empty !== true && list.code !== 409)) {
    sendGhFailure(res, list, { defaultBranch: info.data.default_branch || '', empty: false, branches: [] })
    return
  }
  if (list.ok === true && !Array.isArray(list.data)) {
    sendJson(res, 502, { ok: false, error: 'GitHub 返回了无法识别的分支列表', defaultBranch: info.data.default_branch || '', empty: false, branches: [] })
    return
  }
  let rows = list.ok === true ? list.data.slice() : []
  let lastLen = rows.length
  let page = 1
  while (list.ok === true && lastLen >= 100 && page < maxPages) {
    page++
    const next = await ghFn(base + '/branches?per_page=100&page=' + page, { token })
    if (next.ok !== true) {
      sendGhFailure(res, next, { defaultBranch: typeof info.data.default_branch === 'string' ? info.data.default_branch : '', empty: false, branches: [] })
      return
    }
    if (!Array.isArray(next.data)) {
      sendJson(res, 502, { ok: false, error: 'GitHub 返回了无法识别的分支列表', defaultBranch: typeof info.data.default_branch === 'string' ? info.data.default_branch : '', empty: false, branches: [] })
      return
    }
    rows = rows.concat(next.data)
    lastLen = next.data.length
  }
  const branches = rows.map((row) => row && row.name).filter((name) => typeof name === 'string')
  sendJson(res, 200, {
    ok: true,
    error: null,
    defaultBranch: typeof info.data.default_branch === 'string' ? info.data.default_branch : '',
    empty,
    branches,
    truncated: page >= maxPages && lastLen >= 100,
  })
}

async function handleCommits(url, res, deps) {
  const d = deps || {}
  const ghFn = typeof d.gh === 'function' ? d.gh : gh
  const readToken = typeof d.readToken === 'function' ? d.readToken : async () => (await readConfig()).token
  const owner = url.searchParams.get('owner') || ''
  const repo = url.searchParams.get('repo') || ''
  const branch = url.searchParams.get('branch') || ''
  if (owner === '' || repo === '') { sendJson(res, 400, { ok: false, error: '需要 owner 和 repo' }); return }
  if (!isValidRepoPart(owner) || !isValidRepoPart(repo)) { sendJson(res, 400, { ok: false, error: 'owner 或 repo 名称不合法' }); return }
  if (branch !== '' && !isValidBranchName(branch)) { sendJson(res, 400, { ok: false, error: '分支名不合法' }); return }
  const token = await readToken()
  const q = '/repos/' + owner + '/' + repo + '/commits?per_page=10' + (branch === '' ? '' : '&sha=' + encodeURIComponent(branch))
  const run = await ghFn(q, { token })
  if (run.ok !== true) { sendGhFailure(res, run, { empty: run.code === 409 }); return }
  if (!Array.isArray(run.data)) { sendJson(res, 502, { ok: false, error: 'GitHub 返回了无法识别的提交列表' }); return }
  sendJson(res, 200, {
    ok: true,
    commits: run.data.filter((row) => row && typeof row.sha === 'string').map((row) => ({
      sha: row.sha.slice(0, 7),
      message: row.commit && row.commit.message ? row.commit.message.split('\n')[0] : '',
      date: row.commit && row.commit.author ? row.commit.author.date : '',
      author: row.commit && row.commit.author ? row.commit.author.name : '',
    })),
  })
}
