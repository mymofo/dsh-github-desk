
async function loadRemoteTreeMap(callGh, base, sha, signal) {
  if (typeof sha !== 'string' || sha === '') return null
  try {
    const res = await callGh(base + '/git/trees/' + encodeURIComponent(sha) + '?recursive=1', { signal })
    if (res.ok !== true || !res.data || Array.isArray(res.data.tree) === false || res.data.truncated === true) return null
    const map = new Map()
    for (const row of res.data.tree) {
      if (row && row.type === 'blob' && typeof row.path === 'string' && typeof row.sha === 'string') map.set(row.path, row.sha)
    }
    return map
  } catch (error) {
    return null
  }
}

async function previewPush(input, options) {
  const opts = options || {}
  const callGh = typeof opts.gh === 'function' ? opts.gh : gh
  const signal = opts.signal
  const owner = typeof input.owner === 'string' ? input.owner : ''
  const repo = typeof input.repo === 'string' ? input.repo : ''
  const branch = typeof input.branch === 'string' && input.branch !== '' ? input.branch : 'main'
  const dir = typeof input.dir === 'string' ? input.dir : ''
  const fail = (error, extra) => Object.assign({ ok: false, error, remoteChanged: false }, extra || {})
  if (owner === '' || repo === '' || dir === '') return fail('需要 owner、repo 和本地目录 dir', { httpStatus: 400 })
  if (!isValidRepoPart(owner) || !isValidRepoPart(repo)) return fail('owner 或 repo 名称不合法', { httpStatus: 400 })
  if (!isValidBranchName(branch)) return fail('分支名不合法：不能包含 ..、控制字符、空格或 Git 禁止的符号，也不能以 / 或 .lock 结尾', { httpStatus: 400 })
  if (!isLocalAbsolutePath(dir)) return fail('本地目录必须是本机磁盘的绝对路径（不支持网络共享 UNC 路径）', { httpStatus: 400 })
  let dirInfo = null
  try { dirInfo = await stat(dir) } catch (error) { dirInfo = null }
  if (dirInfo === null) return fail('本地目录不存在：' + dir, { httpStatus: 400 })
  if (dirInfo.isDirectory() !== true) return fail('本地路径不是目录：' + dir, { httpStatus: 400 })
  const collected = await collectFiles(dir, MAX_FILES)
  if (collected.files.length === 0) return fail('目录里没有可提交的文件（可能全是 node_modules / 空目录）', { httpStatus: 400, skipped: collected.skipped })

  let authToken = opts.token
  if (authToken === undefined && typeof opts.gh !== 'function') authToken = (await readConfig()).token
  const ghCall = typeof opts.gh === 'function'
    ? opts.gh
    : (path, callOpts) => gh(path, Object.assign({}, callOpts || {}, { token: authToken }))
  const base = '/repos/' + owner + '/' + repo
  const encodePath = (name) => name.split('/').map(encodeURIComponent).join('/')
  const headPath = base + '/git/ref/heads/' + encodePath(branch)
  const head = await ghCall(headPath, { signal })
  let baseTree = ''
  let remoteSha = ''
  let empty = false
  let newBranch = false
  if (head.ok === true) {
    remoteSha = head.data.object.sha
    const commit = await ghCall(base + '/git/commits/' + remoteSha, { signal })
    if (commit.ok !== true) return Object.assign({ ok: false, error: '读取分支最新 commit 失败：' + (commit.error || '未知错误'), kind: commit.kind, httpStatus: ghFailureHttpStatus(commit) }, {})
    baseTree = commit.data.tree.sha
  } else if (head.code === 409 || head.code === 404) {
    const info = await ghCall(base, { signal })
    if (info.ok !== true) return Object.assign({ ok: false, error: '读取仓库失败：' + (info.error || '未知错误'), kind: info.kind, httpStatus: ghFailureHttpStatus(info) }, {})
    empty = info.data.size === 0
    if (!empty) {
      const defaultBranch = typeof info.data.default_branch === 'string' ? info.data.default_branch : ''
      if (defaultBranch === '') return fail('分支不存在，而且仓库没有默认分支：' + branch, { httpStatus: 404 })
      const def = await ghCall(base + '/git/ref/heads/' + encodePath(defaultBranch), { signal })
      if (def.ok !== true) return Object.assign({ ok: false, error: '读取默认分支 ' + defaultBranch + ' 失败：' + (def.error || '未知错误'), kind: def.kind, httpStatus: ghFailureHttpStatus(def) }, {})
      remoteSha = def.data.object.sha
      const parent = await ghCall(base + '/git/commits/' + remoteSha, { signal })
      if (parent.ok !== true) return Object.assign({ ok: false, error: '读取默认分支 ' + defaultBranch + ' 的最新 commit 失败：' + (parent.error || '未知错误'), kind: parent.kind, httpStatus: ghFailureHttpStatus(parent) }, {})
      baseTree = parent.data.tree.sha
      newBranch = true
    }
  } else {
    return Object.assign({ ok: false, error: '读取分支失败：' + (head.error || '未知错误'), kind: head.kind, httpStatus: ghFailureHttpStatus(head) }, {})
  }

  const remoteTree = empty ? new Map() : await loadRemoteTreeMap(ghCall, base, baseTree, signal)
  if (!empty && remoteTree === null) {
    return fail('无法读取远端完整文件树，暂时无法生成可靠的推送预览；不会修改远端。请稍后重试。', { httpStatus: 502 })
  }
  const added = []
  const modified = []
  const unchanged = []
  const unreadable = []
  const localPaths = new Set()
  for (const file of collected.files) {
    localPaths.add(file.path)
    let content
    try { content = await readRegularFileBounded(file.abs) } catch (error) {
      unreadable.push({ path: file.path, reason: error && error.code === 'FILE_TOO_LARGE' ? '文件在扫描后变大，超过 100MB 上限' : '读不到文件' })
      continue
    }
    const remoteBlob = remoteTree.get(file.path)
    if (!remoteBlob) added.push(file.path)
    else if (remoteBlob === gitBlobSha(content)) unchanged.push(file.path)
    else modified.push(file.path)
  }
  const remoteOnly = []
  for (const remotePath of remoteTree.keys()) {
    if (!localPaths.has(remotePath)) remoteOnly.push(remotePath)
  }
  added.sort(); modified.sort(); unchanged.sort(); remoteOnly.sort(); unreadable.sort((a, b) => a.path.localeCompare(b.path))
  return {
    ok: true, owner, repo, branch, empty, newBranch, remoteSha: remoteSha || null,
    files: collected.files.length, added, modified, unchanged: unchanged.length, unchangedFiles: unchanged.length,
    remoteOnly, skipped: collected.skipped, unreadable, localIncomplete: collected.overflow === true,
    remoteChanged: false,
  }
}

async function handlePushPreview(req, res, runPreview = previewPush) {
  const body = await readJson(req, 64 * 1024)
  if (body.ok !== true) { sendJson(res, 400, { ok: false, error: body.error }); return }
  let result
  try { result = await runPreview(body.value || {}, {}) } catch (error) {
    const detail = String((error && error.message) || error)
    console.error('[github-desk] 推送预览失败：' + detail)
    result = { ok: false, error: '推送预览失败，请稍后重试', httpStatus: 500 }
  }
  if (result && result.ok === true) { sendJson(res, 200, result); return }
  sendJson(res, (result && result.httpStatus) || 502, {
    ok: false, error: (result && result.error) || '推送预览失败', kind: result && result.kind,
  })
}

/**
 * 推送：先完成全部 blob，再建 tree/commit，最后一次性移动远端分支。
 * 非空仓库的新分支只在最后创建；任何文件失败都不动分支。空仓库没有 Git Data API 的父提交，
 * 只能用 Contents API 写首个文件引导（这是唯一可能留下部分结果的阶段，会明确标识）。
 */
async function pushProject(input, options) {
  const opts = options || {}
  const rawGh = opts.gh || gh
  const signal = opts.signal
  // 整次推送只读取/解密一次本机配置，token 随每个 GitHub 请求复用，避免 300 次请求重复读盘和争用配置锁。
  let authToken = opts.token
  if (authToken === undefined && rawGh === gh) authToken = (await readConfig()).token
  const callGh = (path, callOpts) => {
    if (opts.gh) return rawGh(path, callOpts)
    return rawGh(path, Object.assign({}, callOpts || {}, { token: authToken }))
  }
  let plannedFiles = 0
  const owner = typeof input.owner === 'string' ? input.owner : ''
  const repo = typeof input.repo === 'string' ? input.repo : ''
  const branch = typeof input.branch === 'string' && input.branch !== '' ? input.branch : 'main'
  const dir = typeof input.dir === 'string' ? input.dir : ''
  const message = typeof input.message === 'string' && input.message.trim() !== '' ? input.message.trim() : 'update from dsh-github-desk'
  const fail = (error, extra) => Object.assign({ ok: false, error, remoteChanged: false, completedFiles: 0, totalFiles: plannedFiles }, extra || {})
  const badRequest = (error) => fail(error, { httpStatus: 400 })
  const canceled = (extra) => fail('推送已取消。', Object.assign({ canceled: true, kind: 'canceled' }, extra || {}))
  if (owner === '' || repo === '' || dir === '') return badRequest('需要 owner、repo 和本地目录 dir')
  if (!isValidRepoPart(owner) || !isValidRepoPart(repo)) return badRequest('owner 或 repo 名称不合法')
  if (!isValidBranchName(branch)) return badRequest('分支名不合法：不能包含 ..、控制字符、空格或 Git 禁止的符号，也不能以 / 或 .lock 结尾')
  if (message.length > 2000) return badRequest('提交说明太长（最多 2000 个字符）')
  if (!isLocalAbsolutePath(dir)) return badRequest('本地目录必须是本机磁盘的绝对路径（不支持网络共享 UNC 路径）')
  if (signal && signal.aborted) return canceled({ error: '推送已取消，尚未修改远端。' })
  let dirInfo = null
  try { dirInfo = await stat(dir) } catch (error) { dirInfo = null }
  if (dirInfo === null) return badRequest('本地目录不存在：' + dir)
  if (dirInfo.isDirectory() !== true) return badRequest('本地路径不是目录：' + dir)
  const collected = await collectFiles(dir, MAX_FILES)
  const files = collected.files
  plannedFiles = files.length
  const excluded = collected.skipped
  if (files.length === 0) return badRequest('目录里没有可提交的文件（可能全是 node_modules / 空目录）')

  const base = '/repos/' + owner + '/' + repo
  const encodePath = (name) => name.split('/').map(encodeURIComponent).join('/')
  const headPath = base + '/git/ref/heads/' + encodePath(branch)
  const refPath = base + '/git/refs/heads/' + encodePath(branch)
  const success = (sha, extra) => Object.assign({
    ok: true, complete: true, partial: false, remoteChanged: true,
    owner, repo, branch, sha, files: files.length, completedFiles: files.length, totalFiles: files.length, skipped: excluded,
    url: 'https://github.com/' + owner + '/' + repo + '/commit/' + sha,
  }, extra || {})
  const ghFailed = (stage, result, extra) => {
    if (result && result.canceled) return canceled(extra)
    return fail(stage + '：' + ((result && result.error) || '未知错误'), Object.assign({
      kind: result && result.kind, retryAfter: result && result.retryAfter,
    }, extra || {}))
  }

  const head = await callGh(headPath, { signal })
  if (!head.ok && head.canceled) return canceled({ error: '推送已取消，尚未修改远端。' })
  let parentSha = null
  let baseTree = null
  let isEmpty = false
  let newBranch = false
  let emptyRepoDefaultBranch = ''
  if (head.ok === true) {
    parentSha = head.data.object.sha
    const commit = await callGh(base + '/git/commits/' + parentSha, { signal })
    if (commit.ok !== true) return ghFailed('读取分支最新 commit 失败', commit)
    baseTree = commit.data.tree.sha
  } else if (head.code === 409 || head.code === 404) {
    const info = await callGh(base, { signal })
    if (info.ok !== true) return ghFailed('读取仓库失败', info)
    isEmpty = info.data.size === 0
    if (isEmpty === true && typeof info.data.default_branch === 'string') emptyRepoDefaultBranch = info.data.default_branch
    if (!isEmpty) {
      const defaultBranch = typeof info.data.default_branch === 'string' ? info.data.default_branch : ''
      if (defaultBranch === '') return fail('分支不存在，而且仓库没有默认分支：' + branch)
      const def = await callGh(base + '/git/ref/heads/' + encodePath(defaultBranch), { signal })
      if (def.ok !== true) return ghFailed('读取默认分支 ' + defaultBranch + ' 失败', def)
      parentSha = def.data.object.sha
      const parent = await callGh(base + '/git/commits/' + parentSha, { signal })
      if (parent.ok !== true) return ghFailed('读取默认分支 ' + defaultBranch + ' 的最新 commit 失败', parent)
      baseTree = parent.data.tree.sha
      newBranch = true // 延迟到最后创建：上传中途失败时不留下空分支或部分提交。
    }
  } else {
    return ghFailed('读取分支失败', head)
  }

  let remaining = files
  let bootstrap = null
  if (isEmpty === true) {
    const first = files[0]
    let bytes = null
    try { bytes = await readRegularFileBounded(first.abs) } catch (error) {
      return fail(error && error.code === 'FILE_TOO_LARGE'
        ? '仓库是空的，且第一个文件在扫描后变大，超过 100MB 上限：' + first.path
        : '仓库是空的，且第一个文件读不到：' + first.path)
    }
    if (signal && signal.aborted) return canceled({ error: '推送已取消，尚未修改远端。' })
    const putPath = base + '/contents/' + encodePath(first.path)
    const encoded = bytes.toString('base64')
    let put = await callGh(putPath, { method: 'PUT', body: { message, content: encoded, branch }, timeoutMs: 180000, signal })
    if (put.canceled) return canceled({ error: '推送已取消；空仓库的初始提交可能已写入，但未收到确认。请先刷新仓库确认，再决定是否重试。', uncertain: true, remoteChanged: null })
    // 只在目标就是默认分支时才兼容“省略 branch”的回退，避免把内容误推到默认分支。
    if (put.ok !== true && put.code === 422 && emptyRepoDefaultBranch !== '' && branch === emptyRepoDefaultBranch) {
      put = await callGh(putPath, { method: 'PUT', body: { message, content: encoded }, timeoutMs: 180000, signal })
      if (put.canceled) return canceled({ error: '推送已取消；空仓库的初始提交可能已写入，但未收到确认。请先刷新仓库确认，再决定是否重试。', uncertain: true, remoteChanged: null })
    }
    if (put.ok !== true) {
      const uncertain = isAmbiguousRemoteFailure(put)
      return ghFailed('仓库是空的，先建初始提交也失败了', put, uncertain
        ? { uncertain: true, remoteChanged: null, error: '仓库是空的，初始提交的结果未确认（' + put.error + '）。请先刷新仓库：若已有首个文件，重试会补齐其余文件。' }
        : {})
    }
    const again = await callGh(headPath, { signal })
    if (again.ok !== true) {
      const partialInfo = { files: [first.path], commit: (put.data && put.data.commit && put.data.commit.sha) || null }
      const partial = { partial: true, remoteChanged: true, completedFiles: 1, ...partialInfo }
      if (again.canceled) return canceled({ error: '推送已取消；空仓库的初始文件已提交，但尚未完成其余文件，请重试补齐。', ...partial })
      return ghFailed('仓库是空的，初始文件已提交，但读取新分支失败（远端已有首个文件，可重试补齐其余文件）', again, partial)
    }
    parentSha = again.data.object.sha
    const boot = await callGh(base + '/git/commits/' + parentSha, { signal })
    if (boot.ok !== true) {
      const partialInfo = { files: [first.path], commit: parentSha }
      const partial = { partial: true, remoteChanged: true, completedFiles: 1, ...partialInfo }
      if (boot.canceled) return canceled({ error: '推送已取消；空仓库的初始文件已提交，但尚未完成其余文件，请重试补齐。', ...partial })
      return ghFailed('仓库是空的，初始文件已提交，但读取它的 tree 失败（远端已有首个文件，可重试补齐其余文件）', boot, partial)
    }
    baseTree = boot.data.tree.sha
    bootstrap = { path: first.path, commit: parentSha }
    remaining = files.slice(1)
    if (remaining.length === 0) return success(parentSha)
  }

  const entries = []
  const failed = []
  let uploadedCount = 0
  let unchangedCount = 0
  // 读取远端现有 tree 用于增量复用；任何读取/截断/异常都安全回退到全量上传。
  const remoteTree = remaining.length > 0 && typeof baseTree === 'string' && baseTree !== ''
    ? await loadRemoteTreeMap(callGh, base, baseTree, signal)
    : null
  const localPaths = new Set(files.map((file) => file.path))
  const remoteOnly = remoteTree ? Array.from(remoteTree.keys()).filter((remotePath) => !localPaths.has(remotePath)).sort() : []
  if (input.mirrorDelete === true && isEmpty !== true) {
    if (collected.overflow === true) return badRequest('本地文件超过单次推送上限，已取消镜像删除且未修改远端。')
    if (remoteTree === null) return fail('无法读取远端完整文件树，已取消镜像删除且未修改远端。请稍后重试。', { skipped: excluded })
    for (const remotePath of remoteOnly) entries.push({ path: remotePath, mode: '100644', type: 'blob', sha: null })
  }
  let cursor = 0
  while (cursor < remaining.length) {
    if (signal && signal.aborted) {
      return canceled(bootstrap
        ? { error: '推送已取消；空仓库的初始文件已提交，其余文件尚未上传，请重试补齐。', skipped: excluded, partial: true, remoteChanged: true, completedFiles: 1, files: [bootstrap.path], commit: bootstrap.commit }
        : { error: '推送已取消，远端分支尚未修改。', skipped: excluded })
    }
    // 最多 8 个一并发，且一批原始字节不超过 32MB；大文件单独顺序上传，避免 base64 峰值爆内存。
    const slice = []
    let batchBytes = 0
    while (cursor < remaining.length && slice.length < 8) {
      const candidate = remaining[cursor]
      if (slice.length > 0 && batchBytes + candidate.size > 32 * 1024 * 1024) break
      slice.push(candidate)
      batchBytes += candidate.size
      cursor++
    }
    const results = await Promise.all(slice.map(async (file) => {
      if (signal && signal.aborted) return { file, error: '请求已取消', canceled: true, kind: 'canceled' }
      let content
      try { content = await readRegularFileBounded(file.abs) } catch (error) {
        return {
          file,
          error: error && error.code === 'FILE_TOO_LARGE' ? '文件在扫描后变大，超过 100MB 上限' : '读不到文件',
          kind: error && error.code === 'FILE_TOO_LARGE' ? 'file_too_large' : 'read_failed',
        }
      }
      const localSha = gitBlobSha(content)
      const remoteSha = remoteTree ? remoteTree.get(file.path) : null
      if (remoteSha && remoteSha === localSha) return { file, sha: remoteSha, unchanged: true }
      const encoded = content.toString('base64')
      const blob = await callGh(base + '/git/blobs', {
        method: 'POST',
        body: { content: encoded, encoding: 'base64' },
        // 生产宿主按分段写入同一段 JSON，避免为 100MB 文件再复制一份完整 JSON 字符串；测试仍可断言 body。
        bodyParts: ['{"content":"', encoded, '","encoding":"base64"}'],
        timeoutMs: 180000,
        signal,
      })
      if (blob.ok !== true) return { file, error: blob.error || '上传失败', canceled: blob.canceled === true, kind: blob.kind || 'upload_failed', retryAfter: blob.retryAfter }
      return { file, sha: blob.data.sha }
    }))
    let batchFailed = false
    for (const row of results) {
      if (row.error !== undefined) {
        failed.push({ path: row.file.path, reason: row.error, kind: row.kind, retryAfter: row.retryAfter, canceled: row.canceled === true })
        batchFailed = true
        continue
      }
      if (row.unchanged === true) { unchangedCount++; continue }
      uploadedCount++
      entries.push({ path: row.file.path, mode: '100644', type: 'blob', sha: row.sha })
    }
    if (batchFailed) break
  }
  if (failed.length > 0) {
    const first = failed[0]
    const info = { failed, kind: first.kind || 'upload_failed', retryAfter: first.retryAfter, filesUploaded: uploadedCount, skipped: excluded }
    if (bootstrap) Object.assign(info, { partial: true, remoteChanged: true, completedFiles: 1, commit: bootstrap.commit })
    const outcome = bootstrap ? '空仓库的首个文件已提交，但其余文件未完成；请处理后重试补齐。' : '远端分支没有修改，请处理后重试。'
    if (first.canceled && failed.every((row) => row.canceled)) return canceled(Object.assign({ error: '推送已取消；' + (bootstrap ? '空仓库的初始文件已提交，其余文件尚未上传。' : '远端分支尚未修改。') }, info))
    return fail('上传中断：' + failed.length + ' 个文件未上传，首个是 ' + first.path + ' → ' + first.reason + '。' + outcome, info)
  }
  if (entries.length === 0) {
    if (bootstrap === null && uploadedCount === 0 && unchangedCount > 0) {
      return success(parentSha, {
        unchanged: true, remoteChanged: false, uploadedFiles: 0, unchangedFiles: unchangedCount,
        skipped: excluded,
      })
    }
    return fail('没有可写入 Git tree 的文件', { failed, skipped: excluded, uploadedFiles: uploadedCount })
  }

  const tree = await callGh(base + '/git/trees', {
    method: 'POST',
    body: { base_tree: baseTree, tree: entries },
    signal,
  })
  if (tree.ok !== true) {
    return ghFailed(bootstrap ? '空仓库的初始文件已提交，但建 tree 失败（远端已有首个文件，可重试补齐其余文件）' : '建 tree 失败', tree, Object.assign({ filesUploaded: uploadedCount, skipped: excluded }, bootstrap ? { partial: true, remoteChanged: true, completedFiles: 1, commit: bootstrap.commit } : {}))
  }
  const commitBody = { message, tree: tree.data.sha, parents: [parentSha] }
  const commit = await callGh(base + '/git/commits', { method: 'POST', body: commitBody, signal })
  if (commit.ok !== true) {
    return ghFailed(bootstrap ? '空仓库的初始文件已提交，但建 commit 失败（远端已有首个文件，可重试补齐其余文件）' : '建 commit 失败', commit, Object.assign({ filesUploaded: uploadedCount, skipped: excluded }, bootstrap ? { partial: true, remoteChanged: true, completedFiles: 1, commit: bootstrap.commit } : {}))
  }

  let ref
  if (newBranch === true) {
    ref = await callGh(base + '/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha: commit.data.sha }, signal })
    if (ref.ok !== true && ref.code === 422) {
      // 只接管“并发创建但还指向原来的父提交”的安全快进；别人已经推进的分支绝不覆盖。
      const current = await callGh(headPath, { signal })
      if (current.ok === true && current.data.object.sha === parentSha) {
        ref = await callGh(refPath, { method: 'PATCH', body: { sha: commit.data.sha, force: false }, signal })
      }
    }
  } else {
    ref = await callGh(refPath, { method: 'PATCH', body: { sha: commit.data.sha, force: false }, signal })
  }
  if (ref.ok !== true) {
    const detail = commit.data.sha
    const ambiguous = isAmbiguousRemoteFailure(ref)
    const info = { kind: ref.kind || 'ref_failed', retryAfter: ref.retryAfter, commit: detail, filesUploaded: uploadedCount, skipped: excluded }
    if (bootstrap) Object.assign(info, { partial: true, remoteChanged: true, completedFiles: 1 })
    if (ambiguous) Object.assign(info, bootstrap ? { uncertain: true } : { uncertain: true, remoteChanged: null })
    if (ref.canceled) return canceled(Object.assign({
      error: '推送已取消，但更新远端分支的结果未确认：分支可能已经更新，也可能尚未更新。请先刷新仓库核对最新提交，不要立即重试。',
    }, info, bootstrap ? { commit: bootstrap.commit, files: files.map((file) => file.path) } : {}))
    if (ref.code === 422) return fail('远端分支在推送期间出现了新提交，本次没有覆盖它。请刷新后重试（新 commit ' + detail + ' 未挂到分支）。', info)
    if (ambiguous) {
      return fail('更新远端分支的结果未确认：' + ref.error + '。已上传的文件和临时 commit ' + detail + ' 可能已挂到分支，也可能没有；请先刷新仓库核对最新提交，不要立即重试。' + (bootstrap ? '空仓库的首个引导文件已提交。' : ''), info)
    }
    return fail('文件已上传并生成临时 commit，但更新远端分支失败：' + ref.error + '（commit ' + detail + '；' + (bootstrap ? '远端仍只有空仓库引导提交的首个文件' : '远端分支未改变') + '，可重试推送）', info)
  }
  return success(commit.data.sha, {
    uploadedFiles: uploadedCount + (bootstrap ? 1 : 0),
    unchangedFiles: unchangedCount,
    deletedFiles: input.mirrorDelete === true ? remoteOnly.length : 0,
    deleted: input.mirrorDelete === true ? remoteOnly : [],
  })
}

async function handlePush(req, res, runPush = pushProject) {
  const body = await readJson(req, 256 * 1024)
  if (body.ok !== true) { sendJson(res, 400, { ok: false, error: body.error }); return }
  const input = body.value || {}
  let operationId = input.operationId
  if (operationId === undefined || operationId === null || operationId === '') operationId = randomUUID()
  if (!isValidOperationId(operationId)) { sendJson(res, 400, { ok: false, error: '推送请求标识不合法' }); return }
  pruneExpiredPushJobs()
  const existing = pushJobs.get(operationId)
  if (existing) {
    if (existing.state === 'running') {
      sendJson(res, 409, { ok: false, kind: 'push_in_progress', operationId, error: '这次推送仍在进行中。请先刷新仓库核对状态，不要重复提交。' })
    } else {
      sendJson(res, 200, existing.result)
    }
    return
  }
  makeRoomForNewPushJob()
  if (pushJobs.size >= MAX_PUSH_JOBS) {
    sendJson(res, 429, { ok: false, kind: 'push_queue_full', error: '正在处理的推送任务过多，请稍后重试。' })
    return
  }
  const controller = new AbortController()
  const job = { operationId, controller, state: 'running', result: null, cancelRequested: false, createdAt: Date.now(), finishedAt: 0 }
  pushJobs.set(operationId, job)
  if (pendingPushCancels.has(operationId)) {
    pendingPushCancels.delete(operationId)
    job.cancelRequested = true
    controller.abort()
  }
  let result
  try {
    result = await runPush(input, { signal: controller.signal })
  } catch (error) {
    // 没走到可判定的返回点就不能断言远端没变；保留“结果未确认”，由用户刷新核对。
    const detail = String((error && error.message) || error)
    console.error('[github-desk] 推送处理异常：' + detail)
    result = { ok: false, error: '推送处理中断，远端结果未确认；请先刷新仓库核对最新提交，不要立即重试。', kind: 'internal', httpStatus: 500, remoteChanged: null, uncertain: true }
  }
  result = Object.assign({}, result, { operationId, cancelRequested: job.cancelRequested === true })
  job.state = 'done'
  job.result = result
  job.finishedAt = Date.now()
  if (res.writableEnded === true || res.destroyed === true) return
  const status = result.ok === true ? 200 : (result.httpStatus || (result.canceled === true ? 499 : 500))
  sendJson(res, status, result)
}

async function handlePushCancel(req, res) {
  const body = await readJson(req, 4096)
  if (body.ok !== true) { sendJson(res, 400, { ok: false, error: body.error }); return }
  const operationId = body.value && body.value.operationId
  if (!isValidOperationId(operationId)) { sendJson(res, 400, { ok: false, error: '缺少有效的推送请求标识' }); return }
  pruneExpiredPushJobs()
  const job = pushJobs.get(operationId)
  if (!job) {
    rememberPendingCancel(operationId)
    sendJson(res, 202, { ok: true, operationId, cancelRequested: true, state: 'pending' })
    return
  }
  if (job.state === 'done') {
    sendJson(res, 200, { ok: true, operationId, cancelRequested: false, alreadyFinished: true, result: job.result })
    return
  }
  job.cancelRequested = true
  if (!job.controller.signal.aborted) job.controller.abort()
  sendJson(res, 202, { ok: true, operationId, cancelRequested: true, state: 'canceling' })
}

function handlePushStatus(url, res) {
  const operationId = url.searchParams.get('operationId') || ''
  if (!isValidOperationId(operationId)) { sendJson(res, 400, { ok: false, error: '缺少有效的推送请求标识' }); return }
  pruneExpiredPushJobs()
  const job = pushJobs.get(operationId)
  if (!job) { sendJson(res, 404, { ok: false, kind: 'unknown_operation', error: '已找不到这次推送的状态，可能服务已重启。请先刷新仓库核对最新提交，不要立即重试。' }); return }
  if (job.state === 'running') {
    sendJson(res, 200, { ok: true, operationId, running: true, cancelRequested: job.cancelRequested === true })
    return
  }
  sendJson(res, 200, { ok: true, operationId, running: false, result: job.result })
}
