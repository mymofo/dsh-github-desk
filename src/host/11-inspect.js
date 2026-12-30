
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

