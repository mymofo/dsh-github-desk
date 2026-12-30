/**
 * Assemble runtime entry files from responsibility-scoped source modules.
 * DSH loads index.js / client.js as single files, so the source modules in
 * src/host and src/client share one closure per side and are concatenated in
 * lexical order. Source order matters: earlier modules declare shared helpers
 * and constants used by later ones.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const checkOnly = process.argv.includes('--check')

async function bundle(sourceDir, outputName) {
  const dir = join(root, sourceDir)
  const names = (await readdir(dir)).filter((name) => name.endsWith('.js')).sort()
  if (names.length === 0) throw new Error('No source modules found in ' + sourceDir)
  const banner = '/* 自动生成文件：由 scripts/build.mjs 从 ' + sourceDir + ' 拼装；请修改源模块后运行 npm run build。 */\n'
  const code = banner + (await Promise.all(names.map((name) => readFile(join(dir, name), 'utf8')))).join('')
  const target = join(root, outputName)
  if (checkOnly) {
    const current = await readFile(target, 'utf8').catch(() => '')
    if (current !== code) throw new Error(outputName + ' 与 ' + sourceDir + ' 不一致，请运行 npm run build')
    return
  }
  await writeFile(target, code)
  console.log('built ' + outputName + ' from ' + names.length + ' modules in ' + sourceDir)
}

await bundle('src/host', 'index.js')
await bundle('src/client', 'client.js')
console.log(checkOnly ? 'bundle check ok' : 'build ok')