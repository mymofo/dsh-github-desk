// Offline host tests: use a throwaway DSH_HOME, never read or touch the real token or network.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'

const temp = await mkdtemp(join(tmpdir(), 'github-desk-offline-'))
const previousHome = process.env.DSH_HOME
process.env.DSH_HOME = temp

try {
  const moduleUrl = pathToFileURL(join(process.cwd(), 'index.js')).href + '?offline=' + Date.now()
  const mod = await import(moduleUrl)
  const {
    collectFiles, guardedHandle, mergeValidatedProfile, saveConfig, readConfig, inspectProject, lookupMarketStatus,
    isValidRepoPart, isValidBranchName, makeLazyModuleLoader, isSameOrigin, githubHttpError,
  } = mod.__testing
  const configPath = join(temp, 'github-desk.json')

  // 1. Relative paths must stay POSIX-style with no leading separator even if root has a trailing slash.
  const project = join(temp, 'project')
  await mkdir(join(project, 'src', 'nested'), { recursive: true })
  await mkdir(join(project, 'node_modules'), { recursive: true })
  await mkdir(join(project, '.git'), { recursive: true })
  await writeFile(join(project, 'src', 'a.txt'), 'a')
  await writeFile(join(project, 'src', 'nested', 'b.txt'), 'bb')
  await writeFile(join(project, 'node_modules', 'skip.js'), 'x')
  await writeFile(join(project, '.git', 'skip.txt'), 'x')
  const collected = await collectFiles(project + sep, 20)
  assert.equal(collected.root, resolve(project))
  assert.deepEqual(collected.files.map((row) => row.path).sort(), ['src/a.txt', 'src/nested/b.txt'])
  assert.equal(collected.files.some((row) => row.path.startsWith('/') || row.path.startsWith('\\')), false)
  console.log('PASS  collectFiles keeps trailing-slash roots and nested relative paths clean')

  // 1b. Publish assistant preflight is read-only and classifies DSH plugins / npm packages / plain repos.
  const pluginDir = join(temp, 'plugin-fixture')
  const npmDir = join(temp, 'npm-fixture')
  const repoDir = join(temp, 'repo-fixture')
  const brokenDir = join(temp, 'broken-fixture')
  await mkdir(pluginDir, { recursive: true })
  await mkdir(npmDir, { recursive: true })
  await mkdir(repoDir, { recursive: true })
  await mkdir(brokenDir, { recursive: true })
  await writeFile(join(pluginDir, 'package.json'), JSON.stringify({
    name: 'fixture-dsh-plugin', version: '1.2.3', dsh: { client: { platform: 'web' } },
  }))
  await writeFile(join(npmDir, 'package.json'), JSON.stringify({
    name: '@scope/fixture-kit', version: '4.5.6', keywords: ['markdown'],
  }))
  await writeFile(join(repoDir, 'index.txt'), 'plain repository')
  await writeFile(join(brokenDir, 'package.json'), '{broken json')
  assert.deepEqual(await inspectProject(pluginDir), { ok: true, project: { kind: 'dsh-plugin', name: 'fixture-dsh-plugin', version: '1.2.3', exists: true } })
  assert.deepEqual(await inspectProject(npmDir), { ok: true, project: { kind: 'npm-package', name: '@scope/fixture-kit', version: '4.5.6', exists: true } })
  assert.deepEqual(await inspectProject(repoDir), { ok: true, project: { kind: 'repo', name: '', version: '', exists: true } })
  assert.deepEqual(await inspectProject(brokenDir), { ok: true, project: { kind: 'repo', name: '', version: '', exists: true } })
  assert.deepEqual(await inspectProject(join(temp, 'missing-fixture')), { ok: true, project: { kind: 'repo', name: '', version: '', exists: false } })
  assert.equal((await inspectProject('relative/project')).ok, false)
  assert.equal((await inspectProject('')).ok, false)
  assert.equal((await inspectProject(null)).ok, false)
  assert.deepEqual(await readdir(pluginDir), ['package.json'], 'inspect never writes package scripts or extra files')
  assert.equal(await readFile(join(pluginDir, 'package.json'), 'utf8'), JSON.stringify({
    name: 'fixture-dsh-plugin', version: '1.2.3', dsh: { client: { platform: 'web' } },
  }), 'inspect does not rewrite package.json')
  const hugeDir = join(temp, 'huge-package-fixture')
  await mkdir(hugeDir, { recursive: true })
  await writeFile(join(hugeDir, 'package.json'), JSON.stringify({
    name: 'huge-fixture', version: '1.0.0', dsh: { client: {} }, description: 'x'.repeat(2 * 1024 * 1024 + 100),
  }))
  assert.deepEqual(await inspectProject(hugeDir), { ok: true, project: { kind: 'repo', name: '', version: '', exists: true } },
    'oversized package.json is skipped without affecting classification of the directory')
  console.log('PASS  inspectProject classifies projects read-only without running package scripts')

  // 2. Parallel config writes are serialized and atomic: final file is valid JSON, no .tmp leftovers.
  const versions = Array.from({ length: 12 }, (_, index) => ({
    token: 'tok-' + index,
    login: 'user-' + index,
    avatar: 'https://avatars.example/' + index,
    avatarData: 'data:image/png;base64,AA' + index,
  }))
  await Promise.all(versions.map((row) => saveConfig(row)))
  const finalConfig = await readConfig()
  assert.ok(versions.some((row) => row.token === finalConfig.token))
  assert.deepEqual(JSON.parse(await readFile(configPath, 'utf8')), finalConfig)
  assert.deepEqual((await readdir(temp)).filter((name) => name.endsWith('.tmp')), [])
  console.log('PASS  parallel config saves stay atomic with no temp-file leftovers')

  // 3. A validated old token finishing late must not overwrite a newer token or clear.
  await saveConfig({ token: 'tok-A', login: 'old-A', avatar: 'https://a.example/1', avatarData: 'data:image/png;base64,AA==' })
  const merged = await mergeValidatedProfile('tok-A', { login: 'new-A', avatar: 'https://a.example/2', avatarData: 'data:image/png;base64,BB==' })
  assert.equal(merged.stale, false)
  assert.equal(merged.config.token, 'tok-A')
  assert.equal((await readConfig()).login, 'new-A')
  await saveConfig({ token: 'tok-B', login: 'user-B', avatar: 'https://b.example/1', avatarData: '' })
  const staleAfterReplace = await mergeValidatedProfile('tok-A', { login: 'late-A', avatar: 'https://a.example/3', avatarData: '' })
  assert.equal(staleAfterReplace.stale, true)
  assert.equal(staleAfterReplace.current.token, 'tok-B')
  assert.deepEqual(await readConfig(), { token: 'tok-B', login: 'user-B', avatar: 'https://b.example/1', avatarData: '' })
  await saveConfig({ token: '', login: '', avatar: '', avatarData: '' })
  const staleAfterClear = await mergeValidatedProfile('tok-B', { login: 'late-B', avatar: '', avatarData: '' })
  assert.equal(staleAfterClear.stale, true)
  assert.equal((await readConfig()).token, '')
  console.log('PASS  stale profile validation cannot resurrect or replace a newer token')

  // 4. Unexpected handler errors return a generic 500 instead of leaking details or killing the request.
  const logged = []
  const originalError = console.error
  console.error = (...args) => { logged.push(args.join(' ')) }
  const res = {
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    status: 0,
    body: '',
    writeHead(status) { this.status = status; this.headersSent = true },
    end(chunk) { if (chunk) this.body += String(chunk); this.writableEnded = true },
  }
  try {
    // Deliberately omit req.on: readJson() throws a TypeError after routing has accepted the request.
    await guardedHandle({ url: '/github-desk/push', method: 'POST', headers: { origin: 'http://localhost', host: 'localhost' } }, res)
  } finally {
    console.error = originalError
  }
  assert.equal(res.status, 500)
  assert.equal(res.writableEnded, true)
  assert.deepEqual(JSON.parse(res.body), { ok: false, error: 'GitHub 工作台内部错误，请查看 DSH 日志' })
  assert.ok(logged.some((line) => line.includes('[github-desk] 请求处理失败')))
  console.log('PASS  unexpected handler errors are caught and logged')

  // 5. GET /github-desk/inspect is wired to the read-only classifier; other methods are rejected.
  const makeRes = () => ({
    headersSent: false, writableEnded: false, status: 0, body: '',
    writeHead(status) { this.status = status; this.headersSent = true },
    end(chunk) { if (chunk) this.body += String(chunk); this.writableEnded = true },
  })
  const loggedBeforeRoute = logged.length
  const inspectRes = makeRes()
  await guardedHandle({ url: '/github-desk/inspect?dir=' + encodeURIComponent(pluginDir), method: 'GET', headers: {} }, inspectRes)
  assert.equal(inspectRes.status, 200)
  assert.deepEqual(JSON.parse(inspectRes.body), {
    ok: true, project: { kind: 'dsh-plugin', name: 'fixture-dsh-plugin', version: '1.2.3', exists: true },
  })
  // A bad path is an expected validation error, not a logged 500.
  const badInspect = makeRes()
  await guardedHandle({ url: '/github-desk/inspect?dir=' + encodeURIComponent('relative/path'), method: 'GET', headers: {} }, badInspect)
  assert.equal(badInspect.status, 400)
  assert.equal(JSON.parse(badInspect.body).ok, false)
  const wrongMethod = makeRes()
  await guardedHandle({ url: '/github-desk/inspect?dir=' + encodeURIComponent(pluginDir), method: 'POST', headers: { origin: 'http://localhost', host: 'localhost' } }, wrongMethod)
  assert.equal(wrongMethod.status, 405)
  assert.equal(logged.length, loggedBeforeRoute, 'validation errors do not log stack leaks')

  // 5b. Repo segments and branch names are validated before any path is built from user input.
  assert.equal(isValidRepoPart('mymofo'), true)
  assert.equal(isValidRepoPart('dsh-github-desk'), true)
  assert.equal(isValidRepoPart('.github'), true)
  for (const bad of ['', '.', '..', '../x', 'a/b', 'a?b', 'a#b', 'a\\b', 'a b', '%2e%2e', null, 'x'.repeat(101)]) {
    assert.equal(isValidRepoPart(bad), false, 'bad repo segment: ' + JSON.stringify(bad))
  }
  for (const good of ['main', 'feature/login', 'release/v1.2.3', 'fix_123', 'user@example.com']) {
    assert.equal(isValidBranchName(good), true, 'valid branch: ' + good)
  }
  for (const bad of ['', '..', 'a..b', '../main', 'feature//x', '/main', 'main/', 'main\n', 'main x', 'a~1', 'a^', 'a:b', 'a?b', 'a*b', 'a[0]', 'a\\b', 'refs@{0}', '@', '-leading', '.hidden', 'feature/.hidden', 'release/.lock', 'branch.', 'branch.lock', 'x'.repeat(256), null]) {
    assert.equal(isValidBranchName(bad), false, 'bad branch: ' + JSON.stringify(bad))
  }
  const badBranches = makeRes()
  await guardedHandle({ url: '/github-desk/branches?owner=..&repo=dsh-github-desk', method: 'GET', headers: {} }, badBranches)
  assert.equal(badBranches.status, 400)
  assert.match(JSON.parse(badBranches.body).error, /不合法/)
  const badCommits = makeRes()
  await guardedHandle({ url: '/github-desk/commits?owner=mymofo&repo=dsh-github-desk&branch=..%2Fmain', method: 'GET', headers: {} }, badCommits)
  assert.equal(badCommits.status, 400)
  assert.match(JSON.parse(badCommits.body).error, /分支名不合法/)
  const badPushReq = Readable.from([Buffer.from(JSON.stringify({ owner: 'mymofo', repo: 'dsh-github-desk', branch: '../escape', dir: project, message: 'x' }))])
  badPushReq.url = '/github-desk/push'
  badPushReq.method = 'POST'
  badPushReq.headers = { origin: 'http://localhost', host: 'localhost' }
  const badPush = makeRes()
  await guardedHandle(badPushReq, badPush)
  assert.equal(badPush.status, 400)
  assert.match(JSON.parse(badPush.body).error, /分支名不合法/)
  assert.equal(logged.length, loggedBeforeRoute, 'invalid repo/branch input is rejected before any network work')
  console.log('PASS  repo segments and branch names are validated before building API paths')

  // 5c. Only module discovery is cached; every lookup must invoke dshmarket's loader again so rechecks are fresh.
  let moduleLoads = 0
  let registryLoads = 0
  const freshLoader = makeLazyModuleLoader(async () => {
    moduleLoads++
    return async () => { registryLoads++; return { plugins: [{ npm: 'fixture-dsh-plugin' }] } }
  })
  const freshResults = await Promise.all([freshLoader(), freshLoader(), freshLoader()])
  assert.ok(freshResults.every((registry) => registry.plugins.length === 1))
  assert.equal(moduleLoads, 1, 'module discovery is single-flight')
  assert.equal(registryLoads, 3, 'each lookup invokes the actual registry loader')
  await freshLoader()
  assert.equal(moduleLoads, 1)
  assert.equal(registryLoads, 4, 'later rechecks still call the registry loader')
  let flakyLoads = 0
  const flakyLoader = makeLazyModuleLoader(async () => {
    flakyLoads++
    if (flakyLoads === 1) throw new Error('market not ready')
    return async () => ({ plugins: [] })
  })
  await assert.rejects(flakyLoader(), /market not ready/)
  assert.deepEqual(await flakyLoader(), { plugins: [] })
  assert.equal(flakyLoads, 2, 'failed module discovery is retried on the next lookup')
  const invalidLoader = makeLazyModuleLoader(async () => 42)
  await assert.rejects(invalidLoader(), /不支持目录查询/)
  console.log('PASS  market loader caches module discovery only and re-queries on every recheck')
  console.log('PASS  inspect route returns metadata with GET and rejects invalid paths / methods cleanly')

  // 6. Marketplace status lookup is read-only and never mistakes an unknown/unavailable catalog for "not listed".
  const catalog = {
    plugins: [
      { name: 'Fixture DSH Plugin', npm: 'fixture-dsh-plugin', version: '1.2.3', url: 'https://example.test/plugins/fixture' },
      { name: 'Renamed Widget', npm: 'renamed-widget', previousNpm: ['old-widget'], version: '2.0.0' },
      { name: 'No npm here', npm: null, version: '0.1.0' },
    ],
  }
  let loads = 0
  const loadFixture = async () => { loads++; return catalog }
  const listedPlugin = await lookupMarketStatus('FixTure-Dsh-Plugin', { loadRegistry: loadFixture })
  assert.equal(listedPlugin.ok, true)
  assert.equal(listedPlugin.state, 'listed')
  assert.equal(listedPlugin.name, 'FixTure-Dsh-Plugin')
  assert.deepEqual(listedPlugin.plugin, { name: 'Fixture DSH Plugin', npm: 'fixture-dsh-plugin', version: '1.2.3', url: 'https://example.test/plugins/fixture' })
  assert.equal((await lookupMarketStatus('renamed-widget', { loadRegistry: loadFixture })).state, 'listed')
  assert.equal((await lookupMarketStatus('old-widget', { loadRegistry: loadFixture })).state, 'listed', 'renamed plugins are still recognised by previous npm name')
  const absent = await lookupMarketStatus('definitely-new-plugin', { loadRegistry: loadFixture })
  assert.equal(absent.ok, true)
  assert.equal(absent.state, 'absent')
  assert.equal(Object.hasOwn(absent, 'plugin'), false)
  assert.equal(loads, 4, 'every explicit lookup uses the supplied registry loader')

  const brokenRegistry = await lookupMarketStatus('fixture-dsh-plugin', { loadRegistry: async () => ({ unexpected: true }) })
  assert.equal(brokenRegistry.ok, true)
  assert.equal(brokenRegistry.state, 'unknown')
  assert.match(brokenRegistry.message, /结构无法识别/)
  const failedRegistry = await lookupMarketStatus('fixture-dsh-plugin', { loadRegistry: async () => { throw new Error('offline') } })
  assert.equal(failedRegistry.ok, true)
  assert.equal(failedRegistry.state, 'unknown')
  assert.match(failedRegistry.message, /offline/)
  const timedOut = await lookupMarketStatus('fixture-dsh-plugin', { loadRegistry: () => new Promise(() => {}), timeoutMs: 15 })
  assert.equal(timedOut.state, 'unknown')
  assert.match(timedOut.message, /超时/)
  assert.equal((await lookupMarketStatus(null, { loadRegistry: loadFixture })).ok, false)
  assert.equal((await lookupMarketStatus('bad name with spaces', { loadRegistry: loadFixture })).ok, false)
  assert.equal((await lookupMarketStatus('x'.repeat(215), { loadRegistry: loadFixture })).ok, false)
  assert.equal(loads, 4, 'invalid queries and failures never yield a false absent')
  console.log('PASS  market lookup distinguishes listed / absent / unknown and fails closed')

  // 7. The market-status HTTP endpoint is read-only and validates its query.
  const badMarket = makeRes()
  await guardedHandle({ url: '/github-desk/market-status?name=bad%20name', method: 'GET', headers: {} }, badMarket)
  assert.equal(badMarket.status, 400)
  assert.equal(JSON.parse(badMarket.body).ok, false)
  const wrongMarketMethod = makeRes()
  await guardedHandle({ url: '/github-desk/market-status?name=fixture-dsh-plugin', method: 'POST', headers: { origin: 'http://localhost', host: 'localhost' } }, wrongMarketMethod)
  assert.equal(wrongMarketMethod.status, 405)
  assert.equal(logged.length, loggedBeforeRoute, 'market lookup validation never logs stack leaks')
  console.log('PASS  market-status route validates input and only accepts read methods')

  // 8. The route is registered through DSH's admission contract: owner authentication is
  // explicit on the whole prefix, never omitted or replaced with an anonymous policy.
  let registeredRoute = null
  let registeredDisposeCalls = 0
  let effectCount = 0
  let routeCleanup = null
  const host = {
    webServer: {
      register(route) {
        registeredRoute = route
        return () => { registeredDisposeCalls++ }
      },
    },
    effect(setup, label) {
      effectCount++
      assert.equal(label, 'github-desk: routes')
      routeCleanup = setup()
    },
  }
  mod.apply(host)
  assert.equal(effectCount, 1)
  assert.equal(registeredRoute.kind, 'prefix')
  assert.equal(registeredRoute.path, '/github-desk')
  assert.equal(registeredRoute.handler, guardedHandle)
  assert.equal(registeredRoute.auth, 'required', 'all routes require an admitted live Peer')
  assert.equal(typeof routeCleanup, 'function')
  routeCleanup()
  assert.equal(registeredDisposeCalls, 1, 'the host registration disposer is released exactly once')
  console.log('PASS  routes explicitly require DSH admission and release their registration on unload')

  // 9. Write routes require an explicit matching browser Origin, not merely an authenticated Peer.
  assert.equal(isSameOrigin({ headers: { origin: 'http://127.0.0.1:51292', host: '127.0.0.1:51292' } }), true)
  assert.equal(isSameOrigin({ headers: { origin: 'https://harness.example', host: 'harness.example' } }), true)
  for (const headers of [
    {}, { host: 'localhost:1' }, { origin: 'http://localhost:1' }, { origin: 'null', host: 'localhost:1' },
    { origin: 'http://evil.example', host: 'localhost:1' }, { origin: 'http://localhost:2', host: 'localhost:1' },
    { origin: 'file://localhost:1', host: 'localhost:1' }, { origin: 'http://localhost:1/path', host: 'localhost:1' },
  ]) assert.equal(isSameOrigin({ headers }), false, 'untrusted write origin: ' + JSON.stringify(headers))
  const noOriginToken = makeRes()
  await guardedHandle({ url: '/github-desk/token/clear', method: 'POST', headers: { host: 'localhost:51292' } }, noOriginToken)
  assert.equal(noOriginToken.status, 403)
  assert.deepEqual(JSON.parse(noOriginToken.body), { ok: false, error: 'cross-origin request rejected' })
  console.log('PASS  write routes reject missing, opaque and cross-origin Origin headers')

  // 10. GitHub rate limits remain distinguishable from an invalid token and carry Retry-After when supplied.
  const limited = githubHttpError(429, {}, '', new Headers({ 'retry-after': '45' }))
  assert.equal(limited.kind, 'rate_limit')
  assert.equal(limited.retryAfter, 45)
  assert.match(limited.error, /不是 token 失效/)
  assert.match(limited.error, /45 秒/)
  assert.equal(githubHttpError(401, {}, '', {}).kind, 'auth')
  console.log('PASS  GitHub rate-limit responses stay distinct from invalid-token errors')
} finally {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  await rm(temp, { recursive: true, force: true })
}
