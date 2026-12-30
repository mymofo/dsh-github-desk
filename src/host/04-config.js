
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
