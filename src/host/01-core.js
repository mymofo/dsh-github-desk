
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

