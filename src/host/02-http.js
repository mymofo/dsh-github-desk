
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
