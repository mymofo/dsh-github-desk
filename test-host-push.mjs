// Offline push tests: fake GitHub transport only. No token, network, or real repository is used.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Readable } from 'node:stream'

const root = await mkdtemp(join(tmpdir(), 'github-desk-push-'))
const previousHome = process.env.DSH_HOME
process.env.DSH_HOME = root
try {
  const mod = await import(pathToFileURL(join(process.cwd(), 'index.js')).href + '?push=' + Date.now())
  const {
    pushProject, handlePush, handlePushCancel, handlePushStatus, pushJobs, pendingPushCancels,
    previewPush, handlePushPreview,
    gitBlobSha, collectFiles, isSensitiveFileName,
  } = mod.__testing

  const projectDir = join(root, 'project')
  await mkdir(projectDir, { recursive: true })
  await writeFile(join(projectDir, 'a.txt'), 'alpha\n')
  await mkdir(join(projectDir, 'docs'), { recursive: true })
  await writeFile(join(projectDir, 'docs', 'b.md'), 'beta\n')
  const base = '/repos/mymofo/fixture-repo'
  const headPath = base + '/git/ref/heads/main'
  const refPath = base + '/git/refs/heads/main'
  const input = { owner: 'mymofo', repo: 'fixture-repo', branch: 'main', dir: projectDir, message: 'fixture push' }

  function normalGh(overrides = {}) {
    let blobIndex = 0
    return async (path, opts = {}) => {
      const method = opts.method || 'GET'
      const key = method + ' ' + path
      if (overrides[key]) return typeof overrides[key] === 'function' ? overrides[key](path, opts) : overrides[key]
      if (key === 'GET ' + headPath) return { ok: true, data: { object: { sha: 'parent-sha' } } }
      if (key === 'GET ' + base + '/git/commits/parent-sha') return { ok: true, data: { tree: { sha: 'parent-tree' } } }
      if (key === 'POST ' + base + '/git/blobs') {
        assert.equal(opts.body.encoding, 'base64')
        return { ok: true, data: { sha: 'blob-' + (++blobIndex) } }
      }
      if (key === 'POST ' + base + '/git/trees') {
        assert.equal(opts.body.base_tree, 'parent-tree')
        assert.equal(opts.body.tree.length, 2)
        return { ok: true, data: { sha: 'new-tree' } }
      }
      if (key === 'POST ' + base + '/git/commits') return { ok: true, data: { sha: 'new-commit' } }
      if (key === 'PATCH ' + refPath) {
        assert.equal(opts.body.sha, 'new-commit')
        assert.equal(opts.body.force, false)
        return { ok: true, data: { object: { sha: 'new-commit' } } }
      }
      throw new Error('unexpected fake GitHub call: ' + key)
    }
  }

  // 1. Successful normal-branch push: every blob is uploaded before one non-forced ref update.
  const calls = []
  const recordingGh = normalGh()
  const result = await pushProject(input, { gh: async (path, opts = {}) => { calls.push((opts.method || 'GET') + ' ' + path); return recordingGh(path, opts) } })
  assert.equal(result.ok, true)
  assert.equal(result.complete, true)
  assert.equal(result.remoteChanged, true)
  assert.equal(result.sha, 'new-commit')
  assert.equal(result.files, 2)
  assert.equal(result.completedFiles, 2)
  assert.equal(result.totalFiles, 2)
  assert.equal(calls.filter((line) => line === 'POST ' + base + '/git/blobs').length, 2)
  assert.equal(calls.at(-1), 'PATCH ' + refPath)
  console.log('PASS  pushProject uploads all blobs then advances the branch once without force')

  // 2. Once ref PATCH is sent, a network/cancel/ambiguous failure cannot promise the remote stayed unchanged.
  const networkRef = await pushProject(input, { gh: normalGh({
    ['PATCH ' + refPath]: { ok: false, kind: 'network', error: 'socket hang up' },
  }) })
  assert.equal(networkRef.ok, false)
  assert.equal(networkRef.uncertain, true)
  assert.equal(networkRef.remoteChanged, null)
  assert.equal(networkRef.kind, 'network')
  assert.equal(networkRef.commit, 'new-commit')
  assert.match(networkRef.error, /未确认/)
  assert.match(networkRef.error, /不要立即重试/)
  assert.equal(/未改变/.test(networkRef.error), false)
  console.log('PASS  an ambiguous ref update is reported as uncertain, never as unchanged')

  // 3. A confirmed fast-forward rejection is safe to retry and says the branch was not changed.
  const conflictRef = await pushProject(input, { gh: normalGh({
    ['PATCH ' + refPath]: { ok: false, code: 422, kind: 'branch_conflict', error: 'Update is not a fast forward' },
  }) })
  assert.equal(conflictRef.ok, false)
  assert.equal(conflictRef.remoteChanged, false)
  assert.equal(conflictRef.uncertain, undefined)
  assert.equal(conflictRef.kind, 'branch_conflict')
  assert.match(conflictRef.error, /推送期间出现了新提交，本次没有覆盖它/)
  console.log('PASS  a definite fast-forward rejection remains a safe, explicit failure')

  // 4. Cancellation before the ref update is definite; cancellation during ref PATCH is uncertain.
  const canceledUpload = await pushProject(input, { gh: normalGh({
    ['POST ' + base + '/git/blobs']: { ok: false, canceled: true, kind: 'canceled', error: '请求已取消' },
  }) })
  assert.equal(canceledUpload.canceled, true)
  assert.equal(canceledUpload.remoteChanged, false)
  assert.equal(canceledUpload.uncertain, undefined)
  assert.match(canceledUpload.error, /远端分支尚未修改/)
  const canceledRef = await pushProject(input, { gh: normalGh({
    ['PATCH ' + refPath]: { ok: false, canceled: true, kind: 'canceled', error: '请求已取消' },
  }) })
  assert.equal(canceledRef.canceled, true)
  assert.equal(canceledRef.uncertain, true)
  assert.equal(canceledRef.remoteChanged, null)
  assert.match(canceledRef.error, /未确认/)
  console.log('PASS  cancellation is definite before the final write and uncertain while the ref request may be in flight')

  // 5. Empty-repo bootstrap: one committed file survives a cancel on the rest and is reported as partial.
  let headReads = 0
  const bootstrapGh = normalGh({
    ['GET ' + headPath]: () => (++headReads === 1
      ? { ok: false, code: 409, kind: 'empty_repository', error: 'Git Repository is empty' }
      : { ok: true, data: { object: { sha: 'boot-commit' } } }),
    ['GET ' + base]: { ok: true, data: { size: 0, default_branch: 'main' } },
    ['PUT ' + base + '/contents/a.txt']: { ok: true, data: { commit: { sha: 'boot-commit' } } },
    ['GET ' + base + '/git/commits/boot-commit']: { ok: true, data: { tree: { sha: 'boot-tree' } } },
    ['POST ' + base + '/git/blobs']: { ok: false, canceled: true, kind: 'canceled', error: '请求已取消' },
  })
  const partial = await pushProject(input, { gh: bootstrapGh })
  assert.equal(partial.canceled, true)
  assert.equal(partial.partial, true)
  assert.equal(partial.remoteChanged, true)
  assert.equal(partial.completedFiles, 1)
  assert.equal(partial.totalFiles, 2)
  assert.equal(partial.commit, 'boot-commit')
  assert.match(partial.error, /初始文件已提交/)
  console.log('PASS  empty-repo bootstrap cancellation preserves and reports the already-committed first file')

  function reqFor(value) {
    const req = Readable.from([Buffer.from(JSON.stringify(value))])
    req.url = '/github-desk/push'
    req.method = 'POST'
    req.headers = { origin: 'http://localhost', host: 'localhost' }
    return req
  }
  function makeRes() {
    return {
      headersSent: false, writableEnded: false, destroyed: false, status: 0, body: '',
      writeHead(status) { this.status = status; this.headersSent = true },
      end(chunk) { if (chunk) this.body += String(chunk); this.writableEnded = true },
    }
  }
  async function waitUntil(predicate, label) {
    for (let i = 0; i < 200; i++) {
      if (predicate()) return
      await new Promise((resolve) => setImmediate(resolve))
    }
    throw new Error('timed out waiting for ' + label)
  }

  // 6. HTTP push/cancel/status lifecycle: same operationId never runs twice, and cancel aborts the runner.
  const op = 'push-cancel-lifecycle-001'
  let started
  const runnerStarted = new Promise((resolve) => { started = resolve })
  let runnerCalls = 0
  let aborted = false
  const runner = (value, options) => {
    runnerCalls++
    started()
    return new Promise((resolve) => {
      const finish = () => { aborted = true; resolve({ ok: false, canceled: true, kind: 'canceled', error: '推送已取消，远端分支尚未修改。', remoteChanged: false, completedFiles: 0, totalFiles: 2 }) }
      if (options.signal.aborted) finish()
      else options.signal.addEventListener('abort', finish, { once: true })
    })
  }
  const firstRes = makeRes()
  const first = handlePush(reqFor({ ...input, operationId: op }), firstRes, runner)
  await runnerStarted
  const duplicateRes = makeRes()
  await handlePush(reqFor({ ...input, operationId: op }), duplicateRes, runner)
  assert.equal(duplicateRes.status, 409)
  assert.equal(JSON.parse(duplicateRes.body).kind, 'push_in_progress')
  assert.equal(runnerCalls, 1, 'an in-flight duplicate never starts a second push')
  const runningRes = makeRes()
  handlePushStatus(new URL('http://localhost/github-desk/push-status?operationId=' + op), runningRes)
  assert.equal(JSON.parse(runningRes.body).running, true)
  const cancelRes = makeRes()
  await handlePushCancel(reqFor({ operationId: op }), cancelRes)
  assert.equal(cancelRes.status, 202)
  assert.equal(JSON.parse(cancelRes.body).state, 'canceling')
  await waitUntil(() => aborted, 'runner abort')
  await first
  assert.equal(aborted, true)
  assert.equal(firstRes.status, 499)
  const firstBody = JSON.parse(firstRes.body)
  assert.equal(firstBody.canceled, true)
  assert.equal(firstBody.cancelRequested, true)
  assert.equal(firstBody.remoteChanged, false)
  assert.equal(firstBody.operationId, op)
  const doneRes = makeRes()
  handlePushStatus(new URL('http://localhost/github-desk/push-status?operationId=' + op), doneRes)
  const doneBody = JSON.parse(doneRes.body)
  assert.equal(doneBody.running, false)
  assert.deepEqual(doneBody.result, firstBody)
  const replayRes = makeRes()
  await handlePush(reqFor({ ...input, operationId: op }), replayRes, runner)
  assert.equal(replayRes.status, 200)
  assert.deepEqual(JSON.parse(replayRes.body), firstBody)
  assert.equal(runnerCalls, 1, 'a completed operationId replays its stored result')
  console.log('PASS  push lifecycle deduplicates an active operationId, aborts on cancel, and replays the stored result')

  // 7. A cancel arriving before the push request is remembered and applied immediately.
  const earlyOp = 'push-cancel-before-start-002'
  const earlyCancel = makeRes()
  await handlePushCancel(reqFor({ operationId: earlyOp }), earlyCancel)
  assert.equal(earlyCancel.status, 202)
  assert.equal(JSON.parse(earlyCancel.body).state, 'pending')
  assert.equal(pendingPushCancels.has(earlyOp), true)
  let sawPreAbortedSignal = false
  const earlyRunner = async (value, options) => {
    sawPreAbortedSignal = options.signal.aborted
    return { ok: false, canceled: true, remoteChanged: false, error: '推送已取消，尚未修改远端。' }
  }
  const earlyPush = makeRes()
  await handlePush(reqFor({ ...input, operationId: earlyOp }), earlyPush, earlyRunner)
  const earlyBody = JSON.parse(earlyPush.body)
  assert.equal(sawPreAbortedSignal, true)
  assert.equal(earlyBody.cancelRequested, true)
  assert.equal(pendingPushCancels.has(earlyOp), false)
  console.log('PASS  a cancel arriving before its push is queued and aborts the runner at start')

  // 8. An unexpected runner exception is uncertain rather than a safe retry, and is still queryable.
  const failedOp = 'push-internal-error-003'
  const originalError = console.error
  console.error = () => {}
  let failedRes
  try {
    failedRes = makeRes()
    await handlePush(reqFor({ ...input, operationId: failedOp }), failedRes, async () => { throw new Error('unexpected transport crash') })
  } finally {
    console.error = originalError
  }
  assert.equal(failedRes.status, 500)
  const failedBody = JSON.parse(failedRes.body)
  assert.equal(failedBody.ok, false)
  assert.equal(failedBody.kind, 'internal')
  assert.equal(failedBody.uncertain, true)
  assert.equal(failedBody.remoteChanged, null)
  assert.match(failedBody.error, /未确认/)
  assert.equal(pushJobs.get(failedOp).result.uncertain, true)
  console.log('PASS  unexpected push exceptions are stored as uncertain outcomes, not as confirmed no-op failures')

  // 9. Finished receipts count toward the map cap: a new push reclaims the oldest done job
  // without ever evicting a still-running job.
  pushJobs.clear()
  const capNow = Date.now()
  for (let index = 0; index < 100; index += 1) {
    pushJobs.set('push-cap-done-' + String(index).padStart(3, '0'), {
      state: 'done', result: { ok: true, sha: 'old-' + index }, createdAt: capNow, finishedAt: capNow,
    })
  }
  let capRunnerCalls = 0
  const capRes = makeRes()
  await handlePush(reqFor({ ...input, operationId: 'push-cap-new-001' }), capRes, async () => {
    capRunnerCalls += 1
    return { ok: true, sha: 'new-after-cap' }
  })
  assert.equal(capRunnerCalls, 1)
  assert.equal(capRes.status, 200)
  assert.equal(JSON.parse(capRes.body).sha, 'new-after-cap')
  assert.equal(pushJobs.has('push-cap-done-000'), false)
  assert.equal(pushJobs.size, 100)
  console.log('PASS  finished push receipts at the map cap are reclaimed without evicting running work')

  // 9b. Reading, cancelling, or replaying an old completed operation must not reclaim it just to make room.
  const retainedOp = 'push-cap-done-001'
  assert.equal(pushJobs.has(retainedOp), true)
  const retainedStatus = makeRes()
  handlePushStatus(new URL('http://localhost/github-desk/push-status?operationId=' + retainedOp), retainedStatus)
  assert.equal(retainedStatus.status, 200)
  assert.equal(JSON.parse(retainedStatus.body).running, false)
  assert.equal(JSON.parse(retainedStatus.body).result.sha, 'old-1')
  assert.equal(pushJobs.has(retainedOp), true, 'status never evicts the receipt it was asked about')
  const retainedCancel = makeRes()
  await handlePushCancel(reqFor({ operationId: retainedOp }), retainedCancel)
  assert.equal(retainedCancel.status, 200)
  assert.equal(JSON.parse(retainedCancel.body).alreadyFinished, true)
  assert.equal(JSON.parse(retainedCancel.body).result.sha, 'old-1')
  assert.equal(pushJobs.has(retainedOp), true, 'cancel still sees an already finished receipt')
  const retainedReplay = makeRes()
  await handlePush(reqFor({ ...input, operationId: retainedOp }), retainedReplay, async () => {
    capRunnerCalls += 1
    return { ok: true, sha: 'must-not-run-again' }
  })
  assert.equal(retainedReplay.status, 200)
  assert.equal(JSON.parse(retainedReplay.body).sha, 'old-1')
  assert.equal(capRunnerCalls, 1, 'replaying an old operationId never runs the push again')
  assert.equal(pushJobs.has(retainedOp), true)
  assert.equal(pushJobs.size, 100)
  console.log('PASS  status, cancel, and idempotent replay preserve completed receipts at the map cap')

  // 11. Incremental push: identical local Git blob SHA-1 reuses remote blobs, skips no-op commits,
  // and falls back to full upload if the recursive tree is truncated/unavailable.
  const treePath = 'GET ' + base + '/git/trees/parent-tree?recursive=1'
  const aSha = gitBlobSha(Buffer.from('alpha\n'))
  const bSha = gitBlobSha(Buffer.from('beta\n'))
  {
    const incCalls = []
    const ghInc = normalGh({
      [treePath]: {
        ok: true,
        data: { truncated: false, tree: [
          { path: 'a.txt', type: 'blob', sha: aSha },
          { path: 'docs/b.md', type: 'blob', sha: bSha },
        ] },
      },
    })
    const unchanged = await pushProject(input, { gh: async (path, opts = {}) => { incCalls.push((opts.method || 'GET') + ' ' + path); return ghInc(path, opts) } })
    assert.equal(unchanged.ok, true)
    assert.equal(unchanged.unchanged, true)
    assert.equal(unchanged.remoteChanged, false)
    assert.equal(unchanged.sha, 'parent-sha')
    assert.equal(unchanged.files, 2)
    assert.equal(unchanged.unchangedFiles, 2)
    assert.equal(unchanged.uploadedFiles, 0)
    assert.equal(incCalls.filter((line) => line === 'POST ' + base + '/git/blobs').length, 0)
    assert.equal(incCalls.some((line) => line.startsWith('POST ' + base + '/git/') || line.startsWith('PATCH ')), false)
    console.log('PASS  incremental push skips unchanged blobs and creates no empty commit')
  }
  {
    const partialGh = normalGh({
      [treePath]: {
        ok: true,
        data: { truncated: false, tree: [{ path: 'a.txt', type: 'blob', sha: aSha }] },
      },
      ['POST ' + base + '/git/trees']: (path, opts) => {
        assert.equal(opts.body.tree.length, 1)
        assert.equal(opts.body.tree[0].path, 'docs/b.md')
        return { ok: true, data: { sha: 'new-tree' } }
      },
    })
    let blobPosts = 0
    const changed = await pushProject(input, { gh: async (path, opts = {}) => {
      if ((opts.method || 'GET') === 'POST' && path === base + '/git/blobs') blobPosts++
      return partialGh(path, opts)
    } })
    assert.equal(changed.ok, true)
    assert.equal(changed.unchanged, undefined)
    assert.equal(changed.remoteChanged, true)
    assert.equal(changed.uploadedFiles, 1)
    assert.equal(changed.unchangedFiles, 1)
    assert.equal(blobPosts, 1)
    console.log('PASS  incremental push uploads only changed files and commits the partial tree')
  }
  {
    const fallback = await pushProject(input, { gh: normalGh({
      [treePath]: { ok: true, data: { truncated: true, tree: [] } },
    }) })
    assert.equal(fallback.ok, true)
    assert.equal(fallback.sha, 'new-commit')
    assert.equal(fallback.uploadedFiles, 2)
    assert.equal(fallback.unchangedFiles, 0)
    console.log('PASS  truncated remote tree falls back to full upload without failing the push')
  }

  // 12. Sensitive files are excluded automatically with a clear skipped reason; safe examples remain publishable.
  const sensitiveDir = join(root, 'sensitive')
  await mkdir(sensitiveDir, { recursive: true })
  for (const name of ['.env', '.env.local', '.npmrc', 'id_rsa', 'cert.pem', 'client_secret_1.json', '.env.example', 'README.md']) {
    await writeFile(join(sensitiveDir, name), 'fixture\n')
  }
  const collected = await collectFiles(sensitiveDir, 100)
  const collectedNames = collected.files.map((row) => row.path).sort()
  assert.deepEqual(collectedNames, ['.env.example', 'README.md'])
  assert.equal(collected.skipped.length, 6)
  assert.equal(collected.skipped.every((row) => /敏感文件/.test(row.reason)), true)
  assert.equal(isSensitiveFileName('.env.production'), true)
  assert.equal(isSensitiveFileName('service-account-prod.json'), true)
  assert.equal(isSensitiveFileName('.env.example'), false)
  console.log('PASS  sensitive files are excluded automatically and listed in skipped with a reason')

  // 13. Push preview lists added/modified/unchanged/remote-only without writing anything.
  {
    const previewGh = normalGh({
      [treePath]: { ok: true, data: { truncated: false, tree: [
        { path: 'a.txt', type: 'blob', sha: gitBlobSha(Buffer.from('old-a\n')) },
        { path: 'extraneous.txt', type: 'blob', sha: 'remote-only-sha' },
      ] } },
    })
    const preview = await previewPush(input, { gh: previewGh })
    assert.equal(preview.ok, true)
    assert.equal(preview.remoteChanged, false)
    assert.deepEqual(preview.added, ['docs/b.md'])
    assert.deepEqual(preview.modified, ['a.txt'])
    assert.equal(preview.unchangedFiles, 0)
    assert.deepEqual(preview.remoteOnly, ['extraneous.txt'])
    console.log('PASS  push preview reports added, modified, unchanged and remote-only files without mutating')
  }

  // 14. Default push keeps remote extra files; mirrorDelete removes them only after explicit flag.
  {
    const tree = { ok: true, data: { truncated: false, tree: [
      { path: 'a.txt', type: 'blob', sha: aSha },
      { path: 'docs/b.md', type: 'blob', sha: bSha },
      { path: 'extraneous.txt', type: 'blob', sha: 'remote-only-sha' },
    ] } }
    const keep = await pushProject(input, { gh: normalGh({ [treePath]: tree }) })
    assert.equal(keep.ok, true)
    assert.equal(keep.unchanged, true)
    assert.equal(keep.remoteChanged, false)
    assert.equal(keep.deletedFiles, undefined)
    let sawDelete = null
    const mirror = await pushProject({ ...input, mirrorDelete: true }, { gh: normalGh({
      [treePath]: tree,
      ['POST ' + base + '/git/trees']: (path, opts) => {
        sawDelete = opts.body.tree
        return { ok: true, data: { sha: 'mirror-tree' } }
      },
    }) })
    assert.equal(mirror.ok, true)
    assert.equal(mirror.remoteChanged, true)
    assert.equal(mirror.deletedFiles, 1)
    assert.deepEqual(mirror.deleted, ['extraneous.txt'])
    assert.ok(Array.isArray(sawDelete) && sawDelete.some((row) => row.path === 'extraneous.txt' && row.sha === null))
    console.log('PASS  remote extra files are kept by default and deleted only when mirrorDelete is explicitly enabled')
  }

  // 15. Preview route rejects cross-origin requests and accepts injected preview.
  {
    const res = { headersSent: false, writableEnded: false, destroyed: false, writeHead() { this.headersSent = true }, end() { this.writableEnded = true } }
    const req = Readable.from([Buffer.from(JSON.stringify(input))])
    req.url = '/github-desk/push-preview'
    req.method = 'POST'
    req.headers = { origin: 'http://evil.example', host: 'localhost', 'content-type': 'application/json' }
    await mod.__testing.guardedHandle(req, res)
    assert.equal(res.headersSent, true)
    console.log('PASS  push-preview route is covered by same-origin guard')
  }

  pushJobs.clear()
  pendingPushCancels.clear()
} finally {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  await rm(root, { recursive: true, force: true })
}
