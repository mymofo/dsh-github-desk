/** 递归收集目录里的文件（跳过 .git/node_modules 等，超过 100MB 的跳过并记下）。 */
async function collectFiles(root, maxFiles) {
  const files = []
  const skipped = []
  const rootAbs = resolve(root)
  const relPath = (full) => relative(rootAbs, full).split(sep).join('/')
  let overflowCount = 0
  const overflowPaths = []
  async function walk(dir) {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      skipped.push({ path: relPath(dir) || '.', reason: '读不到目录：' + String((error && error.code) || error) })
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (shouldSkipDir(entry.name)) continue
        await walk(full)
        continue
      }
      if (entry.isFile() !== true) continue
      const rel = relPath(full)
      if (resolve(full) === resolve(CONFIG_PATH)) {
        skipped.push({ path: rel, reason: '这是 GitHub 工作台自己的本机凭据配置文件，已自动排除' })
        continue
      }
      if (isSensitiveFileName(entry.name)) {
        skipped.push({ path: rel, reason: '疑似敏感文件（密钥/凭据/环境变量），已自动排除，不会上传到 GitHub' })
        continue
      }
      let info
      try { info = await stat(full) } catch (error) {
        skipped.push({ path: rel, reason: '读不到文件信息' })
        continue
      }
      if (info.size > MAX_FILE_BYTES) {
        skipped.push({ path: rel, reason: '超过 100MB，GitHub 单文件硬上限（更大的文件要 Git LFS）' })
        continue
      }
      if (files.length >= maxFiles) {
        overflowCount++
        if (overflowPaths.length < 5) overflowPaths.push(rel)
        continue
      }
      files.push({ path: rel, abs: full, size: info.size })
    }
  }
  await walk(rootAbs)
  if (overflowCount > 0) {
    skipped.push({
      path: overflowPaths.join('、') + (overflowCount > overflowPaths.length ? ' 等 ' + overflowCount + ' 个文件' : ''),
      reason: '超过单次推送 ' + maxFiles + ' 个文件上限，本次未上传',
    })
  }
  return { root: rootAbs, files, skipped, overflow: overflowCount > 0 }
}

/**
 * 实际上传时按真实字节数读取。目录扫描后文件仍可能被替换/增长，不能只信先前的 stat：
 * 从打开的文件句柄分块读取，超过上限立即中止，既不整读超限文件也不超过单文件上限。
 */
async function readRegularFileBounded(filePath, limitBytes) {
  const limit = Number.isFinite(limitBytes) && limitBytes >= 0 ? limitBytes : MAX_FILE_BYTES
  let handle
  try {
    // O_NOFOLLOW 防止扫描后文件被替换成符号链接而越界读取；句柄内再次确认普通文件与大小。
    const flags = (fsConstants.O_RDONLY || 0) | (fsConstants.O_NOFOLLOW || 0)
    handle = await open(filePath, flags)
    const info = await handle.stat()
    if (!info.isFile()) {
      const error = new Error('not a regular file')
      error.code = 'NOT_REGULAR_FILE'
      throw error
    }
    if (info.size > limit) {
      const error = new Error('file too large')
      error.code = 'FILE_TOO_LARGE'
      throw error
    }
    // 按已知大小一次分配目标缓冲区；文件在读取期间变大时再按需扩容，但仍不越过上限。
    let buffer = Buffer.allocUnsafe(Math.min(limit, Math.max(Number.isFinite(info.size) ? info.size : 0, 64 * 1024)))
    let total = 0
    while (true) {
      if (total === buffer.length) {
        if (buffer.length >= limit) {
          const probe = Buffer.allocUnsafe(1)
          const { bytesRead: extra } = await handle.read(probe, 0, 1, null)
          if (extra > 0) {
            const error = new Error('file too large')
            error.code = 'FILE_TOO_LARGE'
            throw error
          }
          break
        }
        const grown = Buffer.allocUnsafe(Math.min(limit, buffer.length * 2))
        buffer.copy(grown, 0, 0, total)
        buffer = grown
      }
      const { bytesRead } = await handle.read(buffer, total, buffer.length - total, null)
      if (bytesRead === 0) break
      total += bytesRead
      if (total > limit) {
        const error = new Error('file too large')
        error.code = 'FILE_TOO_LARGE'
        throw error
      }
    }
    return buffer.subarray(0, total)
  } finally {
    if (handle) await handle.close().catch(() => {})
  }
}
