/**
 * 本机凭据保护：Windows 上优先用当前用户的 DPAPI，把 GitHub token 加密后写入配置。
 * 不引入依赖；所有秘密只经 stdin/stdout 传递，绝不出现在命令行、环境变量或异常文本里。
 */
import { spawn } from 'node:child_process'

export const DPAPI_SCHEME = 'dpapi-user-v1'

const SEAL_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)",
  'Add-Type -AssemblyName System.Security',
  '$text = [Console]::In.ReadToEnd()',
  '$raw = [System.Text.Encoding]::UTF8.GetBytes($text)',
  '$out = [System.Security.Cryptography.ProtectedData]::Protect($raw, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
  '[Console]::Out.Write([Convert]::ToBase64String($out))',
].join('; ')

const UNSEAL_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)",
  'Add-Type -AssemblyName System.Security',
  '$b64 = [Console]::In.ReadToEnd().Trim()',
  '$raw = [Convert]::FromBase64String($b64)',
  '$out = [System.Security.Cryptography.ProtectedData]::Unprotect($raw, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
  '[Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($out))',
].join('; ')

/** 只返回结果字符串；出错时不把 stdin 或子进程原始错误拼进异常。 */
function defaultRunner(mode, input, timeoutMs) {
  return new Promise((resolve, reject) => {
    const script = mode === 'seal' ? SEAL_SCRIPT : UNSEAL_SCRIPT
    let child
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
        stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
      })
    } catch (error) {
      reject(new Error('security component unavailable'))
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn(value)
    }
    const timer = setTimeout(() => { try { child.kill() } catch (error) {} finish(reject, new Error('security component timed out')) }, timeoutMs)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { if (stdout.length < 4 * 1024 * 1024) stdout += chunk })
    child.stderr.on('data', (chunk) => { if (stderr.length < 4096) stderr += chunk })
    child.on('error', () => finish(reject, new Error('security component unavailable')))
    child.on('close', (code) => {
      if (code !== 0) { finish(reject, new Error('security component failed')); return }
      finish(resolve, stdout)
    })
    child.stdin.on('error', () => {})
    child.stdin.end(String(input), 'utf8')
  })
}

export function createSecretStore({ platform = process.platform, run = defaultRunner, timeoutMs = 15000 } = {}) {
  let usable = platform === 'win32'

  async function seal(plainText) {
    if (!usable || typeof plainText !== 'string' || plainText === '') throw new Error('secure storage unavailable')
    let data
    try {
      data = String(await run('seal', plainText, timeoutMs)).trim()
    } catch (error) {
      usable = false
      throw new Error('secure storage unavailable')
    }
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length < 16) {
      usable = false
      throw new Error('secure storage returned invalid data')
    }
    return { scheme: DPAPI_SCHEME, data }
  }

  async function unseal(record) {
    if (!usable || !record || record.scheme !== DPAPI_SCHEME || typeof record.data !== 'string' || record.data === '') {
      throw new Error('cannot decrypt stored credential')
    }
    let plain
    try {
      plain = String(await run('unseal', record.data, timeoutMs))
    } catch (error) {
      usable = false
      throw new Error('cannot decrypt stored credential')
    }
    if (plain === '') throw new Error('cannot decrypt stored credential')
    return plain
  }

  return {
    seal,
    unseal,
    available: () => usable,
    describe: () => usable
      ? '登录凭据已用当前 Windows 用户的系统加密保存。'
      : '这台电脑暂不支持额外加密，登录仍可用。',
  }
}
