// Offline secret-store tests: fake runner only; real DPAPI is opt-in via DSH_GITHUB_DESK_TEST_DPAPI=1.
import assert from 'node:assert/strict'
import { createSecretStore, DPAPI_SCHEME } from './secret-store.js'

function fakeRunner() {
  const calls = []
  return {
    calls,
    async run(mode, input) {
      calls.push({ mode, input })
      if (mode === 'seal') return Buffer.from('FAKE-SEALED\0' + input, 'utf8').toString('base64')
      if (mode === 'unseal') return Buffer.from(input, 'base64').toString('utf8').replace(/^FAKE-SEALED\0/, '')
      throw new Error('bad mode')
    },
  }
}

{
  const fake = fakeRunner()
  const store = createSecretStore({ platform: 'win32', run: fake.run })
  assert.equal(store.available(), true)
  const secret = 'ghp_ExampleSecret0123456789'
  const sealed = await store.seal(secret)
  assert.equal(sealed.scheme, DPAPI_SCHEME)
  assert.equal(sealed.data.includes(secret), false)
  assert.equal(Buffer.from(sealed.data, 'base64').toString('utf8').includes(secret), true, 'fixture really embeds plaintext; wrapper is opaque')
  assert.equal(await store.unseal(sealed), secret)
  console.log('PASS  secret store seal/unseal round trip hides token in stored record')
}

{
  let calls = 0
  const store = createSecretStore({
    platform: 'win32',
    run: async (mode, input) => {
      calls++
      if (calls === 1) throw new Error('ghp_ShouldNotLeak in runner stderr')
      return Buffer.from('FAKE-SEALED\0' + input, 'utf8').toString('base64')
    },
  })
  assert.equal(store.available(), true)
  await assert.rejects(() => store.seal('ghp_ShouldNotLeak'), (error) => {
    assert.equal(error.message.includes('ghp_'), false)
    assert.equal(String(error).includes('ghp_'), false)
    return true
  })
  assert.equal(store.available(), true, 'a transient failure must not permanently disable encryption')
  assert.match(store.describe(), /暂时不可用/)
  const recovered = await store.seal('ghp_ShouldNotLeak')
  assert.equal(recovered.scheme, DPAPI_SCHEME)
  assert.equal(calls, 2, 'the next seal retries the runner')
  console.log('PASS  secret store runner failure is safe and retries without a permanent latch')
}

{
  let unsealCalls = 0
  const store = createSecretStore({
    platform: 'win32',
    run: async (mode, input) => {
      if (mode === 'seal') return Buffer.from('FAKE-SEALED\0' + input, 'utf8').toString('base64')
      unsealCalls++
      if (unsealCalls === 1) throw new Error('temporary DPAPI timeout')
      return 'ghp_Recovered'
    },
  })
  const record = { scheme: DPAPI_SCHEME, data: Buffer.from('0123456789abcdef-record').toString('base64') }
  await assert.rejects(() => store.unseal(record), /cannot decrypt/)
  assert.equal(store.available(), true)
  assert.match(store.describe(), /暂时无法解锁/)
  assert.equal(await store.unseal(record), 'ghp_Recovered')
  assert.equal(unsealCalls, 2, 'the next read retries unseal')
  await assert.rejects(() => store.unseal({ scheme: DPAPI_SCHEME, data: '' }), /cannot decrypt/)
  assert.equal(store.available(), true)
  console.log('PASS  unseal transient failure retries and invalid records stay rejected')
}

{
  let runnerCalls = 0
  const store = createSecretStore({
    platform: 'win32',
    run: async () => {
      runnerCalls++
      const error = new Error('corrupt DPAPI blob')
      error.code = 'SECURE_STORAGE_INVALID_RECORD'
      throw error
    },
  })
  const shape = { scheme: DPAPI_SCHEME, data: Buffer.from('0123456789abcdef-corrupt').toString('base64') }
  await assert.rejects(() => store.unseal(shape), (error) => error.code === 'SECURE_STORAGE_INVALID_RECORD')
  assert.equal(runnerCalls, 1, 'an invalid record is classified separately from a transient helper failure')
  assert.equal(store.available(), true)
  assert.match(store.describe(), /将用当前 Windows 用户的系统加密/, 'record corruption must not be described as a temporary outage')
  const callsBeforeShapeChecks = runnerCalls
  for (const bad of [
    null, [], { scheme: DPAPI_SCHEME, data: '' }, { scheme: DPAPI_SCHEME, data: 'not-base64' },
    { scheme: DPAPI_SCHEME, data: Buffer.from('short').toString('base64') }, { scheme: 'other', data: shape.data },
  ]) {
    await assert.rejects(() => store.unseal(bad), (error) => error.code === 'SECURE_STORAGE_INVALID_RECORD')
  }
  assert.equal(runnerCalls, callsBeforeShapeChecks, 'malformed records never launch the credential helper')
  console.log('PASS  invalid DPAPI records are classified as non-transient and malformed inputs never invoke the helper')
}

{
  const store = createSecretStore({ platform: 'linux' })
  assert.equal(store.available(), false)
  await assert.rejects(() => store.seal('tok'), /unavailable/)
  assert.match(store.describe(), /不支持 Windows 系统加密/)
  console.log('PASS  non-Windows falls back without pretending to encrypt')
}

{
  let calls = 0
  const store = createSecretStore({
    platform: 'win32',
    run: async (mode, input) => {
      calls++
      if (calls === 1) return 'not-base64!!!'
      return Buffer.from('FAKE-SEALED\0' + input, 'utf8').toString('base64')
    },
  })
  await assert.rejects(() => store.seal('tok'), /invalid/)
  assert.equal(store.available(), true)
  assert.equal((await store.seal('tok')).scheme, DPAPI_SCHEME)
  assert.equal(calls, 2)
  console.log('PASS  malformed protector output is rejected and the next call retries')
}

{
  const { buildPowerShellLaunch } = await import('./secret-store.js').then((m) => m.__testing || {})
  assert.equal(typeof buildPowerShellLaunch, 'function', 'secret-store exposes a pure launcher builder for tests')
  const launch = buildPowerShellLaunch({
    SystemRoot: 'D:\\Windows',
    PATH: 'C:\\Users\\attacker\\bin',
    USERPROFILE: 'C:\\Users\\fixture',
    SECRET_TOKEN: 'must-not-leak',
  })
  assert.equal(launch.command.toLowerCase(), 'd:\\windows\\system32\\windowspowershell\\v1.0\\powershell.exe'.toLowerCase())
  assert.equal(launch.env.PATH, undefined, 'do not pass arbitrary PATH to the credential helper')
  assert.equal(launch.env.SECRET_TOKEN, undefined, 'do not inherit unrelated environment variables')
  assert.equal(launch.env.SystemRoot, 'D:\\Windows')
  assert.equal(launch.env.USERPROFILE, 'C:\\Users\\fixture')
  console.log('PASS  PowerShell helper uses the system absolute path and a minimal environment')
}

if (process.env.DSH_GITHUB_DESK_TEST_DPAPI === '1') {
  const store = createSecretStore({ platform: 'win32' })
  const secret = 'fixture-' + Math.random().toString(36).slice(2) + '-' + Date.now()
  const sealed = await store.seal(secret)
  assert.ok(sealed.data.length > 20)
  assert.equal(sealed.data.includes(secret), false)
  assert.equal(await store.unseal(sealed), secret)
  const damaged = { scheme: sealed.scheme, data: Buffer.alloc(64, 0x41).toString('base64') }
  await assert.rejects(
    () => store.unseal(damaged),
    (error) => error.code === 'SECURE_STORAGE_INVALID_RECORD',
    'real DPAPI must report a corrupt record separately from helper startup/timeout failures',
  )
  console.log('PASS  real Windows DPAPI round trip (opt-in integration check)')
} else {
  console.log('SKIP  real Windows DPAPI round trip (set DSH_GITHUB_DESK_TEST_DPAPI=1 to opt in)')
}
