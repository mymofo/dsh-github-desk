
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

