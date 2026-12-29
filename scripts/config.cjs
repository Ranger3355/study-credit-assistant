const fs = require('node:fs')
const p = require('../package.json')
const spec = {
  name: 'study-credit-assistant',
  productName: '学分助手',
  version: p.version,
  description: '校园活动日历与本人确认的学分记录',
  private: true,
  license: p.license,
  author: p.author,
  main: 'dist/main.cjs',
  scripts: {
    build: 'node scripts/build.mjs',
    start: 'npm run build && electron .',
    test: 'node --test "test/*.test.mjs"',
    smoke: 'npm run build && node test/smoke.mjs',
    pack: 'npm run build && node scripts/pack.mjs',
    format: 'prettier --write "src/**/*.{mjs,jsx,cjs,css}" "test/*.mjs" "scripts/*.{mjs,cjs}"',
  },
  devDependencies: {
    ...p.devDependencies,
    ...p.dependencies,
    '@napi-rs/canvas': require('../node_modules/@napi-rs/canvas/package.json').version,
  },
}
fs.writeFileSync('package.json', JSON.stringify(spec, null, 2) + '\n')
