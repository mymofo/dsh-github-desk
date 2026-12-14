/**
 * dsh-github-desk — host half.
 *
 * 本地存 GitHub PAT，全部仓库操作只走 api.github.com（github.com 在部分网络不可达）：
 *   GET  /github-desk/status                      -> { ok, hasToken, login, avatar, configPath }
 *   POST /github-desk/token        body {token}   -> 校验并保存
 *   POST /github-desk/token/clear                 -> 清除
 *   GET  /github-desk/repos                       -> 我的仓库（最近更新 100 个）
 *   GET  /github-desk/branches?owner&repo         -> 分支 + 默认分支
 *   GET  /github-desk/commits?owner&repo&branch   -> 最近提交
 *   POST /github-desk/push         body {...}      -> 把本机目录用 Git Data API 提交上去
 */
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { request as httpsRequest } from 'node:https'
import tls from 'node:tls'

export const name = 'github-desk'
export const inject = ['webServer']

const API = 'https://api.github.com'
const CONFIG_PATH = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'github-desk.json')
const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_FILES = 300
const SKIP_DIRS = { '.git': true, 'node_modules': true, '.next': true, 'dist': true, 'build': true, '.cache': true }


// Node 自带的 fetch 只认内置根证书；走系统代理/杀软 MITM 时证书链在系统证书库里，会报 UNABLE_TO_VERIFY_LEAF_SIGNATURE。
// 这里并入系统证书库，和浏览器、curl 的信任范围一致。
const TRUSTED_CAS = (() => {
  try {
    const extra = typeof tls.getCACertificates === 'function' ? tls.getCACertificates('system') : []
    return Array.from(new Set([...(tls.rootCertificates || []), ...extra]))
  } catch (error) {
    return undefined
  }
})()

/** 最小 https 客户端：返回和 fetch 一样的 ok / status / text() / json()。 */
function httpsFetch(url, init) {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const headers = Object.assign({}, (init && init.headers) || {})
    const body = init && init.body !== undefined && init.body !== null ? String(init.body) : null
    if (body !== null) headers['content-length'] = Buffer.byteLength(body)
    const req = httpsRequest({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      method: (init && init.method) || 'GET',
      headers,
      ca: TRUSTED_CAS,
    }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        const status = res.statusCode || 0
        resolve({
          ok: status >= 200 && status < 300,
          status,
          text: () => Promise.resolve(text),
          json: () => Promise.resolve(JSON.parse(text)),
        })
      })
    })
    req.on('error', reject)
    const timeout = init && init.timeoutMs ? init.timeoutMs : 15000
    req.setTimeout(timeout, () => req.destroy(new Error('timeout')))
    if (body !== null) req.write(body)
    req.end()
  })
}

function sendJson(res, status, payload) {
  if (res.writableEnded || res.destroyed) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

function isSameOrigin(req) {
  const origin = req.headers.origin
  if (typeof origin !== 'string' || origin === '') return true
  const host = req.headers.host
  if (typeof host !== 'string' || host === '') return false
  try {
    return new URL(origin).host === host
  } catch (error) {
    return false
  }
}

function readJson(req, limitBytes) {
  return new Promise((resolve) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > (limitBytes || 1024 * 1024)) {
        resolve({ ok: false, error: '请求体太大' })
        try { req.destroy() } catch (error) {}
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (text === '') {
        resolve({ ok: true, value: {} })
        return
      }
      try {
        const value = JSON.parse(text)
        resolve({ ok: true, value: value === null ? {} : value })
      } catch (error) {
        resolve({ ok: false, error: '请求体不是合法 JSON' })
      }
    })
    req.on('error', () => resolve({ ok: false, error: '读取请求体失败' }))
  })
}

async function readConfig() {
  try {
    const text = await readFile(CONFIG_PATH, 'utf8')
    const parsed = JSON.parse(text)
    return {
      token: typeof parsed.token === 'string' ? parsed.token : '',
      login: typeof parsed.login === 'string' ? parsed.login : '',
      avatar: typeof parsed.avatar === 'string' ? parsed.avatar : '',
    }
  } catch (error) {
    return { token: '', login: '', avatar: '' }
  }
}

async function saveConfig(config) {
  await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8')
}

/** 统一请求：把 GitHub 的 status + message 翻成中文提示。 */
async function gh(path, options) {
  const config = await readConfig()
  if (config.token === '') return { ok: false, code: 401, error: '还没填 GitHub token' }
  const opts = options || {}
  let res
  try {
    res = await httpsFetch(API + path, {
      method: opts.method || 'GET',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: 'Bearer ' + config.token,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'dsh-github-desk',
        ...(opts.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      timeoutMs: opts.timeoutMs || 15000,
    })
  } catch (error) {
    return { ok: false, code: 0, error: '连不上 api.github.com：' + String((error && error.message) || error) }
  }
  const text = await res.text()
  let data = null
  if (text !== '') {
    try { data = JSON.parse(text) } catch (error) { data = null }
  }
  if (res.ok === true) return { ok: true, data }
  const message = data && typeof data.message === 'string' ? data.message : text.slice(0, 200)
  const hint = {
    401: 'token 无效或已过期，请重新生成',
    403: '权限不足或触发限流：token 需要 Contents: Read and write',
    404: '仓库/分支不存在，或 token 没有这个仓库的权限',
    409: '仓库还是空的（没有任何 commit）',
    422: '参数不合法（常见：分支已存在、或 tree 里有无效条目）',
  }[res.status]
  return { ok: false, code: res.status, error: (hint ? hint + ' — ' : '') + message }
}

/** 递归收集目录里的文件（跳过 .git/node_modules 等，超过 100MB 的跳过并记下）。 */
async function collectFiles(root, maxFiles) {
  const files = []
  const skipped = []
  const rootAbs = root.replace(/[\\/]+$/, '')
  async function walk(dir) {
    if (files.length >= maxFiles) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      skipped.push({ path: dir, reason: '读不到目录：' + String((error && error.code) || error) })
      return
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) return
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS[entry.name] === true) continue
        await walk(full)
        continue
      }
      if (entry.isFile() !== true) continue
      let info
      try { info = await stat(full) } catch (error) { continue }
      const rel = full.slice(rootAbs.length).split(sep).join('/').replace(/^\/+/, '')
      if (info.size > MAX_FILE_BYTES) {
        skipped.push({ path: rel, reason: '超过 100MB，GitHub 单文件硬上限（更大的文件要 Git LFS）' })
        continue
      }
      files.push({ path: rel, abs: full, size: info.size })
    }
  }
  await walk(rootAbs)
  return { root: rootAbs, files, skipped }
}

async function fetchAvatarData(url) {
  if (typeof url !== 'string' || url === '') return ''
  try {
    const res = await httpsFetch(url, { headers: { 'User-Agent': 'dsh-github-desk' }, timeoutMs: 8000 })
    if (!res.ok) return ''
    const type = res.headers.get('content-type') || 'image/png'
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length === 0 || buf.length > 512 * 1024) return ''
    return 'data:' + type + ';base64,' + buf.toString('base64')
  } catch (error) {
    return ''
  }
}

async function handleStatus(res) {
  const config = await readConfig()
  if (config.token === '') {
    sendJson(res, 200, { ok: true, hasToken: false, login: '', avatar: '', configPath: CONFIG_PATH })
    return
  }
  if (config.avatarData !== '' && config.login !== '') {
    sendJson(res, 200, {
      ok: true,
      hasToken: true,
      login: config.login,
      avatar: config.avatar,
      avatarData: config.avatarData,
      tokenValid: true,
      tokenError: null,
      configPath: CONFIG_PATH,
    })
    return
  }
  const me = await gh('/user')
  sendJson(res, 200, {
    ok: true,
    hasToken: true,
    login: me.ok === true ? me.data.login : config.login,
    avatar: me.ok === true ? me.data.avatar_url : config.avatar,
    avatarData: config.avatarData || '',
    tokenValid: me.ok === true,
    tokenError: me.ok === true ? null : me.error,
    configPath: CONFIG_PATH,
  })
}

async function handleToken(req, res) {
  const body = await readJson(req, 64 * 1024)
  if (body.ok !== true) { sendJson(res, 400, { ok: false, error: body.error }); return }
  const token = typeof body.value.token === 'string' ? body.value.token.trim() : ''
  if (token === '') { sendJson(res, 400, { ok: false, error: 'token 不能为空' }); return }
  await saveConfig({ token, login: '', avatar: '' })
  const me = await gh('/user')
  if (me.ok !== true) {
    await saveConfig({ token: '', login: '', avatar: '' })
    sendJson(res, 400, { ok: false, error: me.error })
    return
  }
  const config = { token, login: me.data.login, avatar: me.data.avatar_url }
  const cachedAvatar = await fetchAvatarData(me.data.avatar_url)
  if (cachedAvatar !== '') config.avatarData = cachedAvatar
  await saveConfig(config)
  sendJson(res, 200, { ok: true, login: config.login, avatar: config.avatar, avatarData: config.avatarData || '' })
}

async function handleRepos(res) {
  const run = await gh('/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member')
  if (run.ok !== true) { sendJson(res, 500, { ok: false, error: run.error }); return }
  const repos = run.data.map((row) => ({
    fullName: row.full_name,
    name: row.name,
    owner: row.owner ? row.owner.login : '',
    private: row.private === true,
    defaultBranch: row.default_branch,
    pushedAt: row.pushed_at,
    language: row.language,
  }))
  sendJson(res, 200, { ok: true, repos })
}

async function handleBranches(url, res) {
  const owner = url.searchParams.get('owner') || ''
  const repo = url.searchParams.get('repo') || ''
  if (owner === '' || repo === '') { sendJson(res, 400, { ok: false, error: '需要 owner 和 repo' }); return }
  const info = await gh('/repos/' + owner + '/' + repo)
  const list = await gh('/repos/' + owner + '/' + repo + '/branches?per_page=100')
  sendJson(res, list.ok === true ? 200 : 500, {
    ok: list.ok === true,
    error: list.ok === true ? null : list.error,
    defaultBranch: info.ok === true ? info.data.default_branch : '',
    empty: info.ok === true ? info.data.size === 0 : false,
    branches: list.ok === true ? list.data.map((row) => row.name) : [],
  })
}

async function handleCommits(url, res) {
  const owner = url.searchParams.get('owner') || ''
  const repo = url.searchParams.get('repo') || ''
  const branch = url.searchParams.get('branch') || ''
  if (owner === '' || repo === '') { sendJson(res, 400, { ok: false, error: '需要 owner 和 repo' }); return }
  const q = '/repos/' + owner + '/' + repo + '/commits?per_page=10' + (branch === '' ? '' : '&sha=' + encodeURIComponent(branch))
  const run = await gh(q)
  if (run.ok !== true) { sendJson(res, 500, { ok: false, error: run.error, empty: run.code === 409 }); return }
  sendJson(res, 200, {
    ok: true,
    commits: run.data.map((row) => ({
      sha: row.sha.slice(0, 7),
      message: row.commit && row.commit.message ? row.commit.message.split('\n')[0] : '',
      date: row.commit && row.commit.author ? row.commit.author.date : '',
      author: row.commit && row.commit.author ? row.commit.author.name : '',
    })),
  })
}

/** 推送：blob -> tree(base_tree) -> commit(parents) -> 更新 ref。 */
async function handlePush(req, res) {
  const body = await readJson(req, 256 * 1024)
  if (body.ok !== true) { sendJson(res, 400, { ok: false, error: body.error }); return }
  const input = body.value || {}
  const owner = typeof input.owner === 'string' ? input.owner : ''
  const repo = typeof input.repo === 'string' ? input.repo : ''
  const branch = typeof input.branch === 'string' && input.branch !== '' ? input.branch : 'main'
  const dir = typeof input.dir === 'string' ? input.dir : ''
  const message = typeof input.message === 'string' && input.message.trim() !== '' ? input.message.trim() : 'update from dsh-github-desk'
  if (owner === '' || repo === '' || dir === '') {
    sendJson(res, 400, { ok: false, error: '需要 owner、repo 和本地目录 dir' })
    return
  }
  if (existsSync(dir) !== true) { sendJson(res, 400, { ok: false, error: '本地目录不存在：' + dir }); return }
  const collected = await collectFiles(dir, MAX_FILES)
  if (collected.files.length === 0) { sendJson(res, 400, { ok: false, error: '目录里没有可提交的文件（可能全是 node_modules / 空目录）' }); return }

  const head = await gh('/repos/' + owner + '/' + repo + '/git/ref/heads/' + encodeURIComponent(branch))
  let parentSha = null
  let baseTree = null
  let headOk = head.ok === true
  if (headOk === true) {
    parentSha = head.data.object.sha
    const commit = await gh('/repos/' + owner + '/' + repo + '/git/commits/' + parentSha)
    if (commit.ok === true) baseTree = commit.data.tree.sha
  } else if (head.code !== 409 && head.code !== 404) {
    sendJson(res, 500, { ok: false, error: '读取分支失败：' + head.error })
    return
  }

  // 空仓库（还没有任何 commit）时 GitHub 的 Git Data API 一律回 409「Git Repository is empty」，
  // blob / tree / commit 都做不了。先用 Contents API 放第一个文件把分支建出来，再走正常的 tree 流程。
  if (headOk !== true) {
    const first = collected.files[0]
    let bytes = null
    try { bytes = await readFile(first.abs) } catch (error) { bytes = null }
    if (bytes === null) {
      sendJson(res, 500, { ok: false, error: '仓库是空的，且第一个文件读不到：' + first.path })
      return
    }
    const putPath = '/repos/' + owner + '/' + repo + '/contents/' + first.path.split('/').map(encodeURIComponent).join('/')
    const encoded = bytes.toString('base64')
    let put = await gh(putPath, { method: 'PUT', body: { message, content: encoded, branch } })
    if (put.ok !== true && put.code === 422) {
      put = await gh(putPath, { method: 'PUT', body: { message, content: encoded } })
    }
    if (put.ok !== true) {
      sendJson(res, 500, { ok: false, error: '仓库是空的，先建初始提交也失败了：' + put.error })
      return
    }
    const again = await gh('/repos/' + owner + '/' + repo + '/git/ref/heads/' + encodeURIComponent(branch))
    if (again.ok !== true) {
      sendJson(res, 500, { ok: false, error: '初始提交建好了但读不到分支：' + again.error })
      return
    }
    parentSha = again.data.object.sha
    const boot = await gh('/repos/' + owner + '/' + repo + '/git/commits/' + parentSha)
    if (boot.ok === true) baseTree = boot.data.tree.sha
    headOk = true
  }

  const entries = []
  const failed = []
  for (let i = 0; i < collected.files.length; i += 8) {
    const slice = collected.files.slice(i, i + 8)
    const results = await Promise.all(slice.map(async (file) => {
      let content
      try { content = await readFile(file.abs) } catch (error) { return { file, error: '读不到文件' } }
      const blob = await gh('/repos/' + owner + '/' + repo + '/git/blobs', {
        method: 'POST',
        body: { content: content.toString('base64'), encoding: 'base64' },
      })
      if (blob.ok !== true) return { file, error: blob.error }
      return { file, sha: blob.data.sha }
    }))
    for (const row of results) {
      if (row.error !== undefined) { failed.push({ path: row.file.path, reason: row.error }); continue }
      entries.push({ path: row.file.path, mode: '100644', type: 'blob', sha: row.sha })
    }
  }
  if (entries.length === 0) {
    sendJson(res, 500, {
      ok: false,
      error: '所有文件都上传失败了' + (failed.length > 0 ? '：' + failed[0].path + ' → ' + failed[0].reason : ''),
      failed,
    })
    return
  }

  const tree = await gh('/repos/' + owner + '/' + repo + '/git/trees', {
    method: 'POST',
    body: baseTree === null ? { tree: entries } : { base_tree: baseTree, tree: entries },
  })
  if (tree.ok !== true) { sendJson(res, 500, { ok: false, error: '建 tree 失败：' + tree.error, failed }); return }

  const commitBody = { message, tree: tree.data.sha }
  if (parentSha !== null) commitBody.parents = [parentSha]
  const commit = await gh('/repos/' + owner + '/' + repo + '/git/commits', { method: 'POST', body: commitBody })
  if (commit.ok !== true) { sendJson(res, 500, { ok: false, error: '建 commit 失败：' + commit.error, failed }); return }

  const refPath = '/repos/' + owner + '/' + repo + '/git/refs/heads/' + encodeURIComponent(branch)
  let ref = parentSha === null
    ? await gh('/repos/' + owner + '/' + repo + '/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha: commit.data.sha } })
    : await gh(refPath, { method: 'PATCH', body: { sha: commit.data.sha, force: false } })
  if (ref.ok !== true) {
    sendJson(res, 500, {
      ok: false,
      error: '提交已建好但更新分支失败：' + ref.error + '（可用 commit ' + commit.data.sha + ' 手动处理）',
      failed,
    })
    return
  }

  sendJson(res, 200, {
    ok: true,
    owner,
    repo,
    branch,
    sha: commit.data.sha,
    files: entries.length,
    skipped: collected.skipped.concat(failed),
    url: 'https://github.com/' + owner + '/' + repo + '/commit/' + commit.data.sha,
  })
}

async function handle(req, res) {
  let url
  try {
    url = new URL(req.url === undefined ? '/' : req.url, 'http://localhost')
  } catch (error) {
    sendJson(res, 400, { ok: false, error: 'bad url' })
    return
  }
  const path = url.pathname
  const method = req.method

  if (path === '/github-desk/status') {
    if (method !== 'GET' && method !== 'HEAD') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    await handleStatus(res)
    return
  }
  if (path === '/github-desk/token' || path === '/github-desk/token/clear') {
    if (method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    if (!isSameOrigin(req)) { sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' }); return }
    if (path === '/github-desk/token/clear') {
      await saveConfig({ token: '', login: '', avatar: '' })
      sendJson(res, 200, { ok: true })
      return
    }
    await handleToken(req, res)
    return
  }
  if (path === '/github-desk/repos') {
    if (method !== 'GET') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    await handleRepos(res)
    return
  }
  if (path === '/github-desk/branches') {
    if (method !== 'GET') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    await handleBranches(url, res)
    return
  }
  if (path === '/github-desk/commits') {
    if (method !== 'GET') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    await handleCommits(url, res)
    return
  }
  if (path === '/github-desk/push') {
    if (method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    if (!isSameOrigin(req)) { sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' }); return }
    await handlePush(req, res)
    return
  }
  sendJson(res, 404, { ok: false, error: 'not found' })
}

export function apply(ctx) {
  ctx.effect(() => {
    const dispose = ctx.webServer.register({ kind: 'prefix', path: '/github-desk', handler: handle })
    return () => { if (typeof dispose === 'function') dispose() }
  }, 'github-desk: routes')
}
