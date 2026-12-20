/**
 * 本机凭据保护：Windows 上优先用当前用户的 DPAPI，把 GitHub token 加密后写入配置。
 * 不引入依赖；所有秘密只经 stdin/stdout 传递，绝不出现在命令行、环境变量或异常文本里。
 */
import { spawn } from 'node:child_process'
import { win32 } from 'node:path'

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
  // 86 专指记录本身无效（格式错误、密文损坏或不属于当前用户），与 PowerShell 启动/超时等暂时不可用分开。
  'try { $b64 = [Console]::In.ReadToEnd().Trim(); $raw = [Convert]::FromBase64String($b64); $out = [System.Security.Cryptography.ProtectedData]::Unprotect($raw, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($out)) } catch [System.Security.Cryptography.CryptographicException] { exit 86 } catch [System.FormatException] { exit 86 }',
].join('; ')

const POWERSHELL_ENV_KEYS = [
  'windir', 'SystemDrive', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA',
  'TEMP', 'TMP', 'COMSPEC', 'PATHEXT',
]

/**
 * 固定到系统目录里的 Windows PowerShell，只传它运行所需的环境变量。
 * 不沿用 PATH 或当前目录，避免同名程序被优先执行；也绝不把 token 放进环境变量。
 */
export function buildPowerShellLaunch(env = process.env) {
  const systemRoot = typeof env.SystemRoot === 'string' && /^[A-Za-z]:[\\/]/.test(env.SystemRoot)
    ? env.SystemRoot
    : 'C:\\Windows'
  const cleanEnv = { SystemRoot: systemRoot, windir: systemRoot }
  for (const key of POWERSHELL_ENV_KEYS) {
    if (typeof env[key] === 'string' && env[key] !== '' && cleanEnv[key] === undefined) cleanEnv[key] = env[key]
  }
  if (!cleanEnv.COMSPEC) cleanEnv.COMSPEC = win32.join(systemRoot, 'System32', 'cmd.exe')
  return {
    command: win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    cwd: win32.join(systemRoot, 'System32'),
    env: cleanEnv,
  }
}

/** 只返回结果字符串；出错时不把 stdin 或子进程原始错误拼进异常。 */
function defaultRunner(mode, input, timeoutMs) {
  return new Promise((resolve, reject) => {
    const script = mode === 'seal' ? SEAL_SCRIPT : UNSEAL_SCRIPT
    const launch = buildPowerShellLaunch()
    let child
    try {
      child = spawn(launch.command, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
        stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, cwd: launch.cwd, env: launch.env,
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
      if (code === 86) {
        const invalid = new Error('stored credential is invalid')
        invalid.code = 'SECURE_STORAGE_INVALID_RECORD'
        finish(reject, invalid)
        return
      }
      if (code !== 0) { finish(reject, new Error('security component failed')); return }
      finish(resolve, stdout)
    })
    child.stdin.on('error', () => {})
    child.stdin.end(String(input), 'utf8')
  })
}

export function createSecretStore({ platform = process.platform, run = defaultRunner, timeoutMs = 15000 } = {}) {
  const supported = platform === 'win32'
  let lastFailure = null

  const failure = (code, message) => {
    const error = new Error(message)
    error.code = code
    return error
  }

  async function seal(plainText) {
    if (!supported || typeof plainText !== 'string' || plainText === '') {
      throw failure('SECURE_STORAGE_UNSUPPORTED', 'secure storage unavailable')
    }
    let data
    try {
      data = String(await run('seal', plainText, timeoutMs)).trim()
    } catch (error) {
      lastFailure = 'seal'
      throw failure('SECURE_STORAGE_UNAVAILABLE', 'secure storage unavailable')
    }
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length < 16) {
      lastFailure = 'seal'
      throw failure('SECURE_STORAGE_INVALID_OUTPUT', 'secure storage returned invalid data')
    }
    lastFailure = null
    return { scheme: DPAPI_SCHEME, data }
  }

  async function unseal(record) {
    if (!supported) throw failure('SECURE_STORAGE_UNSUPPORTED', 'secure storage unavailable')
    if (!record || typeof record !== 'object' || Array.isArray(record) || record.scheme !== DPAPI_SCHEME ||
      typeof record.data !== 'string' || record.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(record.data) ||
      Buffer.from(record.data, 'base64').length < 16) {
      throw failure('SECURE_STORAGE_INVALID_RECORD', 'cannot decrypt stored credential')
    }
    let plain
    try {
      plain = String(await run('unseal', record.data, timeoutMs))
    } catch (error) {
      if (error && error.code === 'SECURE_STORAGE_INVALID_RECORD') {
        lastFailure = null
        throw failure('SECURE_STORAGE_INVALID_RECORD', 'cannot decrypt stored credential')
      }
      lastFailure = 'unseal'
      throw failure('SECURE_STORAGE_UNAVAILABLE', 'cannot decrypt stored credential')
    }
    if (plain === '') {
      lastFailure = 'unseal'
      throw failure('SECURE_STORAGE_INVALID_OUTPUT', 'cannot decrypt stored credential')
    }
    lastFailure = null
    return plain
  }

  return {
    seal,
    unseal,
    available: () => supported,
    describe: () => {
      if (!supported) return '这台电脑不支持 Windows 系统加密（DPAPI）；登录后凭据只能以仅本机文件权限保存。'
      if (lastFailure === 'seal') return 'Windows 系统加密暂时不可用；本次不会改用明文保存，稍后会自动重试。'
      if (lastFailure === 'unseal') return 'Windows 系统加密暂时无法解锁已保存的登录凭据；稍后会自动重试。'
      return '登录凭据将用当前 Windows 用户的系统加密（DPAPI）保存。'
    },
  }
}

export const __testing = { buildPowerShellLaunch }
