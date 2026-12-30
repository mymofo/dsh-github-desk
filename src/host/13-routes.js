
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
