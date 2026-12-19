// 离线验证推送的远端提交语义：失败/取消/重试不会把临时对象说成已推送，也不会悄悄覆盖分支。
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const mod = await import(pathToFileURL(join(process.cwd(), 'index.js')).href)
const { pushProject, githubHttpError, isSameOrigin } = mod.__testing
const canceledResponse = { ok: false, code: 0, kind: 'canceled', canceled: true, error: '请求已取消' }

async function project(t, names) {
  const root = await mkdtemp(join(tmpdir(), 'github-desk-push-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = join(root, 'project')
  await mkdir(dir)
  for (const name of names) await writeFile(join(dir, name), name, 'utf8')
  return dir
}

function input(dir) {
  return { owner: 'octo', repo: 'demo', branch: 'main', dir, message: 'test: safe push' }
}

/** 模拟 GitHub REST 的提交对象模型；blob 用文件内容做标识，默认仓库已有 parentsha 提交。 */
function fakeGitHub(options = {}) {
  const calls = []
  let bootstrapped = options.bootstrapped === true
  const failBlobs = options.failBlobs || []
  const api = async (path, opts = {}) => {
    const method = opts.method || 'GET'
    calls.push({ path, method, body: opts.body })
    if (opts.signal && opts.signal.aborted) return canceledResponse
    if (method === 'GET' && path === '/repos/octo/demo/git/ref/heads/main') {
      if (options.empty === true && bootstrapped === false) return { ok: false, code: 409, kind: 'empty_repository', error: 'empty' }
      return { ok: true, data: { object: { sha: bootstrapped ? 'bootcommit' : 'parentsha' } } }
    }
    if (method === 'GET' && path === '/repos/octo/demo') {
      return { ok: true, data: { size: options.empty === true && bootstrapped === false ? 0 : 100, default_branch: 'main' } }
    }
    if (method === 'PUT' && path.startsWith('/repos/octo/demo/contents/')) {
      if (options.bootstrapPutResult) return options.bootstrapPutResult
      bootstrapped = true
      return { ok: true, data: { commit: { sha: 'bootcommit' } } }
    }
    if (method === 'GET' && path.endsWith('/git/commits/parentsha')) return { ok: true, data: { tree: { sha: 'basetree' } } }
    if (method === 'GET' && path.endsWith('/git/commits/bootcommit')) return { ok: true, data: { tree: { sha: 'boottree' } } }
    if (method === 'POST' && path.endsWith('/git/blobs')) {
      const name = Buffer.from(opts.body.content, 'base64').toString('utf8')
      if (options.abortBlob === name) {
        options.controller.abort()
        return canceledResponse
      }
      if (failBlobs.includes(name)) return { ok: false, code: 502, kind: 'server', error: '上传中断' }
      return { ok: true, data: { sha: 'blob-' + name } }
    }
    if (method === 'POST' && path.endsWith('/git/trees')) return { ok: true, data: { sha: 'newtree' } }
    if (method === 'POST' && path.endsWith('/git/commits')) return { ok: true, data: { sha: 'newcommit' } }
    if (method === 'PATCH' && path === '/repos/octo/demo/git/refs/heads/main') {
      if (options.refResult) return options.refResult
      return { ok: true, data: { object: { sha: opts.body.sha } } }
    }
    throw new Error('unexpected GitHub request: ' + method + ' ' + path)
  }
  return { api, calls }
}

test('完整推送只移动一次分支，并返回完整成功回执', async (t) => {
  const dir = await project(t, ['a.txt', 'b.txt'])
  const gh = fakeGitHub()
  const result = await pushProject(input(dir), { gh: gh.api })
  assert.equal(result.ok, true)
  assert.equal(result.complete, true)
  assert.equal(result.partial, false)
  assert.equal(result.remoteChanged, true)
  assert.equal(result.completedFiles, 2)
  assert.equal(result.totalFiles, 2)
  assert.equal(result.sha, 'newcommit')
  const moves = gh.calls.filter((c) => c.path.includes('/git/refs/'))
  assert.equal(moves.length, 1)
  assert.equal(moves[0].body.force, false)
  assert.equal(moves[0].body.sha, 'newcommit')
})

test('非空仓库上传失败时分支未动，不冒充部分完成；修正后的重试生成完整提交', async (t) => {
  const dir = await project(t, ['a.txt', 'b.txt', 'c.txt'])
  const broken = fakeGitHub({ failBlobs: ['b.txt'] })
  const failed = await pushProject(input(dir), { gh: broken.api })
  assert.equal(failed.ok, false)
  assert.equal(failed.remoteChanged, false)
  assert.equal(failed.completedFiles, 0)
  assert.equal(failed.totalFiles, 3)
  assert.notEqual(failed.partial, true)
  assert.ok(failed.failed.some((row) => row.path === 'b.txt' && row.kind === 'server'))
  assert.equal(broken.calls.some((c) => c.path.endsWith('/git/trees') || c.path.endsWith('/git/commits') || c.path.includes('/git/refs/')), false, 'blob 失败后不创建 tree/commit，也不移动分支')

  const fixed = fakeGitHub()
  const retried = await pushProject(input(dir), { gh: fixed.api })
  assert.equal(retried.ok, true)
  assert.equal(retried.complete, true)
  assert.equal(retried.completedFiles, 3)
  assert.equal(fixed.calls.filter((c) => c.path === '/repos/octo/demo/git/blobs').length, 3, '重试基于远端最新内容重新整理提交')
})

test('空仓库首文件引导成功、后续失败：如实标为部分完成，重试补齐其余文件', async (t) => {
  const dir = await project(t, ['a.txt', 'b.txt', 'c.txt'])
  const partialApi = fakeGitHub({ empty: true, failBlobs: ['b.txt'] })
  const partial = await pushProject(input(dir), { gh: partialApi.api })
  assert.equal(partial.ok, false)
  assert.equal(partial.partial, true)
  assert.equal(partial.remoteChanged, true)
  assert.equal(partial.completedFiles, 1)
  assert.equal(partial.totalFiles, 3)
  assert.equal(partial.commit, 'bootcommit')
  assert.equal(partialApi.calls.filter((c) => c.method === 'PUT' && c.path.includes('/contents/')).length, 1)
  assert.equal(partialApi.calls.some((c) => c.path.includes('/git/refs/')), false, '不会为未完成的补齐创建第二个引导提交')

  const retryApi = fakeGitHub({ empty: true, bootstrapped: true })
  const retried = await pushProject(input(dir), { gh: retryApi.api })
  assert.equal(retried.ok, true)
  assert.equal(retried.completedFiles, 3)
  assert.equal(retryApi.calls.filter((c) => c.method === 'PUT' && c.path.includes('/contents/')).length, 0, '重试时仓库已非空，不再走引导 PUT')
  assert.equal(retryApi.calls.some((c) => c.path.endsWith('/git/trees') && c.body.base_tree === 'boottree'), true)
})

test('空仓库初始提交响应不确定时不谎报未改动，也不冒充部分完成', async (t) => {
  const dir = await project(t, ['a.txt', 'b.txt'])
  const timeout = { ok: false, code: 0, kind: 'timeout', error: 'timeout' }
  const gh = fakeGitHub({ empty: true, bootstrapPutResult: timeout })
  const result = await pushProject(input(dir), { gh: gh.api })
  assert.equal(result.ok, false)
  assert.equal(result.uncertain, true)
  assert.equal(result.remoteChanged, false, '没有收到确认，不能断言已写入')
  assert.equal(result.completedFiles, 0)
  assert.notEqual(result.partial, true)
  assert.equal(gh.calls.some((c) => c.path.endsWith('/git/trees')), false)
})

test('空仓库引导后取消：保留真实部分进度，取消信息不丢失', async (t) => {
  const dir = await project(t, ['a.txt', 'b.txt', 'c.txt'])
  const controller = new AbortController()
  const gh = fakeGitHub({ empty: true, abortBlob: 'b.txt', controller })
  const result = await pushProject(input(dir), { gh: gh.api, signal: controller.signal })
  assert.equal(result.ok, false)
  assert.equal(result.canceled, true)
  assert.equal(result.partial, true)
  assert.equal(result.remoteChanged, true)
  assert.equal(result.completedFiles, 1)
  assert.match(result.error, /已取消.*初始文件已提交/)
})

test('批次上传中取消：不再启动后续批次，不建 tree/commit，不改动非空分支', async (t) => {
  const dir = await project(t, ['f01.txt', 'f02.txt', 'f03.txt', 'f04.txt', 'f05.txt', 'f06.txt', 'f07.txt', 'f08.txt', 'f09.txt'])
  const controller = new AbortController()
  const gh = fakeGitHub({ abortBlob: 'f01.txt', controller })
  const result = await pushProject(input(dir), { gh: gh.api, signal: controller.signal })
  assert.equal(controller.signal.aborted, true)
  assert.equal(result.ok, false)
  assert.equal(result.canceled, true)
  assert.equal(result.kind, 'canceled')
  assert.equal(result.remoteChanged, false)
  assert.equal(result.completedFiles, 0)
  assert.equal(result.totalFiles, 9)
  assert.notEqual(result.partial, true)
  const blobCalls = gh.calls.filter((c) => c.path.endsWith('/git/blobs')).length
  assert.ok(blobCalls >= 1 && blobCalls <= 8, '只在第一批已启动的请求内取消，不启动第二批（实际发起 ' + blobCalls + ' 个）')
  assert.equal(gh.calls.some((c) => c.path.endsWith('/git/trees') || c.path.endsWith('/git/commits') || c.path.includes('/git/refs/')), false)
})

test('取消发生在移动分支时：临时 commit 不挂分支，回执明确说明待核对', async (t) => {
  const dir = await project(t, ['a.txt', 'b.txt'])
  const gh = fakeGitHub({ refResult: canceledResponse })
  const result = await pushProject(input(dir), { gh: gh.api })
  assert.equal(result.ok, false)
  assert.equal(result.canceled, true)
  assert.equal(result.remoteChanged, false)
  assert.equal(result.completedFiles, 0)
  assert.notEqual(result.partial, true)
  assert.equal(result.commit, 'newcommit')
  assert.match(result.error, /未写入远端分支.*保持推送前状态/)
})

test('GitHub 错误分类：限流不等于 token 失效，权限问题给出明确修复方向', () => {
  const headers = (values) => ({ get: (name) => values[name.toLowerCase()] || null })
  const limited = githubHttpError(403, { message: 'API rate limit exceeded' }, '', headers({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 65) }))
  assert.equal(limited.kind, 'rate_limit')
  assert.ok(limited.retryAfter >= 60)
  assert.match(limited.error, /不是 token 失效/)
  const permission = githubHttpError(403, { message: 'Resource not accessible by personal access token' }, '', headers({}))
  assert.equal(permission.kind, 'permission')
  assert.match(permission.error, /Contents: Read and write/)
  const expired = githubHttpError(401, { message: 'Bad credentials' }, '', headers({}))
  assert.equal(expired.kind, 'auth')
  const conflict = githubHttpError(422, { message: 'Update is not a fast forward' }, '', headers({}))
  assert.equal(conflict.kind, 'branch_conflict')
  assert.match(conflict.error, /没有修改远端分支/)
})

test('同源检查：缺失/opaque/跨域 Origin 均不能通过写接口', () => {
  assert.equal(isSameOrigin({ headers: { host: 'localhost:3000' } }), false)
  assert.equal(isSameOrigin({ headers: { host: 'localhost:3000', origin: 'null' } }), false)
  assert.equal(isSameOrigin({ headers: { host: 'localhost:3000', origin: 'https://evil.example' } }), false)
  assert.equal(isSameOrigin({ headers: { host: 'localhost:3000', origin: 'file://localhost:3000' } }), false)
  assert.equal(isSameOrigin({ headers: { host: 'localhost:3000', origin: 'http://localhost:3000' } }), true)
})
