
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
