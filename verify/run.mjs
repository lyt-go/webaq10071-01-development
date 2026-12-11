// 用 esbuild 把验证脚本（含 @ 别名）打成 ESM，再分两个子进程阶段执行：
// main 阶段操作后落盘，reopen 阶段在全新模块缓存里重新加载，模拟关闭浏览器再打开。
import { build } from '/workspace/frontend/node_modules/esbuild/lib/main.js'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const outfile = path.join(here, 'harness.bundle.mjs')
const storageFile = path.join(here, 'fake-local-storage.json')

await build({
  entryPoints: [path.join(here, 'harness.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  outfile,
  alias: { '@': '/workspace/frontend/src' },
})

function run(phase) {
  const result = spawnSync(process.execPath, [outfile], {
    env: { ...process.env, PHASE: phase, STORAGE_FILE: storageFile },
    stdio: 'inherit',
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('main')
run('reopen')
console.log('\n两个阶段全部通过')
