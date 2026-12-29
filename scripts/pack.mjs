import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  getMakeNsisPath,
  getRceditBundle,
} from '../node_modules/app-builder-lib/out/toolsets/windows.js'
const pkg = JSON.parse(fs.readFileSync('package.json'))
const app = pkg.productName
const match = /^(\d+)\.(\d+)\.(\d+)(?:-(?:alpha|beta|rc)\.(\d+))?$/.exec(pkg.version)
if (!match) throw Error('版本号应为 x.y.z 或 x.y.z-alpha.n、beta.n、rc.n')
const parts = [...match.slice(1, 4), match[4] ?? '0']
if (parts.some((x) => Number(x) > 65535)) throw Error('Windows 文件版本各段不得大于 65535')
const winVersion = parts.join('.')
if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('需要 Windows x64 构建环境')
execFileSync(process.execPath, ['node_modules/electron/install.js'], { stdio: 'inherit' })
const [nsis, rc] = await Promise.all([getMakeNsisPath('1.2.1'), getRceditBundle('1.1.0')])
fs.mkdirSync('release', { recursive: true })
const stage = fs.mkdtempSync(path.resolve('release', 'stage-'))
const target = path.join(stage, 'resources', 'app')
fs.cpSync('node_modules/electron/dist', stage, {
  recursive: true,
  filter: (x) =>
    !['default_app.asar', 'version', 'electron.d.ts'].includes(path.basename(x)) &&
    (!x.endsWith('.pak') || !x.includes('locales') || /zh-CN|zh-TW|en-US/.test(x)),
})
// Never sweep arbitrary local test artifacts from dist into a public installer.
const files = [
  'app.css',
  'app.ico',
  'app.js',
  'ch_PP-OCRv4_rec_infer.onnx',
  'GroupReader.exe',
  'icon.png',
  'index.html',
  'main.cjs',
  'pdf.worker.min.mjs',
  'PP-OCR-LICENSE.txt',
  'PP-OCR-NOTICE.txt',
  'preload.cjs',
  'THIRD-PARTY.txt',
  'window-worker.cjs',
]
const packaged = path.join(target, 'dist')
fs.mkdirSync(packaged, { recursive: true })
for (const file of files) fs.copyFileSync(path.join('dist', file), path.join(packaged, file))
for (const sub of ['cmaps', 'standard_fonts', 'wasm']) {
  fs.cpSync(path.join('node_modules', 'pdfjs-dist', sub), path.join(packaged, sub), { recursive: true })
}
fs.writeFileSync(
  path.join(target, 'package.json'),
  JSON.stringify({
    name: pkg.name,
    version: pkg.version,
    main: pkg.main,
    productName: app,
    license: pkg.license,
    author: pkg.author,
  }),
)
for (const name of ['LICENSE', 'THIRD-PARTY.md']) fs.copyFileSync(name, path.join(target, name))
const exe = path.join(stage, app + '.exe')
fs.renameSync(path.join(stage, 'electron.exe'), exe)
execFileSync(rc.x64, [
  exe,
  '--set-icon',
  path.resolve('dist/app.ico'),
  '--set-version-string',
  'ProductName',
  app,
  '--set-version-string',
  'FileDescription',
  app,
  '--set-version-string',
  'OriginalFilename',
  app + '.exe',
  '--set-version-string',
  'InternalName',
  app,
  '--set-version-string',
  'CompanyName',
  pkg.author,
  '--set-version-string',
  'LegalCopyright',
  'Copyright (c) 2026 ' + pkg.author,
  '--set-file-version',
  winVersion,
  '--set-product-version',
  winVersion,
])
const entries = fs.readdirSync(stage, { recursive: true }).sort((a, b) => b.length - a.length)
const remove = entries
  .map(
    (x) =>
      (fs.statSync(path.join(stage, x)).isDirectory() ? 'RMDir' : 'Delete') + ' "$INSTDIR\\' + x + '"',
  )
  .join('\r\n')
fs.writeFileSync(path.join(stage, '..', 'remove.nsh'), '\ufeff' + remove)
const NSISDIR = path.resolve(path.dirname(nsis.path), 'windows')
const out = path.resolve('release', app + '-Setup-x64.exe')
execFileSync(
  path.join(NSISDIR, 'makensis.exe'),
  [
    '/V2',
    '/INPUTCHARSET',
    'UTF8',
    '/DSTAGE=' + stage,
    '/DOUTFILE=' + out,
    '/DICON=' + path.resolve('dist/app.ico'),
    '/DVERSION=' + pkg.version,
    '/DWINVERSION=' + winVersion,
    path.resolve('scripts/setup.nsi'),
  ],
  { env: { ...process.env, NSISDIR }, stdio: 'inherit' },
)
console.log(out, fs.statSync(out).size, createHash('sha256').update(fs.readFileSync(out)).digest('hex'))
