import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const read = (name) => readFileSync(join(root, name), 'utf8')
const pkg = JSON.parse(read('package.json'))
const version = pkg.version

assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/, 'package.json 的 version 必须是合法的 semver')
assert.ok(pkg.files.includes('secret-store.js'), 'package.json 的 files 必须包含 secret-store.js')
assert.ok(pkg.scripts?.test, 'package.json 缺少 npm test 入口')
assert.ok(pkg.scripts?.['release:check'], 'package.json 缺少 release:check 入口')
assert.equal(pkg.engines.node, '>=20', 'Node.js 下限应保持 >=20')
assert.equal(pkg.engines.dsh, '>=0.3.0-rc.4 <0.5.0-0', 'DSH 引擎范围应覆盖 0.4.x 且不进入 0.5.x')

const readme = read('README.md')
const changelog = read('CHANGELOG.md')
assert.ok(readme.includes(version), `README.md 应写明当前版本 ${version}`)
assert.ok(readme.includes(pkg.engines.dsh), 'README.md 应与 package.json 的 engines.dsh 一致')
assert.match(changelog, new RegExp(`^## .*${version.replaceAll('.', '\\.')}`, 'm'), `CHANGELOG.md 缺少 ${version} 的版本小节`)

const args = ['pack', '--dry-run', '--json', '--ignore-scripts']
const npmCli = process.env.npm_execpath
const raw = npmCli && /\.[cm]?js$/.test(npmCli)
  ? execFileSync(process.execPath, [npmCli, ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  : process.platform === 'win32'
    ? execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm ' + args.join(' ')], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    : execFileSync('npm', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const packed = JSON.parse(raw)[0]
const files = new Set(packed.files.map((file) => file.path.replaceAll('\\', '/')))
for (const required of ['package.json', 'index.js', 'client.js', 'secret-store.js', 'cordis.patch.yml', 'README.md', 'CHANGELOG.md', 'screenshots.json', 'assets/icon.webp']) {
  assert.ok(files.has(required), `npm 包应包含运行时文件 ${required}`)
}
for (const file of files) {
  assert.ok(!file.startsWith('test-') && !file.startsWith('docs/') && !file.startsWith('.git'), `npm 包不应包含开发/测试文件：${file}`)
}
console.log(`PASS  release metadata ${version}; npm pack ${files.size} files include runtime and exclude tests/docs`)
