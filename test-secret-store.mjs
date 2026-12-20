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
  const store = createSecretStore({ platform: 'win32', run: async () => { throw new Error('ghp_ShouldNotLeak in runner stderr') } })
  assert.equal(store.available(), true)
  await assert.rejects(() => store.seal('ghp_ShouldNotLeak'), (error) => {
    assert.equal(error.message.includes('ghp_'), false)
    assert.equal(String(error).includes('ghp_'), false)
    return true
  })
  assert.equal(store.available(), false)
  console.log('PASS  secret store runner failure is safe and marks encryption unavailable')
}

{
  const store = createSecretStore({ platform: 'linux' })
  assert.equal(store.available(), false)
  await assert.rejects(() => store.seal('tok'), /unavailable/)
  assert.match(store.describe(), /登录仍可用/)
  console.log('PASS  non-Windows falls back without pretending to encrypt')
}

{
  const store = createSecretStore({ platform: 'win32', run: async () => 'not-base64!!!' })
  await assert.rejects(() => store.seal('tok'), /invalid/)
  assert.equal(store.available(), false)
  console.log('PASS  malformed protector output is rejected')
}

if (process.env.DSH_GITHUB_DESK_TEST_DPAPI === '1') {
  const store = createSecretStore({ platform: 'win32' })
  const secret = 'fixture-' + Math.random().toString(36).slice(2) + '-' + Date.now()
  const sealed = await store.seal(secret)
  assert.ok(sealed.data.length > 20)
  assert.equal(sealed.data.includes(secret), false)
  assert.equal(await store.unseal(sealed), secret)
  console.log('PASS  real Windows DPAPI round trip (opt-in integration check)')
} else {
  console.log('SKIP  real Windows DPAPI round trip (set DSH_GITHUB_DESK_TEST_DPAPI=1 to opt in)')
}
