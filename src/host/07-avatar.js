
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
