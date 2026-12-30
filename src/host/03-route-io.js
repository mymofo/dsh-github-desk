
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
