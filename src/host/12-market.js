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
