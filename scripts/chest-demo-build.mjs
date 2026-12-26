// Показ открытия сундука: весь лаунчер в демо-режиме и страница со всеми случаями (src/components/chest/fx/demo.html).
// NODE_ENV=development node scripts/chest-demo-build.mjs <папка>
import { build, mergeConfig, loadConfigFromFile } from 'vite'
import { resolve } from 'node:path'

const out = process.argv[2]
if (!out) throw new Error('usage: chest-demo-build.mjs <out dir>')
const env = { command: 'build', mode: 'development' }
const { config } = await loadConfigFromFile(env)
await build(
  mergeConfig(config, {
    configFile: false,
    mode: 'development',
    build: { outDir: resolve(out), emptyOutDir: true, rolldownOptions: { input: { index: resolve('index.html'), demo: resolve('src/components/chest/fx/demo.html') } } },
  }),
)
