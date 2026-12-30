/* 自动生成文件：由 scripts/build.mjs 从 src/host 拼装；请修改源模块后运行 npm run build。 */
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
 *
 * 路由准入：整个 /github-desk 前缀显式声明 auth: 'required'，由 DSH WebServer
 * 在请求进入业务处理器之前验证已登录的 Owner Peer；读接口和写接口都不匿名开放。
 */
import { readFile, writeFile, readdir, stat, rename, unlink, open } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname, sep, resolve, relative, isAbsolute } from 'node:path'
import { request as httpsRequest, Agent as HttpsAgent } from 'node:https'
import { createRequire } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import tls from 'node:tls'
import { createSecretStore } from './secret-store.js'

export const name = 'github-desk'
export const inject = ['webServer']

const API = 'https://api.github.com'
const CONFIG_PATH = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'github-desk.json')
const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_FILES = 300
const MAX_PACKAGE_JSON_BYTES = 2 * 1024 * 1024
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024
const MAX_AVATAR_BYTES = 256 * 1024
const AVATAR_SIZE = 96
const AVATAR_TIMEOUT_MS = 2000
const ALLOWED_AVATAR_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const MAX_REPO_PAGES = 10
const MAX_BRANCH_PAGES = 10
const SKIP_DIRS = {
  '.git': true, 'node_modules': true, '.next': true, 'dist': true, 'build': true, '.cache': true,
  '.svn': true, '.hg': true, '.ssh': true, '.gnupg': true, '.aws': true, '.azure': true, '.kube': true,
  '.dsh': true, '.npm': true, '.pnpm-store': true, '.venv': true, 'venv': true,
}
const SENSITIVE_FILE_NAMES = new Set([
  '.npmrc', '.netrc', '.pypirc', '.git-credentials', '.htpasswd', '.env',
  'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519',
  'credentials.json', 'service-account.json', 'client_secret.json',
])
const SENSITIVE_EXT_RE = /\.(?:pem|key|p12|pfx|jks|keystore|kdbx)$/i
const SAFE_ENV_EXAMPLES = /^\.env\.(?:example|sample|template|dist)$/i
// GitHub API 连接复用：大仓库一次推送可能包含上百个 blob 请求，避免每个请求都重新做 TCP/TLS 握手。
const githubAgent = new HttpsAgent({ keepAlive: true, maxSockets: 12, maxFreeSockets: 4, keepAliveMsecs: 1000 })
const MARKET_LOOKUP_TIMEOUT_MS = 8000
let configQueue = Promise.resolve()
let configSaveSeq = 0
let authMutationSeq = 0
let statusVerifyCache = null
const STATUS_VERIFY_TTL_MS = 5 * 60 * 1000
let secretStore = createSecretStore()
let tokenCache = null
const pushJobs = new Map()
const pendingPushCancels = new Map()
const PUSH_JOB_TTL_MS = 10 * 60 * 1000
const MAX_PUSH_JOBS = 100
const MAX_PENDING_CANCELS = 1000

function isValidOperationId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(value)
}

// 只清理过期回执；状态查询、取消和幂等重放都不得顺手淘汰仍在 TTL 内的任务。
function pruneExpiredPushJobs(now = Date.now()) {
  for (const [id, entry] of pendingPushCancels) {
    if (now - entry > PUSH_JOB_TTL_MS) pendingPushCancels.delete(id)
  }
  for (const [id, job] of pushJobs) {
    if (job.state === 'done' && now - job.finishedAt > PUSH_JOB_TTL_MS) pushJobs.delete(id)
  }
}

// 仅在确认这是一个新 operationId、准备接收新任务时调用；绝不能在查重前淘汰。
function makeRoomForNewPushJob(now = Date.now()) {
  pruneExpiredPushJobs(now)
  // 只淘汰最旧的已结束任务；运行中的任务一旦被移除，同 operationId 的重试就会再次执行。
  while (pushJobs.size >= MAX_PUSH_JOBS) {
    let oldestDone = ''
    for (const [id, job] of pushJobs) {
      if (job.state === 'done') { oldestDone = id; break }
    }
    if (oldestDone === '') break
    pushJobs.delete(oldestDone)
  }
}

function rememberPendingCancel(operationId, now = Date.now()) {
  while (pendingPushCancels.size >= MAX_PENDING_CANCELS) {
    const oldest = pendingPushCancels.keys().next().value
    if (oldest === undefined) break
    pendingPushCancels.delete(oldest)
  }
  pendingPushCancels.set(operationId, now)
}

function isAmbiguousRemoteFailure(result) {
  const kind = result && result.kind
  return Boolean(result && result.canceled) || kind === 'canceled' || kind === 'network' || kind === 'timeout' ||
    kind === 'response_too_large' || kind === 'server'
}

function shouldSkipDir(name) {
  return Object.prototype.hasOwnProperty.call(SKIP_DIRS, String(name).toLowerCase())
}

function isSensitiveFileName(name) {
  const lower = String(name).toLowerCase()
  if (SAFE_ENV_EXAMPLES.test(lower)) return false
  if (lower.startsWith('.env.')) return true
  if (SENSITIVE_FILE_NAMES.has(lower)) return true
  if (SENSITIVE_EXT_RE.test(lower)) return true
  if (/^(?:client[_-]?secret|service[_-]?account|gcp[_-]?key|credentials)[^/]*\.json$/.test(lower)) return true
  return false
}

function gitBlobSha(buffer) {
  return createHash('sha1').update('blob ' + buffer.length + '\0').update(buffer).digest('hex')
}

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

function isLocalAbsolutePath(value) {
  if (typeof value !== 'string' || value === '') return false
  // 双斜杠/双反斜杠在 Windows 上是 UNC。预检和上传都不访问网络共享，避免隐式 SMB 认证。
  if (/^[\\/]{2}/.test(value)) return false
  return isAbsolute(value)
}

const NPM_PACKAGE_NAME_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

function isValidPackageName(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 214 &&
    !value.includes('..') && NPM_PACKAGE_NAME_RE.test(value)
}

function isValidPackageVersion(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 128 && SEMVER_RE.test(value)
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
    const rawBody = init && init.body !== undefined && init.body !== null ? init.body : null
    const bodyParts = Array.isArray(rawBody)
      ? rawBody.map((part) => Buffer.isBuffer(part) ? part : Buffer.from(String(part)))
      : null
    const body = rawBody === null || bodyParts !== null
      ? null
      : (Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody)))
    const maxBytes = init && Number.isFinite(init.maxBytes) && init.maxBytes > 0 ? init.maxBytes : MAX_RESPONSE_BYTES
    if (bodyParts !== null) headers['content-length'] = bodyParts.reduce((sum, part) => sum + part.length, 0)
    else if (body !== null) headers['content-length'] = body.length
    let settled = false
    let stopped = false
    const signal = init && init.signal
    let onAbort = null
    const cleanup = () => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort)
      onAbort = null
    }
    const fail = (error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const req = (init && typeof init.request === 'function' ? init.request : httpsRequest)({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      method: (init && init.method) || 'GET',
      headers,
      ca: TRUSTED_CAS,
      agent: githubAgent,
    }, (res) => {
      const chunks = []
      let total = 0
      res.on('data', (c) => {
        if (stopped) return
        total += c.length
        if (total > maxBytes) {
          stopped = true
          fail(new Error('响应内容超过安全上限'))
          res.destroy()
          req.destroy()
          return
        }
        chunks.push(c)
      })
      res.on('error', fail)
      res.on('aborted', () => fail(new Error('响应连接中断')))
      res.on('end', () => {
        if (settled || stopped) return
        settled = true
        cleanup()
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
    req.on('error', fail)
    if (signal) {
      if (signal.aborted) {
        const abortError = new Error('aborted')
        abortError.name = 'AbortError'
        req.destroy(abortError)
        fail(abortError)
        return
      }
      onAbort = () => {
        const abortError = new Error('aborted')
        abortError.name = 'AbortError'
        req.destroy(abortError)
        fail(abortError)
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }
    const timeout = init && init.timeoutMs !== undefined ? init.timeoutMs : 15000
    if (timeout > 0) req.setTimeout(timeout, () => req.destroy(new Error('timeout')))
    if (bodyParts !== null) {
      for (const part of bodyParts) req.write(part)
    } else if (body !== null) {
      req.write(body)
    }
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

const DESKTOP_CLIENT_HEADER = 'x-dsh-github-desk-request'
const LOOPBACK_AUTHORITY = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i

/** DSH Desktop 的 dsh-app://app 协议代理会剥离 Origin 并转发到本机回环 Host。
 *  此时要求客户端显式携带自定义请求头 + JSON Content-Type（跨站页面无法无预检伪造），
 *  以在保留 CSRF 防护的前提下允许桌面端写请求。 */
function isDesktopProxyRequest(req) {
  if (req.headers[DESKTOP_CLIENT_HEADER] !== '1') return false
  if (typeof req.headers['content-type'] !== 'string' ||
      !req.headers['content-type'].toLowerCase().startsWith('application/json')) return false
  const host = req.headers.host
  return typeof host === 'string' && LOOPBACK_AUTHORITY.test(host)
}

/** 写请求必须带与 Host 匹配的浏览器 Origin；缺失、opaque 或跨域一律拒绝。
 *  仅对 DSH Desktop 同源代理剥离 Origin 后的本机回环请求放行。 */
function isSameOrigin(req) {
  const origin = req.headers.origin
  if (typeof origin === 'string' && origin !== '') {
    const host = req.headers.host
    if (typeof host !== 'string' || host === '') return false
    try {
      const parsed = new URL(origin)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
      // Origin 只能是 scheme://host[:port]；带路径、用户信息或非规范写法一律不认可。
      return parsed.origin === origin && parsed.host === host
    } catch (error) {
      return false
    }
  }
  if (origin === undefined && isDesktopProxyRequest(req)) return true
  return false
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

function profileFields(parsed) {
  return {
    login: typeof parsed.login === 'string' ? parsed.login : '',
    avatar: typeof parsed.avatar === 'string' ? parsed.avatar : '',
    avatarData: typeof parsed.avatarData === 'string' ? parsed.avatarData : '',
  }
}

async function writeConfigFile(payload) {
  const tmp = CONFIG_PATH + '.' + process.pid + '.' + (++configSaveSeq) + '.tmp'
  try {
    await writeFile(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 })
    await rename(tmp, CONFIG_PATH)
  } catch (error) {
    await unlink(tmp).catch(() => {})
    throw error
  }
}

function storageInfo(state, storedToken = false) {
  const supported = secretStore.available()
  if (state === 'encrypted') {
    return { state, storedToken: true, note: '登录凭据已用当前 Windows 用户的系统加密（DPAPI）保护。' }
  }
  if (state === 'plaintext') {
    return {
      state, storedToken: true,
      note: supported
        ? '当前登录凭据仍只受本机文件权限保护，尚未完成 Windows 系统加密；下次读取会自动重试，不会写入新的明文凭据。'
        : '这台电脑不支持 Windows 系统加密（DPAPI）；登录凭据目前只能以仅本机文件权限保护，请保护好你的系统账户与文件。',
    }
  }
  if (state === 'unreadable') {
    return {
      state, storedToken,
      note: supported
        ? '已保存的登录凭据暂时无法用 Windows 系统加密解锁；这不代表已经退出登录。请稍后重试；若持续失败，可清除后重新登录。'
        : '已保存的登录凭据由 Windows 用户加密（DPAPI）保护，当前系统无法解锁。请回到原 Windows 账户使用，或清除后重新登录。',
    }
  }
  if (state === 'invalid-record') {
    return {
      state, storedToken: true,
      note: '本机保存的登录凭据记录无效、已损坏，或不属于当前 Windows 用户，无法解锁；重试不会恢复，请清除后重新登录。',
    }
  }
  if (state === 'invalid-config') {
    return {
      state, storedToken: false,
      note: '本机登录配置文件不是有效的 JSON 对象，无法确认登录状态。请检查 ~/.dsh/github-desk.json 的格式，或清除后重新登录。',
    }
  }
  if (state === 'unsupported') {
    return { state, storedToken: false, note: '这台电脑不支持 Windows 系统加密（DPAPI）；登录后令牌只能以仅本机文件权限保存，请保护好你的系统账户与文件。' }
  }
  if (state === 'error') {
    return { state, storedToken: false, note: '无法读取本机登录配置文件（权限或读取错误）；登录状态未知，也无法确认是否保存过凭据。请检查 ~/.dsh/github-desk.json 的读取权限后重试。' }
  }
  if (!supported) {
    return { state: 'unsupported', storedToken: false, note: '这台电脑不支持 Windows 系统加密（DPAPI）；登录后令牌只能以仅本机文件权限保存，请保护好你的系统账户与文件。' }
  }
  return { state: 'none', storedToken: false, note: '登录后将使用当前 Windows 用户的系统加密（DPAPI）保存令牌。' }
}

function isCredentialBlocked(storage) {
  return Boolean(storage) && ['unreadable', 'invalid-record', 'invalid-config', 'error'].includes(storage.state)
}

function emptyConfig() {
  return { token: '', login: '', avatar: '', avatarData: '' }
}

/**
 * 必须在 withConfigLock 内调用。凭据读取、旧明文迁移和写回都在同一把锁内完成，
 * 并在慢速 DPAPI 调用之后核对登录操作代次与磁盘旧记录，避免把旧 token 写回。
 */
async function readConfigLocked() {
  let raw
  try {
    raw = await readFile(CONFIG_PATH, 'utf8')
  } catch (error) {
    return { config: emptyConfig(), storage: storageInfo(error && error.code === 'ENOENT' ? 'none' : 'error', false) }
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    return { config: emptyConfig(), storage: storageInfo('invalid-config', false) }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { config: emptyConfig(), storage: storageInfo('invalid-config', false) }
  }
  const profile = profileFields(parsed)
  const record = parsed.tokenSecret
  if (Object.prototype.hasOwnProperty.call(parsed, 'tokenSecret')) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      tokenCache = null
      return { config: { token: '', ...profile }, storage: storageInfo('invalid-record', true) }
    }
    if (tokenCache && tokenCache.scheme === record.scheme && tokenCache.data === record.data) {
      return { config: { token: tokenCache.value, ...profile }, storage: storageInfo('encrypted') }
    }
    try {
      const token = await secretStore.unseal(record)
      tokenCache = { scheme: record.scheme, data: record.data, value: token }
      return { config: { token, ...profile }, storage: storageInfo('encrypted') }
    } catch (error) {
      tokenCache = null
      if (error && error.code === 'SECURE_STORAGE_INVALID_RECORD') {
        return { config: { token: '', ...profile }, storage: storageInfo('invalid-record', true) }
      }
      return { config: { token: '', ...profile }, storage: storageInfo('unreadable', true) }
    }
  }
  const plain = typeof parsed.token === 'string' ? parsed.token : ''
  if (plain !== '' && secretStore.available()) {
    const generation = authMutationSeq
    try {
      const sealed = await secretStore.seal(plain)
      if (generation === authMutationSeq) {
        // 慢速系统加密完成后重新读取磁盘，确认仍是同一条旧明文，再原子迁移。
        let latest = null
        try { latest = JSON.parse(await readFile(CONFIG_PATH, 'utf8')) } catch (error) {}
        if (latest && !latest.tokenSecret && latest.token === plain) {
          const latestProfile = profileFields(latest)
          await writeConfigFile({ ...latestProfile, tokenSecret: sealed })
          tokenCache = { scheme: sealed.scheme, data: sealed.data, value: plain }
          return { config: { token: plain, ...latestProfile }, storage: storageInfo('encrypted') }
        }
      }
    } catch (error) {
      // 加密或写盘失败不能丢掉仍可用的旧 token；保留原文件，下次读取再重试迁移。
    }
    return { config: { token: plain, ...profile }, storage: storageInfo('plaintext') }
  }
  if (plain !== '') return { config: { token: plain, ...profile }, storage: storageInfo('plaintext') }
  return { config: { token: '', ...profile }, storage: storageInfo(secretStore.available() ? 'none' : 'unsupported') }
}

function withConfigLock(task) {
  const run = configQueue.then(task, task)
  configQueue = run.then(() => {}, () => {})
  return run
}

async function writeConfig(config) {
  if (!config || typeof config !== 'object') throw new Error('invalid config')
  const token = typeof config.token === 'string' ? config.token : ''
  const profile = {
    login: typeof config.login === 'string' ? config.login : '',
    avatar: typeof config.avatar === 'string' ? config.avatar : '',
    avatarData: typeof config.avatarData === 'string' ? config.avatarData : '',
  }
  let sealed = null
  if (token !== '' && secretStore.available()) {
    try {
      sealed = await secretStore.seal(token)
    } catch (error) {
      const failure = new Error('无法用 Windows 系统加密保存登录凭据，本次未保存，原有登录保持不变。请稍后重试。')
      failure.code = 'GITHUB_DESK_STORAGE_UNAVAILABLE'
      throw failure
    }
  }
  // Windows 上加密失败即中止且不碰旧文件；只有平台本身不支持 DPAPI 才使用仅文件权限方式，
  // 且读取状态会如实返回“仅本机文件权限保护”，不会假称已加密。
  const payload = sealed ? { ...profile, tokenSecret: sealed } : { ...profile, token }
  await writeConfigFile(payload)
  tokenCache = sealed ? { scheme: sealed.scheme, data: sealed.data, value: token } : null
  return token === '' ? storageInfo('none') : sealed ? storageInfo('encrypted') : storageInfo('plaintext')
}

function saveConfig(config) {
  return withConfigLock(() => writeConfig(config))
}

function readConfigDetailed() {
  return withConfigLock(readConfigLocked)
}

async function readConfig() {
  return (await readConfigDetailed()).config
}

function retryAfterSeconds(headers) {
  const retryHeader = String((headers && headers.get && headers.get('retry-after')) || '').trim()
  if (retryHeader !== '') {
    const numeric = Number(retryHeader)
    if (Number.isFinite(numeric) && numeric > 0) return Math.ceil(numeric)
    const dateMs = Date.parse(retryHeader)
    if (Number.isFinite(dateMs) && dateMs > Date.now()) return Math.ceil((dateMs - Date.now()) / 1000)
  }
  const remaining = String((headers && headers.get && headers.get('x-ratelimit-remaining')) || '')
  const reset = Number((headers && headers.get && headers.get('x-ratelimit-reset')) || 0)
  if (remaining === '0' && Number.isFinite(reset) && reset > 0) return Math.max(1, Math.ceil(reset - Date.now() / 1000))
  return 0
}

/** 把 GitHub HTTP 错误分成可操作的类别；限流不等于 token 失效，也不能混成权限不足。 */
function githubHttpError(status, data, text, headers) {
  const message = data && typeof data.message === 'string' ? data.message : String(text || '').slice(0, 200)
  const suffix = message !== '' ? ' — ' + message : ''
  if (status === 401) {
    return { ok: false, code: status, kind: 'auth', error: 'GitHub token 无效或已过期。请在「更换 token」重新登录后再点推送。' + suffix }
  }
  if (status === 403 || status === 429) {
    const lower = message.toLowerCase()
    const rateMessage = lower.includes('rate limit') || lower.includes('abuse detection') || lower.includes('secondary rate')
    const retryAfter = retryAfterSeconds(headers)
    if (status === 429 || rateMessage || retryAfter > 0) {
      const wait = retryAfter > 0 ? '请等待约 ' + (retryAfter >= 60 ? Math.ceil(retryAfter / 60) + ' 分钟' : retryAfter + ' 秒') + '再试' : '请稍等几分钟再试'
      return { ok: false, code: status, kind: 'rate_limit', retryAfter, error: 'GitHub 请求被限流（不是 token 失效）。' + wait + '，本次不会自动循环重试。' + suffix }
    }
    return { ok: false, code: status, kind: 'permission', error: 'token 权限不足或无权访问该仓库。请确认 token 已获得目标仓库的 Contents: Read and write 权限，并允许访问该仓库。' + suffix }
  }
  if (status === 404) {
    return { ok: false, code: status, kind: 'not_found', error: '仓库不存在，或 token 没有这个仓库的权限。请确认仓库名和 token 的仓库访问范围。' + suffix }
  }
  if (status === 409) {
    return { ok: false, code: status, kind: 'empty_repository', error: '仓库还是空的（没有任何 commit）' + suffix }
  }
  if (status === 422) {
    const lower = message.toLowerCase()
    if (lower.includes('reference already exists') || lower.includes('reference does not exist') || lower.includes('fast forward')) {
      return { ok: false, code: status, kind: 'branch_conflict', error: '目标分支已存在或发生并发更新，请刷新后重试。已上传的 blob/tree 不受影响，没有修改远端分支。' + suffix }
    }
    return { ok: false, code: status, kind: 'unprocessable', error: '参数不合法（常见：分支已存在、或 tree 里有无效条目）' + suffix }
  }
  if (status >= 500) {
    return { ok: false, code: status, kind: 'server', error: 'GitHub 服务暂时异常（HTTP ' + status + '），请稍后重试。' + suffix }
  }
  return { ok: false, code: status, kind: 'http', error: (message || 'GitHub 请求失败（HTTP ' + status + '）') }
}

function waitAbortable(ms, signal) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) { resolve(false); return }
    let done = false
    const finish = (ok) => { if (done) return; done = true; if (signal) signal.removeEventListener('abort', onAbort); resolve(ok) }
    const timer = setTimeout(() => finish(true), ms)
    const onAbort = () => { clearTimeout(timer); finish(false) }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
  })
}

/** 统一请求：保留状态/错误类别，取消、超时和限流互不混淆。
 *  仅对幂等 GET 的网络/超时错误和 500/502/503/504 做有限次退避重试；
 *  401/403/429 与写请求绝不自动重试。 */
async function gh(path, options) {
  const opts = options || {}
  let token = opts.token
  if (token === undefined) {
    const config = await readConfig()
    token = config.token
  }
  if (typeof token !== 'string') token = ''
  if (opts.signal && opts.signal.aborted) return { ok: false, code: 0, kind: 'canceled', canceled: true, error: '请求已取消' }
  if (token === '') return { ok: false, code: 401, kind: 'auth', error: '还没填 GitHub token' }
  const method = opts.method || 'GET'
  const hasBody = opts.body !== undefined || opts.bodyParts !== undefined
  const idempotentGet = method === 'GET' && !hasBody
  const retries = idempotentGet ? (Number.isFinite(Number(opts.retry)) ? Math.max(0, Math.min(3, Number(opts.retry))) : 2) : 0
  const transport = typeof opts.transport === 'function' ? opts.transport : httpsFetch
  const requestInit = {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: 'Bearer ' + token,
      'x-github-api-version': '2022-11-28',
      'user-agent': 'dsh-github-desk',
      ...(hasBody ? { 'content-type': 'application/json' } : {}),
    },
    body: opts.bodyParts !== undefined ? opts.bodyParts : (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
    timeoutMs: opts.timeoutMs || 15000,
    signal: opts.signal,
  }
  for (let attempt = 0; ; attempt++) {
    let res
    try {
      res = await transport(API + path, requestInit)
    } catch (error) {
      const raw = String((error && error.message) || error)
      if ((error && error.name === 'AbortError') || raw === 'aborted') return { ok: false, code: 0, kind: 'canceled', canceled: true, error: '请求已取消' }
      if (raw.includes('响应内容超过安全上限')) return { ok: false, code: 0, kind: 'response_too_large', error: 'GitHub 返回内容超过安全上限，已中止读取' }
      if (attempt < retries) {
        if (!(await waitAbortable(350 * (attempt + 1), opts.signal))) return { ok: false, code: 0, kind: 'canceled', canceled: true, error: '请求已取消' }
        continue
      }
      if (raw === 'timeout' || (error && error.code === 'ETIMEDOUT')) return { ok: false, code: 0, kind: 'timeout', error: '连不上 api.github.com：请求超时' }
      return { ok: false, code: 0, kind: 'network', error: '连不上 api.github.com：' + raw }
    }
    const text = await res.text()
    let data = null
    if (text !== '') {
      try { data = JSON.parse(text) } catch (error) { data = null }
    }
    if (res.ok === true) return { ok: true, data }
    if (attempt < retries && [500, 502, 503, 504].includes(res.status)) {
      if (!(await waitAbortable(350 * (attempt + 1), opts.signal))) return { ok: false, code: 0, kind: 'canceled', canceled: true, error: '请求已取消' }
      continue
    }
    return githubHttpError(res.status, data, text, res.headers)
  }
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
        if (shouldSkipDir(entry.name)) continue
        await walk(full)
        continue
      }
      if (entry.isFile() !== true) continue
      const rel = relPath(full)
      if (resolve(full) === resolve(CONFIG_PATH)) {
        skipped.push({ path: rel, reason: '这是 GitHub 工作台自己的本机凭据配置文件，已自动排除' })
        continue
      }
      if (isSensitiveFileName(entry.name)) {
        skipped.push({ path: rel, reason: '疑似敏感文件（密钥/凭据/环境变量），已自动排除，不会上传到 GitHub' })
        continue
      }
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
  return { root: rootAbs, files, skipped, overflow: overflowCount > 0 }
}

/**
 * 实际上传时按真实字节数读取。目录扫描后文件仍可能被替换/增长，不能只信先前的 stat：
 * 从打开的文件句柄分块读取，超过上限立即中止，既不整读超限文件也不超过单文件上限。
 */
async function readRegularFileBounded(filePath, limitBytes) {
  const limit = Number.isFinite(limitBytes) && limitBytes >= 0 ? limitBytes : MAX_FILE_BYTES
  let handle
  try {
    // O_NOFOLLOW 防止扫描后文件被替换成符号链接而越界读取；句柄内再次确认普通文件与大小。
    const flags = (fsConstants.O_RDONLY || 0) | (fsConstants.O_NOFOLLOW || 0)
    handle = await open(filePath, flags)
    const info = await handle.stat()
    if (!info.isFile()) {
      const error = new Error('not a regular file')
      error.code = 'NOT_REGULAR_FILE'
      throw error
    }
    if (info.size > limit) {
      const error = new Error('file too large')
      error.code = 'FILE_TOO_LARGE'
      throw error
    }
    // 按已知大小一次分配目标缓冲区；文件在读取期间变大时再按需扩容，但仍不越过上限。
    let buffer = Buffer.allocUnsafe(Math.min(limit, Math.max(Number.isFinite(info.size) ? info.size : 0, 64 * 1024)))
    let total = 0
    while (true) {
      if (total === buffer.length) {
        if (buffer.length >= limit) {
          const probe = Buffer.allocUnsafe(1)
          const { bytesRead: extra } = await handle.read(probe, 0, 1, null)
          if (extra > 0) {
            const error = new Error('file too large')
            error.code = 'FILE_TOO_LARGE'
            throw error
          }
          break
        }
        const grown = Buffer.allocUnsafe(Math.min(limit, buffer.length * 2))
        buffer.copy(grown, 0, 0, total)
        buffer = grown
      }
      const { bytesRead } = await handle.read(buffer, total, buffer.length - total, null)
      if (bytesRead === 0) break
      total += bytesRead
      if (total > limit) {
        const error = new Error('file too large')
        error.code = 'FILE_TOO_LARGE'
        throw error
      }
    }
    return buffer.subarray(0, total)
  } finally {
    if (handle) await handle.close().catch(() => {})
  }
}

function sizedAvatarUrl(url) {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:') return url
    parsed.searchParams.set('s', String(AVATAR_SIZE))
    return parsed.toString()
  } catch (error) {
    return url
  }
}

function sniffImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return ''
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'image/png'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')) return 'image/gif'
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp'
  return ''
}

async function fetchAvatarData(url) {
  if (typeof url !== 'string' || url === '') return ''
  try {
    const res = await httpsFetch(sizedAvatarUrl(url), { headers: { 'User-Agent': 'dsh-github-desk' }, timeoutMs: AVATAR_TIMEOUT_MS, maxBytes: MAX_AVATAR_BYTES })
    if (!res.ok) return ''
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length === 0 || buf.length > MAX_AVATAR_BYTES) return ''
    // 不信任远端声明的 Content-Type，也不接受 SVG；按文件魔数只允许常见位图格式。
    const type = sniffImageType(buf)
    if (!ALLOWED_AVATAR_TYPES.has(type)) return ''
    return 'data:' + type + ';base64,' + buf.toString('base64')
  } catch (error) {
    return ''
  }
}

// 校验要走网络，期间用户可能已经更换/清除 token。落盘前在锁内重读并核对 token，
// 只更新资料缓存；绝不把旧请求里的 token 写回去。
async function mergeValidatedProfile(snapshotToken, profile) {
  return withConfigLock(async () => {
    const detailed = await readConfigLocked()
    const current = detailed.config
    if (current.token !== snapshotToken) return { stale: true, current, storage: detailed.storage }
    const next = {
      token: current.token,
      login: typeof profile.login === 'string' ? profile.login : '',
      avatar: typeof profile.avatar === 'string' ? profile.avatar : '',
      avatarData: typeof profile.avatarData === 'string' ? profile.avatarData : '',
    }
    const changed = next.login !== current.login || next.avatar !== current.avatar || next.avatarData !== current.avatarData
    let storage = detailed.storage
    if (changed) {
      try {
        storage = await writeConfig(next)
      } catch (error) {
        // 资料缓存写不回不影响已经解出的 token；旧文件保持原样，下次状态请求再校准资料。
        if (error && error.code === 'GITHUB_DESK_STORAGE_UNAVAILABLE') return { stale: false, config: current, storage: detailed.storage }
        throw error
      }
    }
    return { stale: false, config: next, storage }
  })
}

async function handleStatus(res, verifyUser, options) {
  const force = Boolean(options && options.force === true)
  const detailed = await readConfigDetailed()
  const config = detailed.config
  let storage = detailed.storage
  if (config.token === '') {
    const unreadable = isCredentialBlocked(storage)
    sendJson(res, 200, {
      ok: true, hasToken: false, storedToken: storage.storedToken, login: config.login, avatar: config.avatar, avatarData: config.avatarData,
      tokenValid: false, tokenStatus: unreadable ? 'unreadable' : 'signed_out', tokenError: null,
      configPath: CONFIG_PATH, storageState: storage.state, storageNote: storage.note,
    })
    return
  }
  const injectedVerify = typeof verifyUser === 'function'
  const verify = injectedVerify ? verifyUser : (token) => gh('/user', { token })
  let me
  const now = Date.now()
  const cacheValid = !force && !injectedVerify && statusVerifyCache && statusVerifyCache.token === config.token && now - statusVerifyCache.at < (statusVerifyCache.me && statusVerifyCache.me.code === 401 ? 10000 : STATUS_VERIFY_TTL_MS)
  if (cacheValid) {
    me = statusVerifyCache.me
  } else {
    me = await verify(config.token)
    if (!injectedVerify) {
      if (me && me.ok === true) statusVerifyCache = { token: config.token, at: Date.now(), me }
      else if (me && me.code === 401) statusVerifyCache = { token: config.token, at: Date.now(), me }
      else statusVerifyCache = null
    }
  }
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
      storage = saved.storage
      if (current.token === '') {
        const unreadable = isCredentialBlocked(storage)
        sendJson(res, 200, {
          ok: true, hasToken: false, storedToken: storage.storedToken, login: current.login, avatar: current.avatar, avatarData: current.avatarData,
          tokenValid: false, tokenStatus: unreadable ? 'unreadable' : 'signed_out', tokenError: null,
          configPath: CONFIG_PATH, storageState: storage.state, storageNote: storage.note,
        })
      } else {
        sendJson(res, 200, {
          ok: true, hasToken: true, storedToken: storage.storedToken, login: current.login, avatar: current.avatar, avatarData: current.avatarData,
          tokenValid: false, tokenStatus: 'unverified', tokenError: '登录状态刚刚发生变化，请刷新后重试',
          configPath: CONFIG_PATH, storageState: storage.state, storageNote: storage.note,
        })
      }
      return
    }
    const next = saved.config
    storage = saved.storage
    sendJson(res, 200, {
      ok: true,
      hasToken: true,
      storedToken: storage.storedToken,
      login: next.login,
      avatar: next.avatar,
      avatarData: next.avatarData,
      tokenValid: true,
      tokenStatus: 'valid',
      tokenError: null,
      configPath: CONFIG_PATH,
      storageState: storage.state,
      storageNote: storage.note,
    })
    return
  }
  // 等待 GitHub 校验期间本机凭据可能被替换；先看最新本机状态，绝不把已经清除的旧 token 报成仍已连接。
  const latest = await readConfigDetailed()
  if (latest.config.token !== config.token) {
    storage = latest.storage
    if (latest.config.token === '') {
      const unreadable = isCredentialBlocked(storage)
      sendJson(res, 200, {
        ok: true, hasToken: false, storedToken: storage.storedToken, login: latest.config.login, avatar: latest.config.avatar, avatarData: latest.config.avatarData,
        tokenValid: false, tokenStatus: unreadable ? 'unreadable' : 'signed_out', tokenError: null,
        configPath: CONFIG_PATH, storageState: storage.state, storageNote: storage.note,
      })
    } else {
      sendJson(res, 200, {
        ok: true, hasToken: true, storedToken: storage.storedToken, login: latest.config.login, avatar: latest.config.avatar, avatarData: latest.config.avatarData,
        tokenValid: false, tokenStatus: 'unverified', tokenError: '登录状态刚刚发生变化，请刷新后重试',
        configPath: CONFIG_PATH, storageState: storage.state, storageNote: storage.note,
      })
    }
    return
  }
  // 只有 GitHub 明确返回 401 才判定失效；断网、限流或服务端暂时出错只表示此次校验未完成。
  const invalid = me.code === 401
  sendJson(res, 200, {
    ok: true,
    hasToken: true,
    storedToken: storage.storedToken,
    login: config.login,
    avatar: config.avatar,
    avatarData: config.avatarData,
    tokenValid: false,
    tokenStatus: invalid ? 'invalid' : 'unverified',
    tokenError: me.error,
    configPath: CONFIG_PATH,
    storageState: storage.state,
    storageNote: storage.note,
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
    sendGhFailure(res, me)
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
  let storage
  try {
    storage = await saveConfig(config)
  } catch (error) {
    if (error && error.code === 'GITHUB_DESK_STORAGE_UNAVAILABLE') {
      sendJson(res, 503, { ok: false, error: '无法用 Windows 系统加密保存登录凭据，本次未保存，原有登录保持不变。请稍后重试。' })
      return
    }
    throw error
  }
  if (seq !== authMutationSeq) {
    sendJson(res, 409, { ok: false, error: '登录状态已变化，本次结果已丢弃，请重试' })
    return
  }
  statusVerifyCache = { token, at: Date.now(), me }
  sendJson(res, 200, {
    ok: true, login: config.login, avatar: config.avatar, avatarData: config.avatarData || '',
    storageState: storage.state, storageNote: storage.note, storedToken: storage.storedToken,
  })
}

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

async function loadRemoteTreeMap(callGh, base, sha, signal) {
  if (typeof sha !== 'string' || sha === '') return null
  try {
    const res = await callGh(base + '/git/trees/' + encodeURIComponent(sha) + '?recursive=1', { signal })
    if (res.ok !== true || !res.data || Array.isArray(res.data.tree) === false || res.data.truncated === true) return null
    const map = new Map()
    for (const row of res.data.tree) {
      if (row && row.type === 'blob' && typeof row.path === 'string' && typeof row.sha === 'string') map.set(row.path, row.sha)
    }
    return map
  } catch (error) {
    return null
  }
}

async function previewPush(input, options) {
  const opts = options || {}
  const callGh = typeof opts.gh === 'function' ? opts.gh : gh
  const signal = opts.signal
  const owner = typeof input.owner === 'string' ? input.owner : ''
  const repo = typeof input.repo === 'string' ? input.repo : ''
  const branch = typeof input.branch === 'string' && input.branch !== '' ? input.branch : 'main'
  const dir = typeof input.dir === 'string' ? input.dir : ''
  const fail = (error, extra) => Object.assign({ ok: false, error, remoteChanged: false }, extra || {})
  if (owner === '' || repo === '' || dir === '') return fail('需要 owner、repo 和本地目录 dir', { httpStatus: 400 })
  if (!isValidRepoPart(owner) || !isValidRepoPart(repo)) return fail('owner 或 repo 名称不合法', { httpStatus: 400 })
  if (!isValidBranchName(branch)) return fail('分支名不合法：不能包含 ..、控制字符、空格或 Git 禁止的符号，也不能以 / 或 .lock 结尾', { httpStatus: 400 })
  if (!isLocalAbsolutePath(dir)) return fail('本地目录必须是本机磁盘的绝对路径（不支持网络共享 UNC 路径）', { httpStatus: 400 })
  let dirInfo = null
  try { dirInfo = await stat(dir) } catch (error) { dirInfo = null }
  if (dirInfo === null) return fail('本地目录不存在：' + dir, { httpStatus: 400 })
  if (dirInfo.isDirectory() !== true) return fail('本地路径不是目录：' + dir, { httpStatus: 400 })
  const collected = await collectFiles(dir, MAX_FILES)
  if (collected.files.length === 0) return fail('目录里没有可提交的文件（可能全是 node_modules / 空目录）', { httpStatus: 400, skipped: collected.skipped })

  let authToken = opts.token
  if (authToken === undefined && typeof opts.gh !== 'function') authToken = (await readConfig()).token
  const ghCall = typeof opts.gh === 'function'
    ? opts.gh
    : (path, callOpts) => gh(path, Object.assign({}, callOpts || {}, { token: authToken }))
  const base = '/repos/' + owner + '/' + repo
  const encodePath = (name) => name.split('/').map(encodeURIComponent).join('/')
  const headPath = base + '/git/ref/heads/' + encodePath(branch)
  const head = await ghCall(headPath, { signal })
  let baseTree = ''
  let remoteSha = ''
  let empty = false
  let newBranch = false
  if (head.ok === true) {
    remoteSha = head.data.object.sha
    const commit = await ghCall(base + '/git/commits/' + remoteSha, { signal })
    if (commit.ok !== true) return Object.assign({ ok: false, error: '读取分支最新 commit 失败：' + (commit.error || '未知错误'), kind: commit.kind, httpStatus: ghFailureHttpStatus(commit) }, {})
    baseTree = commit.data.tree.sha
  } else if (head.code === 409 || head.code === 404) {
    const info = await ghCall(base, { signal })
    if (info.ok !== true) return Object.assign({ ok: false, error: '读取仓库失败：' + (info.error || '未知错误'), kind: info.kind, httpStatus: ghFailureHttpStatus(info) }, {})
    empty = info.data.size === 0
    if (!empty) {
      const defaultBranch = typeof info.data.default_branch === 'string' ? info.data.default_branch : ''
      if (defaultBranch === '') return fail('分支不存在，而且仓库没有默认分支：' + branch, { httpStatus: 404 })
      const def = await ghCall(base + '/git/ref/heads/' + encodePath(defaultBranch), { signal })
      if (def.ok !== true) return Object.assign({ ok: false, error: '读取默认分支 ' + defaultBranch + ' 失败：' + (def.error || '未知错误'), kind: def.kind, httpStatus: ghFailureHttpStatus(def) }, {})
      remoteSha = def.data.object.sha
      const parent = await ghCall(base + '/git/commits/' + remoteSha, { signal })
      if (parent.ok !== true) return Object.assign({ ok: false, error: '读取默认分支 ' + defaultBranch + ' 的最新 commit 失败：' + (parent.error || '未知错误'), kind: parent.kind, httpStatus: ghFailureHttpStatus(parent) }, {})
      baseTree = parent.data.tree.sha
      newBranch = true
    }
  } else {
    return Object.assign({ ok: false, error: '读取分支失败：' + (head.error || '未知错误'), kind: head.kind, httpStatus: ghFailureHttpStatus(head) }, {})
  }

  const remoteTree = empty ? new Map() : await loadRemoteTreeMap(ghCall, base, baseTree, signal)
  if (!empty && remoteTree === null) {
    return fail('无法读取远端完整文件树，暂时无法生成可靠的推送预览；不会修改远端。请稍后重试。', { httpStatus: 502 })
  }
  const added = []
  const modified = []
  const unchanged = []
  const unreadable = []
  const localPaths = new Set()
  for (const file of collected.files) {
    localPaths.add(file.path)
    let content
    try { content = await readRegularFileBounded(file.abs) } catch (error) {
      unreadable.push({ path: file.path, reason: error && error.code === 'FILE_TOO_LARGE' ? '文件在扫描后变大，超过 100MB 上限' : '读不到文件' })
      continue
    }
    const remoteBlob = remoteTree.get(file.path)
    if (!remoteBlob) added.push(file.path)
    else if (remoteBlob === gitBlobSha(content)) unchanged.push(file.path)
    else modified.push(file.path)
  }
  const remoteOnly = []
  for (const remotePath of remoteTree.keys()) {
    if (!localPaths.has(remotePath)) remoteOnly.push(remotePath)
  }
  added.sort(); modified.sort(); unchanged.sort(); remoteOnly.sort(); unreadable.sort((a, b) => a.path.localeCompare(b.path))
  return {
    ok: true, owner, repo, branch, empty, newBranch, remoteSha: remoteSha || null,
    files: collected.files.length, added, modified, unchanged: unchanged.length, unchangedFiles: unchanged.length,
    remoteOnly, skipped: collected.skipped, unreadable, localIncomplete: collected.overflow === true,
    remoteChanged: false,
  }
}

async function handlePushPreview(req, res, runPreview = previewPush) {
  const body = await readJson(req, 64 * 1024)
  if (body.ok !== true) { sendJson(res, 400, { ok: false, error: body.error }); return }
  let result
  try { result = await runPreview(body.value || {}, {}) } catch (error) {
    const detail = String((error && error.message) || error)
    console.error('[github-desk] 推送预览失败：' + detail)
    result = { ok: false, error: '推送预览失败，请稍后重试', httpStatus: 500 }
  }
  if (result && result.ok === true) { sendJson(res, 200, result); return }
  sendJson(res, (result && result.httpStatus) || 502, {
    ok: false, error: (result && result.error) || '推送预览失败', kind: result && result.kind,
  })
}

/**
 * 推送：先完成全部 blob，再建 tree/commit，最后一次性移动远端分支。
 * 非空仓库的新分支只在最后创建；任何文件失败都不动分支。空仓库没有 Git Data API 的父提交，
 * 只能用 Contents API 写首个文件引导（这是唯一可能留下部分结果的阶段，会明确标识）。
 */
async function pushProject(input, options) {
  const opts = options || {}
  const rawGh = opts.gh || gh
  const signal = opts.signal
  // 整次推送只读取/解密一次本机配置，token 随每个 GitHub 请求复用，避免 300 次请求重复读盘和争用配置锁。
  let authToken = opts.token
  if (authToken === undefined && rawGh === gh) authToken = (await readConfig()).token
  const callGh = (path, callOpts) => {
    if (opts.gh) return rawGh(path, callOpts)
    return rawGh(path, Object.assign({}, callOpts || {}, { token: authToken }))
  }
  let plannedFiles = 0
  const owner = typeof input.owner === 'string' ? input.owner : ''
  const repo = typeof input.repo === 'string' ? input.repo : ''
  const branch = typeof input.branch === 'string' && input.branch !== '' ? input.branch : 'main'
  const dir = typeof input.dir === 'string' ? input.dir : ''
  const message = typeof input.message === 'string' && input.message.trim() !== '' ? input.message.trim() : 'update from dsh-github-desk'
  const fail = (error, extra) => Object.assign({ ok: false, error, remoteChanged: false, completedFiles: 0, totalFiles: plannedFiles }, extra || {})
  const badRequest = (error) => fail(error, { httpStatus: 400 })
  const canceled = (extra) => fail('推送已取消。', Object.assign({ canceled: true, kind: 'canceled' }, extra || {}))
  if (owner === '' || repo === '' || dir === '') return badRequest('需要 owner、repo 和本地目录 dir')
  if (!isValidRepoPart(owner) || !isValidRepoPart(repo)) return badRequest('owner 或 repo 名称不合法')
  if (!isValidBranchName(branch)) return badRequest('分支名不合法：不能包含 ..、控制字符、空格或 Git 禁止的符号，也不能以 / 或 .lock 结尾')
  if (message.length > 2000) return badRequest('提交说明太长（最多 2000 个字符）')
  if (!isLocalAbsolutePath(dir)) return badRequest('本地目录必须是本机磁盘的绝对路径（不支持网络共享 UNC 路径）')
  if (signal && signal.aborted) return canceled({ error: '推送已取消，尚未修改远端。' })
  let dirInfo = null
  try { dirInfo = await stat(dir) } catch (error) { dirInfo = null }
  if (dirInfo === null) return badRequest('本地目录不存在：' + dir)
  if (dirInfo.isDirectory() !== true) return badRequest('本地路径不是目录：' + dir)
  const collected = await collectFiles(dir, MAX_FILES)
  const files = collected.files
  plannedFiles = files.length
  const excluded = collected.skipped
  if (files.length === 0) return badRequest('目录里没有可提交的文件（可能全是 node_modules / 空目录）')

  const base = '/repos/' + owner + '/' + repo
  const encodePath = (name) => name.split('/').map(encodeURIComponent).join('/')
  const headPath = base + '/git/ref/heads/' + encodePath(branch)
  const refPath = base + '/git/refs/heads/' + encodePath(branch)
  const success = (sha, extra) => Object.assign({
    ok: true, complete: true, partial: false, remoteChanged: true,
    owner, repo, branch, sha, files: files.length, completedFiles: files.length, totalFiles: files.length, skipped: excluded,
    url: 'https://github.com/' + owner + '/' + repo + '/commit/' + sha,
  }, extra || {})
  const ghFailed = (stage, result, extra) => {
    if (result && result.canceled) return canceled(extra)
    return fail(stage + '：' + ((result && result.error) || '未知错误'), Object.assign({
      kind: result && result.kind, retryAfter: result && result.retryAfter,
    }, extra || {}))
  }

  const head = await callGh(headPath, { signal })
  if (!head.ok && head.canceled) return canceled({ error: '推送已取消，尚未修改远端。' })
  let parentSha = null
  let baseTree = null
  let isEmpty = false
  let newBranch = false
  let emptyRepoDefaultBranch = ''
  if (head.ok === true) {
    parentSha = head.data.object.sha
    const commit = await callGh(base + '/git/commits/' + parentSha, { signal })
    if (commit.ok !== true) return ghFailed('读取分支最新 commit 失败', commit)
    baseTree = commit.data.tree.sha
  } else if (head.code === 409 || head.code === 404) {
    const info = await callGh(base, { signal })
    if (info.ok !== true) return ghFailed('读取仓库失败', info)
    isEmpty = info.data.size === 0
    if (isEmpty === true && typeof info.data.default_branch === 'string') emptyRepoDefaultBranch = info.data.default_branch
    if (!isEmpty) {
      const defaultBranch = typeof info.data.default_branch === 'string' ? info.data.default_branch : ''
      if (defaultBranch === '') return fail('分支不存在，而且仓库没有默认分支：' + branch)
      const def = await callGh(base + '/git/ref/heads/' + encodePath(defaultBranch), { signal })
      if (def.ok !== true) return ghFailed('读取默认分支 ' + defaultBranch + ' 失败', def)
      parentSha = def.data.object.sha
      const parent = await callGh(base + '/git/commits/' + parentSha, { signal })
      if (parent.ok !== true) return ghFailed('读取默认分支 ' + defaultBranch + ' 的最新 commit 失败', parent)
      baseTree = parent.data.tree.sha
      newBranch = true // 延迟到最后创建：上传中途失败时不留下空分支或部分提交。
    }
  } else {
    return ghFailed('读取分支失败', head)
  }

  let remaining = files
  let bootstrap = null
  if (isEmpty === true) {
    const first = files[0]
    let bytes = null
    try { bytes = await readRegularFileBounded(first.abs) } catch (error) {
      return fail(error && error.code === 'FILE_TOO_LARGE'
        ? '仓库是空的，且第一个文件在扫描后变大，超过 100MB 上限：' + first.path
        : '仓库是空的，且第一个文件读不到：' + first.path)
    }
    if (signal && signal.aborted) return canceled({ error: '推送已取消，尚未修改远端。' })
    const putPath = base + '/contents/' + encodePath(first.path)
    const encoded = bytes.toString('base64')
    let put = await callGh(putPath, { method: 'PUT', body: { message, content: encoded, branch }, timeoutMs: 180000, signal })
    if (put.canceled) return canceled({ error: '推送已取消；空仓库的初始提交可能已写入，但未收到确认。请先刷新仓库确认，再决定是否重试。', uncertain: true, remoteChanged: null })
    // 只在目标就是默认分支时才兼容“省略 branch”的回退，避免把内容误推到默认分支。
    if (put.ok !== true && put.code === 422 && emptyRepoDefaultBranch !== '' && branch === emptyRepoDefaultBranch) {
      put = await callGh(putPath, { method: 'PUT', body: { message, content: encoded }, timeoutMs: 180000, signal })
      if (put.canceled) return canceled({ error: '推送已取消；空仓库的初始提交可能已写入，但未收到确认。请先刷新仓库确认，再决定是否重试。', uncertain: true, remoteChanged: null })
    }
    if (put.ok !== true) {
      const uncertain = isAmbiguousRemoteFailure(put)
      return ghFailed('仓库是空的，先建初始提交也失败了', put, uncertain
        ? { uncertain: true, remoteChanged: null, error: '仓库是空的，初始提交的结果未确认（' + put.error + '）。请先刷新仓库：若已有首个文件，重试会补齐其余文件。' }
        : {})
    }
    const again = await callGh(headPath, { signal })
    if (again.ok !== true) {
      const partialInfo = { files: [first.path], commit: (put.data && put.data.commit && put.data.commit.sha) || null }
      const partial = { partial: true, remoteChanged: true, completedFiles: 1, ...partialInfo }
      if (again.canceled) return canceled({ error: '推送已取消；空仓库的初始文件已提交，但尚未完成其余文件，请重试补齐。', ...partial })
      return ghFailed('仓库是空的，初始文件已提交，但读取新分支失败（远端已有首个文件，可重试补齐其余文件）', again, partial)
    }
    parentSha = again.data.object.sha
    const boot = await callGh(base + '/git/commits/' + parentSha, { signal })
    if (boot.ok !== true) {
      const partialInfo = { files: [first.path], commit: parentSha }
      const partial = { partial: true, remoteChanged: true, completedFiles: 1, ...partialInfo }
      if (boot.canceled) return canceled({ error: '推送已取消；空仓库的初始文件已提交，但尚未完成其余文件，请重试补齐。', ...partial })
      return ghFailed('仓库是空的，初始文件已提交，但读取它的 tree 失败（远端已有首个文件，可重试补齐其余文件）', boot, partial)
    }
    baseTree = boot.data.tree.sha
    bootstrap = { path: first.path, commit: parentSha }
    remaining = files.slice(1)
    if (remaining.length === 0) return success(parentSha)
  }

  const entries = []
  const failed = []
  let uploadedCount = 0
  let unchangedCount = 0
  // 读取远端现有 tree 用于增量复用；任何读取/截断/异常都安全回退到全量上传。
  const remoteTree = remaining.length > 0 && typeof baseTree === 'string' && baseTree !== ''
    ? await loadRemoteTreeMap(callGh, base, baseTree, signal)
    : null
  const localPaths = new Set(files.map((file) => file.path))
  const remoteOnly = remoteTree ? Array.from(remoteTree.keys()).filter((remotePath) => !localPaths.has(remotePath)).sort() : []
  if (input.mirrorDelete === true && isEmpty !== true) {
    if (collected.overflow === true) return badRequest('本地文件超过单次推送上限，已取消镜像删除且未修改远端。')
    if (remoteTree === null) return fail('无法读取远端完整文件树，已取消镜像删除且未修改远端。请稍后重试。', { skipped: excluded })
    for (const remotePath of remoteOnly) entries.push({ path: remotePath, mode: '100644', type: 'blob', sha: null })
  }
  let cursor = 0
  while (cursor < remaining.length) {
    if (signal && signal.aborted) {
      return canceled(bootstrap
        ? { error: '推送已取消；空仓库的初始文件已提交，其余文件尚未上传，请重试补齐。', skipped: excluded, partial: true, remoteChanged: true, completedFiles: 1, files: [bootstrap.path], commit: bootstrap.commit }
        : { error: '推送已取消，远端分支尚未修改。', skipped: excluded })
    }
    // 最多 8 个一并发，且一批原始字节不超过 32MB；大文件单独顺序上传，避免 base64 峰值爆内存。
    const slice = []
    let batchBytes = 0
    while (cursor < remaining.length && slice.length < 8) {
      const candidate = remaining[cursor]
      if (slice.length > 0 && batchBytes + candidate.size > 32 * 1024 * 1024) break
      slice.push(candidate)
      batchBytes += candidate.size
      cursor++
    }
    const results = await Promise.all(slice.map(async (file) => {
      if (signal && signal.aborted) return { file, error: '请求已取消', canceled: true, kind: 'canceled' }
      let content
      try { content = await readRegularFileBounded(file.abs) } catch (error) {
        return {
          file,
          error: error && error.code === 'FILE_TOO_LARGE' ? '文件在扫描后变大，超过 100MB 上限' : '读不到文件',
          kind: error && error.code === 'FILE_TOO_LARGE' ? 'file_too_large' : 'read_failed',
        }
      }
      const localSha = gitBlobSha(content)
      const remoteSha = remoteTree ? remoteTree.get(file.path) : null
      if (remoteSha && remoteSha === localSha) return { file, sha: remoteSha, unchanged: true }
      const encoded = content.toString('base64')
      const blob = await callGh(base + '/git/blobs', {
        method: 'POST',
        body: { content: encoded, encoding: 'base64' },
        // 生产宿主按分段写入同一段 JSON，避免为 100MB 文件再复制一份完整 JSON 字符串；测试仍可断言 body。
        bodyParts: ['{"content":"', encoded, '","encoding":"base64"}'],
        timeoutMs: 180000,
        signal,
      })
      if (blob.ok !== true) return { file, error: blob.error || '上传失败', canceled: blob.canceled === true, kind: blob.kind || 'upload_failed', retryAfter: blob.retryAfter }
      return { file, sha: blob.data.sha }
    }))
    let batchFailed = false
    for (const row of results) {
      if (row.error !== undefined) {
        failed.push({ path: row.file.path, reason: row.error, kind: row.kind, retryAfter: row.retryAfter, canceled: row.canceled === true })
        batchFailed = true
        continue
      }
      if (row.unchanged === true) { unchangedCount++; continue }
      uploadedCount++
      entries.push({ path: row.file.path, mode: '100644', type: 'blob', sha: row.sha })
    }
    if (batchFailed) break
  }
  if (failed.length > 0) {
    const first = failed[0]
    const info = { failed, kind: first.kind || 'upload_failed', retryAfter: first.retryAfter, filesUploaded: uploadedCount, skipped: excluded }
    if (bootstrap) Object.assign(info, { partial: true, remoteChanged: true, completedFiles: 1, commit: bootstrap.commit })
    const outcome = bootstrap ? '空仓库的首个文件已提交，但其余文件未完成；请处理后重试补齐。' : '远端分支没有修改，请处理后重试。'
    if (first.canceled && failed.every((row) => row.canceled)) return canceled(Object.assign({ error: '推送已取消；' + (bootstrap ? '空仓库的初始文件已提交，其余文件尚未上传。' : '远端分支尚未修改。') }, info))
    return fail('上传中断：' + failed.length + ' 个文件未上传，首个是 ' + first.path + ' → ' + first.reason + '。' + outcome, info)
  }
  if (entries.length === 0) {
    if (bootstrap === null && uploadedCount === 0 && unchangedCount > 0) {
      return success(parentSha, {
        unchanged: true, remoteChanged: false, uploadedFiles: 0, unchangedFiles: unchangedCount,
        skipped: excluded,
      })
    }
    return fail('没有可写入 Git tree 的文件', { failed, skipped: excluded, uploadedFiles: uploadedCount })
  }

  const tree = await callGh(base + '/git/trees', {
    method: 'POST',
    body: { base_tree: baseTree, tree: entries },
    signal,
  })
  if (tree.ok !== true) {
    return ghFailed(bootstrap ? '空仓库的初始文件已提交，但建 tree 失败（远端已有首个文件，可重试补齐其余文件）' : '建 tree 失败', tree, Object.assign({ filesUploaded: uploadedCount, skipped: excluded }, bootstrap ? { partial: true, remoteChanged: true, completedFiles: 1, commit: bootstrap.commit } : {}))
  }
  const commitBody = { message, tree: tree.data.sha, parents: [parentSha] }
  const commit = await callGh(base + '/git/commits', { method: 'POST', body: commitBody, signal })
  if (commit.ok !== true) {
    return ghFailed(bootstrap ? '空仓库的初始文件已提交，但建 commit 失败（远端已有首个文件，可重试补齐其余文件）' : '建 commit 失败', commit, Object.assign({ filesUploaded: uploadedCount, skipped: excluded }, bootstrap ? { partial: true, remoteChanged: true, completedFiles: 1, commit: bootstrap.commit } : {}))
  }

  let ref
  if (newBranch === true) {
    ref = await callGh(base + '/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha: commit.data.sha }, signal })
    if (ref.ok !== true && ref.code === 422) {
      // 只接管“并发创建但还指向原来的父提交”的安全快进；别人已经推进的分支绝不覆盖。
      const current = await callGh(headPath, { signal })
      if (current.ok === true && current.data.object.sha === parentSha) {
        ref = await callGh(refPath, { method: 'PATCH', body: { sha: commit.data.sha, force: false }, signal })
      }
    }
  } else {
    ref = await callGh(refPath, { method: 'PATCH', body: { sha: commit.data.sha, force: false }, signal })
  }
  if (ref.ok !== true) {
    const detail = commit.data.sha
    const ambiguous = isAmbiguousRemoteFailure(ref)
    const info = { kind: ref.kind || 'ref_failed', retryAfter: ref.retryAfter, commit: detail, filesUploaded: uploadedCount, skipped: excluded }
    if (bootstrap) Object.assign(info, { partial: true, remoteChanged: true, completedFiles: 1 })
    if (ambiguous) Object.assign(info, bootstrap ? { uncertain: true } : { uncertain: true, remoteChanged: null })
    if (ref.canceled) return canceled(Object.assign({
      error: '推送已取消，但更新远端分支的结果未确认：分支可能已经更新，也可能尚未更新。请先刷新仓库核对最新提交，不要立即重试。',
    }, info, bootstrap ? { commit: bootstrap.commit, files: files.map((file) => file.path) } : {}))
    if (ref.code === 422) return fail('远端分支在推送期间出现了新提交，本次没有覆盖它。请刷新后重试（新 commit ' + detail + ' 未挂到分支）。', info)
    if (ambiguous) {
      return fail('更新远端分支的结果未确认：' + ref.error + '。已上传的文件和临时 commit ' + detail + ' 可能已挂到分支，也可能没有；请先刷新仓库核对最新提交，不要立即重试。' + (bootstrap ? '空仓库的首个引导文件已提交。' : ''), info)
    }
    return fail('文件已上传并生成临时 commit，但更新远端分支失败：' + ref.error + '（commit ' + detail + '；' + (bootstrap ? '远端仍只有空仓库引导提交的首个文件' : '远端分支未改变') + '，可重试推送）', info)
  }
  return success(commit.data.sha, {
    uploadedFiles: uploadedCount + (bootstrap ? 1 : 0),
    unchangedFiles: unchangedCount,
    deletedFiles: input.mirrorDelete === true ? remoteOnly.length : 0,
    deleted: input.mirrorDelete === true ? remoteOnly : [],
  })
}

async function handlePush(req, res, runPush = pushProject) {
  const body = await readJson(req, 256 * 1024)
  if (body.ok !== true) { sendJson(res, 400, { ok: false, error: body.error }); return }
  const input = body.value || {}
  let operationId = input.operationId
  if (operationId === undefined || operationId === null || operationId === '') operationId = randomUUID()
  if (!isValidOperationId(operationId)) { sendJson(res, 400, { ok: false, error: '推送请求标识不合法' }); return }
  pruneExpiredPushJobs()
  const existing = pushJobs.get(operationId)
  if (existing) {
    if (existing.state === 'running') {
      sendJson(res, 409, { ok: false, kind: 'push_in_progress', operationId, error: '这次推送仍在进行中。请先刷新仓库核对状态，不要重复提交。' })
    } else {
      sendJson(res, 200, existing.result)
    }
    return
  }
  makeRoomForNewPushJob()
  if (pushJobs.size >= MAX_PUSH_JOBS) {
    sendJson(res, 429, { ok: false, kind: 'push_queue_full', error: '正在处理的推送任务过多，请稍后重试。' })
    return
  }
  const controller = new AbortController()
  const job = { operationId, controller, state: 'running', result: null, cancelRequested: false, createdAt: Date.now(), finishedAt: 0 }
  pushJobs.set(operationId, job)
  if (pendingPushCancels.has(operationId)) {
    pendingPushCancels.delete(operationId)
    job.cancelRequested = true
    controller.abort()
  }
  let result
  try {
    result = await runPush(input, { signal: controller.signal })
  } catch (error) {
    // 没走到可判定的返回点就不能断言远端没变；保留“结果未确认”，由用户刷新核对。
    const detail = String((error && error.message) || error)
    console.error('[github-desk] 推送处理异常：' + detail)
    result = { ok: false, error: '推送处理中断，远端结果未确认；请先刷新仓库核对最新提交，不要立即重试。', kind: 'internal', httpStatus: 500, remoteChanged: null, uncertain: true }
  }
  result = Object.assign({}, result, { operationId, cancelRequested: job.cancelRequested === true })
  job.state = 'done'
  job.result = result
  job.finishedAt = Date.now()
  if (res.writableEnded === true || res.destroyed === true) return
  const status = result.ok === true ? 200 : (result.httpStatus || (result.canceled === true ? 499 : 500))
  sendJson(res, status, result)
}

async function handlePushCancel(req, res) {
  const body = await readJson(req, 4096)
  if (body.ok !== true) { sendJson(res, 400, { ok: false, error: body.error }); return }
  const operationId = body.value && body.value.operationId
  if (!isValidOperationId(operationId)) { sendJson(res, 400, { ok: false, error: '缺少有效的推送请求标识' }); return }
  pruneExpiredPushJobs()
  const job = pushJobs.get(operationId)
  if (!job) {
    rememberPendingCancel(operationId)
    sendJson(res, 202, { ok: true, operationId, cancelRequested: true, state: 'pending' })
    return
  }
  if (job.state === 'done') {
    sendJson(res, 200, { ok: true, operationId, cancelRequested: false, alreadyFinished: true, result: job.result })
    return
  }
  job.cancelRequested = true
  if (!job.controller.signal.aborted) job.controller.abort()
  sendJson(res, 202, { ok: true, operationId, cancelRequested: true, state: 'canceling' })
}

function handlePushStatus(url, res) {
  const operationId = url.searchParams.get('operationId') || ''
  if (!isValidOperationId(operationId)) { sendJson(res, 400, { ok: false, error: '缺少有效的推送请求标识' }); return }
  pruneExpiredPushJobs()
  const job = pushJobs.get(operationId)
  if (!job) { sendJson(res, 404, { ok: false, kind: 'unknown_operation', error: '已找不到这次推送的状态，可能服务已重启。请先刷新仓库核对最新提交，不要立即重试。' }); return }
  if (job.state === 'running') {
    sendJson(res, 200, { ok: true, operationId, running: true, cancelRequested: job.cancelRequested === true })
    return
  }
  sendJson(res, 200, { ok: true, operationId, running: false, result: job.result })
}

/**
 * 发布助手的只读预检：只看目录是否存在、package.json 的名称/版本/是否声明 DSH 插件。
 * 不读取 token，不访问网络，不执行包脚本，也不会写入目录。真正发布仍由 AI 在会话中逐步确认后执行。
 */
async function inspectProject(input) {
  if (typeof input !== 'string' || input.trim() === '') return { ok: false, error: '请填写本地目录的绝对路径' }
  const dir = input.trim()
  if (dir.length > 4096) return { ok: false, error: '目录路径太长' }
  if (!isLocalAbsolutePath(dir)) return { ok: false, error: '请填写本机磁盘目录的绝对路径（不支持网络共享 UNC 路径）' }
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
    if (pkgStat.isFile() && pkgStat.size <= MAX_PACKAGE_JSON_BYTES) pkg = JSON.parse((await readRegularFileBounded(pkgPath, MAX_PACKAGE_JSON_BYTES)).toString('utf8'))
  } catch (error) {
    pkg = null
  }
  if (pkg && typeof pkg === 'object' && !Array.isArray(pkg)) {
    const rawName = typeof pkg.name === 'string' ? pkg.name.trim() : ''
    const rawVersion = typeof pkg.version === 'string' ? pkg.version.trim() : ''
    if (rawName !== '' && !isValidPackageName(rawName)) project.metaNotice = 'package.json 的 name 不是合法 npm 包名，已忽略这个字段，未交给 AI 委托。'
    else project.name = rawName
    if (rawVersion !== '' && !isValidPackageVersion(rawVersion)) {
      project.metaNotice = (project.metaNotice ? project.metaNotice + ' ' : '') + 'package.json 的 version 不是合法语义化版本号，已忽略这个字段，未交给 AI 委托。'
    } else project.version = rawVersion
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
    await handleStatus(res, undefined, { force: url.searchParams.get('refresh') === '1' })
    return
  }
  if (path === '/github-desk/token' || path === '/github-desk/token/clear') {
    if (method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    if (!isSameOrigin(req)) { sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' }); return }
    if (path === '/github-desk/token/clear') {
      authMutationSeq++
      statusVerifyCache = null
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
  if (path === '/github-desk/push-preview') {
    if (method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    if (!isSameOrigin(req)) { sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' }); return }
    await handlePushPreview(req, res)
    return
  }
  if (path === '/github-desk/push-cancel') {
    if (method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    if (!isSameOrigin(req)) { sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' }); return }
    await handlePushCancel(req, res)
    return
  }
  if (path === '/github-desk/push-status') {
    if (method !== 'GET' && method !== 'HEAD') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return }
    handlePushStatus(url, res)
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
    const dispose = ctx.webServer.register({
      kind: 'prefix',
      path: '/github-desk',
      handler: guardedHandle,
      auth: 'required',
    })
    return () => {
      if (typeof dispose === 'function') dispose()
      try { githubAgent.destroy() } catch (error) {}
    }
  }, 'github-desk: routes')
}

export const __testing = {
  collectFiles, guardedHandle, mergeValidatedProfile, saveConfig, readConfig, readConfigDetailed, inspectProject, lookupMarketStatus,
  isValidRepoPart, isValidBranchName, isLocalAbsolutePath, isValidPackageName, isValidPackageVersion, readRegularFileBounded, makeLazyModuleLoader,
  httpsFetch, isSameOrigin, githubHttpError, retryAfterSeconds, pushProject, previewPush, handlePushPreview, handleStatus, handlePush, handlePushCancel, handlePushStatus,
  handleRepos, handleBranches, handleCommits, handleToken, ghPagedList, githubAgent, ghFailureHttpStatus, gh,
  isSensitiveFileName, sizedAvatarUrl, sniffImageType, gitBlobSha,
  pushJobs, pendingPushCancels,
  setSecretStoreForTests(store) { secretStore = store; tokenCache = null; statusVerifyCache = null },
}
