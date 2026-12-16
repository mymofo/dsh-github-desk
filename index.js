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
 *   GET  /github-desk/inspect?dir                 -> 只读项目预检（不访问网络）
 *   GET  /github-desk/market-status?name          -> 只读核对插件市场是否已收录
 *   POST /github-desk/push         body {...}      -> 把本机目录用 Git Data API 提交上去
 */
import { readFile, writeFile, readdir, stat, rename, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, dirname, sep, resolve, relative, isAbsolute } from 'node:path'
import { request as httpsRequest } from 'node:https'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import tls from 'node:tls'

export const name = 'github-desk'
export const inject = ['webServer']

const API = 'https://api.github.com'
const CONFIG_PATH = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'github-desk.json')
const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_FILES = 300
const MAX_PACKAGE_JSON_BYTES = 2 * 1024 * 1024
const SKIP_DIRS = { '.git': true, 'node_modules': true, '.next': true, 'dist': true, 'build': true, '.cache': true }
const MARKET_LOOKUP_TIMEOUT_MS = 8000
let configQueue = Promise.resolve()
let configSaveSeq = 0
let authMutationSeq = 0

function isValidRepoPart(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 100 &&
    value !== '.' && value !== '..' && /^[A-Za-z0-9_.-]+$/.test(value)
}

// Git 的分支是 ref 路径的一部分：即使做了 URL 编码，也必须挡住 ..、空段和控制字符，
// 避免握手到错误仓库或把奇怪路径带到 Git Data API。
function isValidBranchName(value) {
  if (typeof value !== 'string' || value === '' || value.length > 255) return false
  if (/[\x00-\x20\x7f~^:?*\[\\]/.test(value)) return false
  if (value === '@' || value.startsWith('-')) return false
  if (value.startsWith('/') || value.endsWith('/') || value.includes('//') || value.includes('..') || value.includes('@{')) return false
  if (value.endsWith('.') || value.endsWith('.lock')) return false
  return value.split('/').every((part) => part !== '' && !part.startsWith('.') && !part.endsWith('.lock'))
}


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

/** 最小 https 客户端：返回和 fetch 一样的 ok / status / headers.get() / text() / json() / arrayBuffer()。 */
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
      res.on('error', reject)
      res.on('end', () => {
        const buffer = Buffer.concat(chunks)
        const status = res.statusCode || 0
        const headerMap = {}
        for (const [key, value] of Object.entries(res.headers || {})) {
          headerMap[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value || '')
        }
        resolve({
          ok: status >= 200 && status < 300,
          status,
          headers: { get: (name) => headerMap[String(name).toLowerCase()] || null },
          text: () => Promise.resolve(buffer.toString('utf8')),
          json: () => Promise.resolve(JSON.parse(buffer.toString('utf8'))),
          arrayBuffer: () => Promise.resolve(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)),
        })
      })
    })
    req.on('error', reject)
    const timeout = init && init.timeoutMs !== undefined ? init.timeoutMs : 15000
    if (timeout > 0) req.setTimeout(timeout, () => req.destroy(new Error('timeout')))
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
      avatarData: typeof parsed.avatarData === 'string' ? parsed.avatarData : '',
    }
  } catch (error) {
    return { token: '', login: '', avatar: '', avatarData: '' }
  }
}

function withConfigLock(task) {
  const run = configQueue.then(task, task)
  configQueue = run.then(() => {}, () => {})
  return run
}

async function writeConfig(config) {
  const normalized = {
    token: typeof config.token === 'string' ? config.token : '',
    login: typeof config.login === 'string' ? config.login : '',
    avatar: typeof config.avatar === 'string' ? config.avatar : '',
    avatarData: typeof config.avatarData === 'string' ? config.avatarData : '',
  }
  const tmp = CONFIG_PATH + '.' + process.pid + '.' + (++configSaveSeq) + '.tmp'
  try {
    await writeFile(tmp, JSON.stringify(normalized, null, 2), { encoding: 'utf8', mode: 0o600 })
    await rename(tmp, CONFIG_PATH)
  } catch (error) {
    await unlink(tmp).catch(() => {})
    throw error
  }
}

function saveConfig(config) {
  return withConfigLock(() => writeConfig(config))
}

/** 统一请求：把 GitHub 的 status + message 翻成中文提示。 */
async function gh(path, options) {
  const opts = options || {}
  const config = await readConfig()
  const token = opts.token !== undefined ? opts.token : config.token
  if (token === '') return { ok: false, code: 401, error: '还没填 GitHub token' }
  let res
  try {
    res = await httpsFetch(API + path, {
      method: opts.method || 'GET',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: 'Bearer ' + token,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'dsh-github-desk',
        ...(opts.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      timeoutMs: opts.timeoutMs || 15000,
    })
  } catch (error) {
    const raw = String((error && error.message) || error)
    return { ok: false, code: 0, error: '连不上 api.github.com：' + (raw === 'timeout' ? '请求超时' : raw) }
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
  const rootAbs = resolve(root)
  const relPath = (full) => relative(rootAbs, full).split(sep).join('/')
  let overflowCount = 0
  const overflowPaths = []
  async function walk(dir) {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      skipped.push({ path: relPath(dir) || '.', reason: '读不到目录：' + String((error && error.code) || error) })
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS[entry.name] === true) continue
        await walk(full)
        continue
      }
      if (entry.isFile() !== true) continue
      const rel = relPath(full)
      let info
      try { info = await stat(full) } catch (error) {
        skipped.push({ path: rel, reason: '读不到文件信息' })
        continue
      }
      if (info.size > MAX_FILE_BYTES) {
        skipped.push({ path: rel, reason: '超过 100MB，GitHub 单文件硬上限（更大的文件要 Git LFS）' })
        continue
      }
      if (files.length >= maxFiles) {
        overflowCount++
        if (overflowPaths.length < 5) overflowPaths.push(rel)
        continue
      }
      files.push({ path: rel, abs: full, size: info.size })
    }
  }
  await walk(rootAbs)
  if (overflowCount > 0) {
    skipped.push({
      path: overflowPaths.join('、') + (overflowCount > overflowPaths.length ? ' 等 ' + overflowCount + ' 个文件' : ''),
      reason: '超过单次推送 ' + maxFiles + ' 个文件上限，本次未上传',
    })
  }
  return { root: rootAbs, files, skipped }
}

async function fetchAvatarData(url) {
  if (typeof url !== 'string' || url === '') return ''
  try {
    const res = await httpsFetch(url, { headers: { 'User-Agent': 'dsh-github-desk' }, timeoutMs: 8000 })
    if (!res.ok) return ''
    const rawType = String(res.headers.get('content-type') || 'image/png').split(';')[0].trim().toLowerCase()
    const type = /^image\/[a-z0-9.+-]+$/.test(rawType) ? rawType : 'image/png'
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length === 0 || buf.length > 512 * 1024) return ''
    return 'data:' + type + ';base64,' + buf.toString('base64')
  } catch (error) {
    return ''
  }
}

// 校验要走网络，期间用户可能已经更换/清除 token。落盘前在锁内重读并核对 token，
// 只更新资料缓存；绝不把旧请求里的 token 写回去。
async function mergeValidatedProfile(snapshotToken, profile) {
  return withConfigLock(async () => {
    const current = await readConfig()
    if (current.token !== snapshotToken) return { stale: true, current }
    const next = {
      token: current.token,
      login: typeof profile.login === 'string' ? profile.login : '',
      avatar: typeof profile.avatar === 'string' ? profile.avatar : '',
      avatarData: typeof profile.avatarData === 'string' ? profile.avatarData : '',
    }
    const changed = next.login !== current.login || next.avatar !== current.avatar || next.avatarData !== current.avatarData
    if (changed) await writeConfig(next)
    return { stale: false, config: next }
  })
}

async function handleStatus(res) {
  const config = await readConfig()
  if (config.token === '') {
    sendJson(res, 200, { ok: true, hasToken: false, login: '', avatar: '', avatarData: '', tokenValid: false, tokenError: null, configPath: CONFIG_PATH })
    return
  }
  const me = await gh('/user', { token: config.token })
  if (me.ok === true) {
    const login = typeof me.data.login === 'string' ? me.data.login : ''
    const avatar = typeof me.data.avatar_url === 'string' ? me.data.avatar_url : ''
    let avatarData = config.avatarData
    if (avatarData === '' || avatar !== config.avatar || login !== config.login) {
      avatarData = await fetchAvatarData(avatar)
    }
    const saved = await mergeValidatedProfile(config.token, { login, avatar, avatarData })
    if (saved.stale === true) {
      const current = saved.current
      if (current.token === '') {
        sendJson(res, 200, { ok: true, hasToken: false, login: '', avatar: '', avatarData: '', tokenValid: false, tokenError: null, configPath: CONFIG_PATH })
      } else {
        sendJson(res, 200, { ok: true, hasToken: true, login: current.login, avatar: current.avatar, avatarData: current.avatarData, tokenValid: false, tokenError: '登录状态刚刚发生变化，请刷新后重试', configPath: CONFIG_PATH })
      }
      return
    }
    const next = saved.config
    sendJson(res, 200, {
      ok: true,
      hasToken: true,
      login: next.login,
      avatar: next.avatar,
      avatarData: next.avatarData,
      tokenValid: true,
      tokenError: null,
      configPath: CONFIG_PATH,
    })
    return
  }
  // 网络不可用或 GitHub 临时出错时不要清掉本地 token，只回到缓存资料并告诉客户端校验失败。
  sendJson(res, 200, {
    ok: true,
    hasToken: true,
    login: config.login,
    avatar: config.avatar,
    avatarData: config.avatarData,
    tokenValid: false,
    tokenError: me.error,
    configPath: CONFIG_PATH,
  })
}

async function handleToken(req, res) {
  const body = await readJson(req, 64 * 1024)
  if (body.ok !== true) { sendJson(res, 400, { ok: false, error: body.error }); return }
  const token = typeof body.value.token === 'string' ? body.value.token.trim() : ''
  if (token === '') { sendJson(res, 400, { ok: false, error: 'token 不能为空' }); return }
  const seq = ++authMutationSeq
  // 先在内存里校验新 token，确认有效后才落盘；校验失败不能把用户原来可用的 token 抹掉。
  const me = await gh('/user', { token })
  if (me.ok !== true) {
    sendJson(res, 400, { ok: false, error: me.error })
    return
  }
  // 校验/下载头像期间若又保存或清除了 token，旧请求不得覆盖更晚的操作。
  if (seq !== authMutationSeq) {
    sendJson(res, 409, { ok: false, error: '登录状态已变化，本次结果已丢弃，请重试' })
    return
  }
  const config = { token, login: me.data.login, avatar: me.data.avatar_url }
  const cachedAvatar = await fetchAvatarData(me.data.avatar_url)
  if (cachedAvatar !== '') config.avatarData = cachedAvatar
  if (seq !== authMutationSeq) {
    sendJson(res, 409, { ok: false, error: '登录状态已变化，本次结果已丢弃，请重试' })
    return
  }
  await saveConfig(config)
  sendJson(res, 200, { ok: true, login: config.login, avatar: config.avatar, avatarData: config.avatarData || '' })
}

async function handleRepos(res) {
  const run = await gh('/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member')
  if (run.ok !== true) { sendJson(res, 500, { ok: false, error: run.error }); return }
  if (!Array.isArray(run.data)) { sendJson(res, 502, { ok: false, error: 'GitHub 返回了无法识别的仓库列表' }); return }
  const repos = run.data.filter((row) => row && typeof row === 'object' && typeof row.full_name === 'string').map((row) => ({
    fullName: row.full_name,
    name: typeof row.name === 'string' ? row.name : '',
    owner: row.owner && typeof row.owner.login === 'string' ? row.owner.login : '',
    private: row.private === true,
    defaultBranch: typeof row.default_branch === 'string' ? row.default_branch : '',
    pushedAt: row.pushed_at || null,
    language: row.language || null,
  }))
  sendJson(res, 200, { ok: true, repos })
}

async function handleBranches(url, res) {
  const owner = url.searchParams.get('owner') || ''
  const repo = url.searchParams.get('repo') || ''
  if (owner === '' || repo === '') { sendJson(res, 400, { ok: false, error: '需要 owner 和 repo' }); return }
  if (!isValidRepoPart(owner) || !isValidRepoPart(repo)) { sendJson(res, 400, { ok: false, error: 'owner 或 repo 名称不合法' }); return }
  const base = '/repos/' + owner + '/' + repo
  const info = await gh(base)
  if (info.ok !== true) { sendJson(res, 500, { ok: false, error: info.error }); return }
  if (!info.data || typeof info.data !== 'object') { sendJson(res, 502, { ok: false, error: 'GitHub 返回了无法识别的仓库信息' }); return }
  const empty = info.data.size === 0
  const list = await gh(base + '/branches?per_page=100')
  if (list.ok !== true && (empty !== true && list.code !== 409)) {
    sendJson(res, 500, { ok: false, error: list.error, defaultBranch: info.data.default_branch || '', empty: false, branches: [] })
    return
  }
  if (list.ok === true && !Array.isArray(list.data)) {
    sendJson(res, 502, { ok: false, error: 'GitHub 返回了无法识别的分支列表', defaultBranch: info.data.default_branch || '', empty: false, branches: [] })
    return
  }
  const branches = list.ok === true
    ? list.data.map((row) => row && row.name).filter((name) => typeof name === 'string')
    : []
  sendJson(res, 200, {
    ok: true,
    error: null,
    defaultBranch: typeof info.data.default_branch === 'string' ? info.data.default_branch : '',
    empty,
    branches,
  })
}

async function handleCommits(url, res) {
  const owner = url.searchParams.get('owner') || ''
  const repo = url.searchParams.get('repo') || ''
  const branch = url.searchParams.get('branch') || ''
  if (owner === '' || repo === '') { sendJson(res, 400, { ok: false, error: '需要 owner 和 repo' }); return }
  if (!isValidRepoPart(owner) || !isValidRepoPart(repo)) { sendJson(res, 400, { ok: false, error: 'owner 或 repo 名称不合法' }); return }
  if (branch !== '' && !isValidBranchName(branch)) { sendJson(res, 400, { ok: false, error: '分支名不合法' }); return }
  const q = '/repos/' + owner + '/' + repo + '/commits?per_page=10' + (branch === '' ? '' : '&sha=' + encodeURIComponent(branch))
  const run = await gh(q)
  if (run.ok !== true) { sendJson(res, 500, { ok: false, error: run.error, empty: run.code === 409 }); return }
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

/** 推送：blob -> tree(base_tree) -> commit(parents) -> 更新 ref。分支不存在时从默认分支创建。 */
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
  if (!isValidRepoPart(owner) || !isValidRepoPart(repo)) {
    sendJson(res, 400, { ok: false, error: 'owner 或 repo 名称不合法' })
    return
  }
  if (!isValidBranchName(branch)) {
    sendJson(res, 400, { ok: false, error: '分支名不合法：不能包含 ..、控制字符、空格或 Git 禁止的符号，也不能以 / 或 .lock 结尾' })
    return
  }
  if (message.length > 2000) {
    sendJson(res, 400, { ok: false, error: '提交说明太长（最多 2000 个字符）' })
    return
  }
  let dirInfo = null
  try { dirInfo = await stat(dir) } catch (error) { dirInfo = null }
  if (dirInfo === null) { sendJson(res, 400, { ok: false, error: '本地目录不存在：' + dir }); return }
  if (dirInfo.isDirectory() !== true) { sendJson(res, 400, { ok: false, error: '本地路径不是目录：' + dir }); return }
  const collected = await collectFiles(dir, MAX_FILES)
  if (collected.files.length === 0) { sendJson(res, 400, { ok: false, error: '目录里没有可提交的文件（可能全是 node_modules / 空目录）' }); return }

  const base = '/repos/' + owner + '/' + repo
  const encodePath = (name) => name.split('/').map(encodeURIComponent).join('/')
  const headPath = base + '/git/ref/heads/' + encodePath(branch)
  const head = await gh(headPath)
  let parentSha = null
  let baseTree = null
  let headOk = head.ok === true
  let isEmpty = false
  let emptyRepoDefaultBranch = ''
  if (headOk === true) {
    parentSha = head.data.object.sha
    const commit = await gh(base + '/git/commits/' + parentSha)
    if (commit.ok !== true) { sendJson(res, 500, { ok: false, error: '读取分支最新 commit 失败：' + commit.error }); return }
    baseTree = commit.data.tree.sha
  } else if (head.code === 409 || head.code === 404) {
    const info = await gh(base)
    if (info.ok !== true) { sendJson(res, 500, { ok: false, error: '读取仓库失败：' + info.error }); return }
    isEmpty = info.data.size === 0
    if (isEmpty === true && typeof info.data.default_branch === 'string') emptyRepoDefaultBranch = info.data.default_branch
    if (!isEmpty) {
      // 非空仓库只是目标分支还不存在：从默认分支的 head 建一个新分支。
      const defaultBranch = typeof info.data.default_branch === 'string' ? info.data.default_branch : ''
      if (defaultBranch === '') { sendJson(res, 500, { ok: false, error: '分支不存在，而且仓库没有默认分支：' + branch }); return }
      const def = await gh(base + '/git/ref/heads/' + encodePath(defaultBranch))
      if (def.ok !== true) { sendJson(res, 500, { ok: false, error: '读取默认分支 ' + defaultBranch + ' 失败：' + def.error }); return }
      let useSha = def.data.object.sha
      let branchReady = false
      const created = await gh(base + '/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha: useSha } })
      if (created.ok === true) branchReady = true
      if (branchReady !== true && created.code === 422) {
        // 可能是并发创建：再读一次，存在就接着用。
        const retry = await gh(headPath)
        if (retry.ok === true) { useSha = retry.data.object.sha; branchReady = true }
      }
      if (branchReady !== true) { sendJson(res, 500, { ok: false, error: '分支不存在，创建分支失败：' + created.error }); return }
      parentSha = useSha
      const parent = await gh(base + '/git/commits/' + parentSha)
      if (parent.ok !== true) { sendJson(res, 500, { ok: false, error: '读取默认分支 ' + defaultBranch + ' 的最新 commit 失败：' + parent.error }); return }
      baseTree = parent.data.tree.sha
      headOk = true
    }
  } else {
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
    const putPath = base + '/contents/' + encodePath(first.path)
    const encoded = bytes.toString('base64')
    let put = await gh(putPath, { method: 'PUT', body: { message, content: encoded, branch }, timeoutMs: 180000 })
    // 只在目标就是默认分支时才兼容“省略 branch”的回退，避免把内容误推到默认分支。
    if (put.ok !== true && put.code === 422 && emptyRepoDefaultBranch !== '' && branch === emptyRepoDefaultBranch) {
      put = await gh(putPath, { method: 'PUT', body: { message, content: encoded }, timeoutMs: 180000 })
    }
    if (put.ok !== true) {
      sendJson(res, 500, { ok: false, error: '仓库是空的，先建初始提交也失败了：' + put.error })
      return
    }
    const again = await gh(headPath)
    if (again.ok !== true) {
      sendJson(res, 500, { ok: false, error: '初始提交建好了但读不到分支：' + again.error })
      return
    }
    parentSha = again.data.object.sha
    const boot = await gh(base + '/git/commits/' + parentSha)
    if (boot.ok !== true) { sendJson(res, 500, { ok: false, error: '初始提交建好了但读不到它的 tree：' + boot.error }); return }
    baseTree = boot.data.tree.sha
    headOk = true
  }

  const entries = []
  const failed = []
  let cursor = 0
  while (cursor < collected.files.length) {
    // 最多 8 个一并发，且一批原始字节不超过 32MB；大文件单独顺序上传，避免 base64 峰值爆内存。
    const slice = []
    let batchBytes = 0
    while (cursor < collected.files.length && slice.length < 8) {
      const candidate = collected.files[cursor]
      if (slice.length > 0 && batchBytes + candidate.size > 32 * 1024 * 1024) break
      slice.push(candidate)
      batchBytes += candidate.size
      cursor++
    }
    const results = await Promise.all(slice.map(async (file) => {
      let content
      try { content = await readFile(file.abs) } catch (error) { return { file, error: '读不到文件' } }
      const blob = await gh(base + '/git/blobs', {
        method: 'POST',
        body: { content: content.toString('base64'), encoding: 'base64' },
        timeoutMs: 180000,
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

  const tree = await gh(base + '/git/trees', {
    method: 'POST',
    body: baseTree === null ? { tree: entries } : { base_tree: baseTree, tree: entries },
  })
  if (tree.ok !== true) { sendJson(res, 500, { ok: false, error: '建 tree 失败：' + tree.error, failed }); return }

  const commitBody = { message, tree: tree.data.sha }
  if (parentSha !== null) commitBody.parents = [parentSha]
  const commit = await gh(base + '/git/commits', { method: 'POST', body: commitBody })
  if (commit.ok !== true) { sendJson(res, 500, { ok: false, error: '建 commit 失败：' + commit.error, failed }); return }

  const refPath = base + '/git/refs/heads/' + encodePath(branch)
  const ref = parentSha === null
    ? await gh(base + '/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha: commit.data.sha } })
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

/**
 * 发布助手的只读预检：只看目录是否存在、package.json 的名称/版本/是否声明 DSH 插件。
 * 不读取 token，不访问网络，不执行包脚本，也不会写入目录。真正发布仍由 AI 在会话中逐步确认后执行。
 */
async function inspectProject(input) {
  if (typeof input !== 'string' || input.trim() === '') return { ok: false, error: '请填写本地目录的绝对路径' }
  const dir = input.trim()
  if (dir.length > 4096) return { ok: false, error: '目录路径太长' }
  if (!isAbsolute(dir)) return { ok: false, error: '请填写本地目录的绝对路径' }
  let info
  try {
    info = await stat(dir)
  } catch (error) {
    return { ok: true, project: { kind: 'repo', name: '', version: '', exists: false } }
  }
  if (!info.isDirectory()) return { ok: true, project: { kind: 'repo', name: '', version: '', exists: false } }
  const project = { kind: 'repo', name: '', version: '', exists: true }
  let pkg
  try {
    const pkgPath = join(dir, 'package.json')
    const pkgStat = await stat(pkgPath)
    if (pkgStat.isFile() && pkgStat.size <= MAX_PACKAGE_JSON_BYTES) pkg = JSON.parse(await readFile(pkgPath, 'utf8'))
  } catch (error) {
    pkg = null
  }
  if (pkg && typeof pkg === 'object' && !Array.isArray(pkg)) {
    project.name = typeof pkg.name === 'string' ? pkg.name.trim().slice(0, 256) : ''
    project.version = typeof pkg.version === 'string' ? pkg.version.trim().slice(0, 128) : ''
    const keywords = Array.isArray(pkg.keywords) ? pkg.keywords : []
    const names = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
    let hasDshPeer = false
    for (const key of names) {
      const deps = pkg[key]
      if (deps && typeof deps === 'object' && !Array.isArray(deps)) {
        if (Object.keys(deps).some((name) => name.indexOf('@deepseek-ai/dsh') === 0)) { hasDshPeer = true; break }
      }
    }
    const isDsh = Boolean(pkg.dsh) || keywords.indexOf('dsh-plugin') >= 0 || hasDshPeer
    project.kind = isDsh ? 'dsh-plugin' : 'npm-package'
  }
  return { ok: true, project }
}

async function handleInspect(url, res) {
  try {
    const result = await inspectProject(url.searchParams.get('dir'))
    if (!result.ok) { sendJson(res, 400, result); return }
    sendJson(res, 200, { ok: true, project: result.project })
  } catch (error) {
    const detail = String((error && error.message) || error)
    console.error('[github-desk] 读取项目信息失败：' + detail)
    sendJson(res, 500, { ok: false, error: '读取项目信息失败，请稍后重试' })
  }
}

/**
 * 默认用 DSH 自己安装的 dshmarket 的公开目录读取函数，不依赖它的内部 HTTP 路由，
 * 也不需要额外 token。dshmarket 不在、换了内部布局或查询失败时抛出，由调用方归为 unknown。
 */
/**
 * 只缓存“查找并加载 dshmarket 模块”这一步；真正的目录查询每次都要重新调用。
 * dshmarket 的 loadRegistry 会自行做条件刷新，不能把它的上一次结果缓存成永久快照。
 */
function makeLazyModuleLoader(loadModule) {
  let modulePromise = null
  return async function loadFresh() {
    if (modulePromise === null) {
      modulePromise = Promise.resolve().then(loadModule).then((load) => {
        if (typeof load !== 'function') throw new Error('当前插件市场版本不支持目录查询')
        return load
      }).catch((error) => {
        modulePromise = null
        throw error
      })
    }
    const load = await modulePromise
    return load()
  }
}

const loadHostMarketRegistry = makeLazyModuleLoader(async () => {
  const requireFromHere = createRequire(import.meta.url)
  let packagePath
  try {
    packagePath = requireFromHere.resolve('dshmarket/package.json')
  } catch (error) {
    throw new Error('本机没有可查询的插件市场目录')
  }
  const moduleUrl = pathToFileURL(join(dirname(packagePath), 'lib', 'registry.js')).href
  const mod = await import(moduleUrl)
  const load = mod && (mod.loadRegistry || (mod.default && mod.default.loadRegistry))
  if (typeof load !== 'function') throw new Error('当前插件市场版本不支持目录查询')
  return load
})

/**
 * “插件市场上架”选项的只读核对。只有拿到有效目录且确认查无此包时才返回 absent；
 * 无法确认（目录不可用、超时、返回结构不认识）一律返回 unknown，不能把用户送去
 * 重复申请一个已经上架的插件。匹配口径与市场自身一致：npm 包名或插件条目标题。
 */
async function lookupMarketStatus(input, options = {}) {
  const name = typeof input === 'string' ? input.trim() : ''
  if (name === '' || name.length > 214 || !/^[A-Za-z0-9@._/-]+$/.test(name)) {
    return { ok: false, error: '请提供有效的 npm 包名或插件条目名' }
  }
  const loadRegistry = options.loadRegistry || loadHostMarketRegistry
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : MARKET_LOOKUP_TIMEOUT_MS
  let timer = null
  try {
    const registry = await Promise.race([
      Promise.resolve().then(loadRegistry),
      new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('查看插件市场目录超时')), timeoutMs)
      }),
    ])
    if (!registry || typeof registry !== 'object' || !Array.isArray(registry.plugins)) {
      throw new Error('插件市场目录返回结构无法识别')
    }
    const lower = name.toLowerCase()
    const hit = registry.plugins.find((plugin) => {
      if (!plugin || typeof plugin !== 'object') return false
      const same = (value) => typeof value === 'string' && value.trim().toLowerCase() === lower
      const previous = Array.isArray(plugin.previousNpm) ? plugin.previousNpm : [plugin.previousNpm]
      return same(plugin.npm) || same(plugin.name) || previous.some(same)
    })
    if (!hit) return { ok: true, name, state: 'absent', message: '市场目录暂未收录该插件，可选择准备新上架申请' }
    const plugin = {}
    if (typeof hit.name === 'string') plugin.name = hit.name
    if (typeof hit.npm === 'string') plugin.npm = hit.npm
    if (typeof hit.version === 'string') plugin.version = hit.version
    if (typeof hit.url === 'string') plugin.url = hit.url
    return { ok: true, name, state: 'listed', message: '市场目录已收录；后续版本随 npm 发布自动更新', plugin }
  } catch (error) {
    const detail = String((error && error.message) || error || '未知错误').slice(0, 160)
    return { ok: true, name, state: 'unknown', message: '暂时无法确认插件市场收录状态：' + detail }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function handleMarketStatus(url, res) {
  const result = await lookupMarketStatus(url.searchParams.get('name'))
  if (!result.ok) { sendJson(res, 400, result); return }
  sendJson(res, 200, result)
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
      authMutationSeq++
      await saveConfig({ token: '', login: '', avatar: '', avatarData: '' })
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
  if (path === '/github-desk/inspect') {
    if (method !== 'GET' && method !== 'HEAD') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    await handleInspect(url, res)
    return
  }
  if (path === '/github-desk/market-status') {
    if (method !== 'GET' && method !== 'HEAD') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    await handleMarketStatus(url, res)
    return
  }
  sendJson(res, 404, { ok: false, error: 'not found' })
}

async function guardedHandle(req, res) {
  try {
    await handle(req, res)
  } catch (error) {
    const detail = String((error && error.message) || error)
    console.error('[github-desk] 请求处理失败：' + detail)
    if (res.headersSent) {
      if (!res.writableEnded) res.end()
      return
    }
    sendJson(res, 500, { ok: false, error: 'GitHub 工作台内部错误，请查看 DSH 日志' })
  }
}

export function apply(ctx) {
  ctx.effect(() => {
    const dispose = ctx.webServer.register({ kind: 'prefix', path: '/github-desk', handler: guardedHandle })
    return () => { if (typeof dispose === 'function') dispose() }
  }, 'github-desk: routes')
}

export const __testing = {
  collectFiles, guardedHandle, mergeValidatedProfile, saveConfig, readConfig, inspectProject, lookupMarketStatus,
  isValidRepoPart, isValidBranchName, makeLazyModuleLoader,
}
